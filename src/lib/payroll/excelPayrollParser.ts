import * as XLSX from 'xlsx';
import {
  BRANCH_STATE_MAP,
  BranchLocation,
  calculateEmployeeStatutory,
  DEFAULT_PAYROLL_CONFIG,
  EmployeePayrollInput,
  foxIntRound,
  Gender,
  PayrollConfig,
  StateCode,
  StatutoryBreakdown,
} from './statutoryEngine';

export interface ParsedPayrollRow {
  rowNumber: number;
  rawInput: EmployeePayrollInput;
  result: StatutoryBreakdown;
  warnings: string[];
}

export interface ExcelParseSummary {
  rows: ParsedPayrollRow[];
  detectedHeaders?: string[];
  totals: {
    employees: number;
    totalGross: number;
    totalEmpPf: number;
    totalEmprPfAndEps: number;
    totalEmpEsic: number;
    totalEmprEsic: number;
    totalPt: number;
    totalLwf: number;
    totalDeductions: number;
    totalNetPayable: number;
  };
}

const DEFAULT_MIN_RATE = 618.13;

const HEADER_ALIASES: Record<string, string[]> = {
  esicIpNumber: ['esino', 'esicno', 'esic', 'ipno'],
  uan: ['uanno', 'uan'],
  pfMemberNumber: ['pfno', 'pfnumber', 'pfcode'],
  deptCode: ['dept', 'deptcode', 'sitecode', 'ttrans'],
  payType: ['ttype', 'paytype', 'ratetype'],
  memberName: ['empname', 'employeename', 'name', 'membername'],
  natureOfWork: ['desi', 'designation', 'natureofwork', 'category'],
  actDays: ['actdays', 'days', 'paiddays', 'presentdays'],
  actOth: ['actoth', 'othrs', 'othours', 'ot', 'overtimehrs', 'overtimehours'],
  rBsda: ['rbsda', 'ratebasic', 'basicrate'],
  rHra: ['rhra', 'ratehra', 'hrarate'],
  rConv: ['rconv', 'rateconv', 'convrate'],
  rWash: ['rwash', 'ratewash', 'washingrate'],
  rEdu: ['redu', 'rateedu', 'educationrate'],
  rMeal: ['rmeal', 'ratemeal'],
  pBonus: ['pbonus', 'bonus', 'meal'],
  actRate: ['actrate', 'actualrate', 'rate'],
  minRate: ['minrate', 'minimumrate'],
  otherDeductions: ['advance', 'adv', 'deduction', 'otherdeduction'],
  arrearsWages: ['pyar', 'arrears', 'arrear', 'aramt'],
  arRate: ['arrate'],
  arDays: ['ardays'],
  overtimeWages: ['otamt', 'pyot', 'overtimeamount', 'otamount'],
  gender: ['sex', 'gender'],
  age: ['age'],
  branchLocation: ['location', 'branch', 'unit', 'state'],
  bankAccountNumber: ['accountno', 'acno', 'accno', 'bankaccount'],
  ifscCode: ['ifsc', 'ifsccode'],
  bankName: ['bank', 'bankname'],
};

function normalizeKey(header: string): string {
  return String(header ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const ALL_KNOWN_ALIASES = new Set(Object.values(HEADER_ALIASES).flat());

function cleanNumeric(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === undefined || val === null || val === '') return 0;
  const cleaned = String(val).replace(/[₹,\s]/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function resolveCol(normalizedRow: Record<string, unknown>, field: keyof typeof HEADER_ALIASES): unknown {
  const aliases = HEADER_ALIASES[field] || [field.toLowerCase()];
  for (const alias of aliases) {
    if (normalizedRow[alias] !== undefined && normalizedRow[alias] !== '') {
      return normalizedRow[alias];
    }
  }
  return undefined;
}

// Preserves explicit 0 / 0.00 values from Excel instead of replacing them with defaults
function resolveNumericOrDefault(
  normalizedRow: Record<string, unknown>,
  field: keyof typeof HEADER_ALIASES,
  fallback: number
): number {
  const raw = resolveCol(normalizedRow, field);
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  return cleanNumeric(raw);
}

export function parseBranchLocation(
  rawVal: unknown,
  fallbackBranch: BranchLocation = 'SAMBHAJI_NAGAR'
): { branchLocation: BranchLocation; stateCode: StateCode } {
  const cleaned = String(rawVal ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (cleaned.includes('pant') || cleaned.includes('rudrapur') || cleaned.includes('sidcul') || cleaned === 'uk') {
    return { branchLocation: 'PANT_NAGAR', stateCode: 'UK' };
  }
  if (cleaned.includes('sambhaji') || cleaned.includes('aurangabad') || cleaned.includes('waluj') || cleaned === 'mh') {
    return { branchLocation: 'SAMBHAJI_NAGAR', stateCode: 'MH' };
  }
  return { branchLocation: fallbackBranch, stateCode: BRANCH_STATE_MAP[fallbackBranch] };
}

function extractTableRows(workbook: XLSX.WorkBook): {
  records: Record<string, unknown>[];
  startExcelRow: number;
  detectedHeaders: string[];
} {
  let bestScore = -1;
  let bestRecords: Record<string, unknown>[] = [];
  let bestStartRow = 2;
  let bestHeaders: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

    for (let r = 0; r < Math.min(matrix.length, 20); r++) {
      const row = matrix[r] ?? [];
      let score = 0;
      const headersFound: string[] = [];

      row.forEach((cell: unknown) => {
        const text = String(cell ?? '').trim();
        const norm = normalizeKey(text);
        if (text) headersFound.push(text);
        if (ALL_KNOWN_ALIASES.has(norm)) score += 2;
        if (HEADER_ALIASES.memberName.includes(norm)) score += 5;
      });

      if (score > bestScore && score >= 4) {
        bestScore = score;
        bestHeaders = headersFound;
        bestStartRow = r + 2;

        const colKeys = row.map((cell: unknown, idx: number) => String(cell ?? '').trim() || `__col_${idx}`);
        const objects: Record<string, unknown>[] = [];

        for (let d = r + 1; d < matrix.length; d++) {
          const dataRow = matrix[d] ?? [];
          const obj: Record<string, unknown> = {};
          let hasData = false;
          colKeys.forEach((k: string, idx: number) => {
            const val = dataRow[idx] ?? '';
            if (val !== '') hasData = true;
            obj[k] = val;
          });
          if (hasData) objects.push(obj);
        }
        bestRecords = objects;
      }
    }
  }

  return { records: bestRecords, startExcelRow: bestStartRow, detectedHeaders: bestHeaders };
}

export async function parseAndCalculateExcel(
  file: File,
  wageMonth: number,
  wageYear: number,
  config: PayrollConfig = DEFAULT_PAYROLL_CONFIG,
  defaultBranch: BranchLocation = 'SAMBHAJI_NAGAR'
): Promise<ExcelParseSummary> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const { records: rawJson, startExcelRow, detectedHeaders } = extractTableRows(workbook);

  if (rawJson.length === 0) {
    throw new Error(`Could not detect EMP_NAME column in "${file.name}".`);
  }

  const daysInMonth = new Date(wageYear, wageMonth, 0).getDate();
  const rows: ParsedPayrollRow[] = [];

  rawJson.forEach((rawRow: Record<string, unknown>, index: number) => {
    const norm: Record<string, unknown> = {};
    Object.entries(rawRow).forEach(([k, v]) => {
      norm[normalizeKey(k)] = v;
    });

    const memberName = String(resolveCol(norm, 'memberName') ?? '').trim();
    if (!memberName || /^(total|grand\s*total|emp_?name|name)$/i.test(memberName)) {
      return;
    }

    const esicIpRaw = String(resolveCol(norm, 'esicIpNumber') ?? '').replace(/\D/g, '');
    const uan = String(resolveCol(norm, 'uan') ?? '').replace(/\D/g, '');
    const pfMemberRaw = String(resolveCol(norm, 'pfMemberNumber') ?? '').trim();
    const deptCode = resolveNumericOrDefault(norm, 'deptCode', 1);
    const payTypeRaw = String(resolveCol(norm, 'payType') ?? 'D').trim().toUpperCase();
    const payType: 'D' | 'M' = payTypeRaw === 'M' ? 'M' : 'D';
    const natureOfWork = String(resolveCol(norm, 'natureOfWork') ?? 'UNSKILLED').trim().toUpperCase();

    const actDays = cleanNumeric(resolveCol(norm, 'actDays'));
    const actOth = cleanNumeric(resolveCol(norm, 'actOth'));

    // Strictly respect exact Excel rates including 0.00 (e.g. R_CONV = 0.00)
    const rBsda = resolveNumericOrDefault(norm, 'rBsda', 599.42);
    const rHra = resolveNumericOrDefault(norm, 'rHra', 29.43);
    const rConv = resolveNumericOrDefault(norm, 'rConv', 0);
    const rWash = resolveNumericOrDefault(norm, 'rWash', 0);
    const rEdu = resolveNumericOrDefault(norm, 'rEdu', 0);
    const rMeal = resolveNumericOrDefault(norm, 'rMeal', 0);
    const pBonus = resolveNumericOrDefault(norm, 'pBonus', 0);

    const minRate = resolveNumericOrDefault(norm, 'minRate', DEFAULT_MIN_RATE);
    const actRate = resolveNumericOrDefault(norm, 'actRate', minRate);

    const sameRate = Math.abs(actRate - minRate) < 0.005;
    let days = actDays;
    let otHrs = actOth;
    let wgAmt = 0;

    if (payType === 'M') {
      const clDy = Math.floor((((actRate / daysInMonth) * actDays + 0.5) / (minRate / daysInMonth)) * 2) / 2;
      const clOth = Math.floor(((actRate / daysInMonth / 8) * actOth + 0.5) / (minRate / daysInMonth / 8));
      const amtDy = Math.floor((actRate / daysInMonth) * actDays + 0.5);
      const amtOt = Math.floor((actRate / daysInMonth / 8) * actOth + 0.5);
      wgAmt = Math.floor(amtDy + amtOt);
      if (!sameRate) {
        days = clDy;
        otHrs = clOth;
      }
    } else {
      const clDy = Math.floor(((actRate * actDays + 0.5) / minRate) * 2) / 2;
      const clOth = Math.floor((actOth * (actRate / 8)) / (minRate / 8));
      const amtDy = Math.floor(actRate * actDays + 0.5);
      const amtOt = Math.floor((actRate / 8) * actOth + 0.5);
      wgAmt = Math.floor(amtDy + amtOt);
      if (!sameRate) {
        days = clDy;
        otHrs = clOth;
      }
    }

    const pyBsda = payType === 'M' ? foxIntRound((rBsda / daysInMonth) * days) : foxIntRound(rBsda * days);
    const pyHra = payType === 'M' ? foxIntRound((rHra / daysInMonth) * days) : foxIntRound(rHra * days);
    const pyEdu = payType === 'M' ? foxIntRound((rEdu / daysInMonth) * days) : foxIntRound(rEdu * days);
    const pyConv = payType === 'M' ? foxIntRound((rConv / daysInMonth) * days) : foxIntRound(rConv * days);
    const pyWash = payType === 'M' ? foxIntRound((rWash / daysInMonth) * days) : foxIntRound(rWash * days);
    const pyMeal = pBonus;

    const explicitOtAmt = cleanNumeric(resolveCol(norm, 'overtimeWages'));
    const pyOt =
      explicitOtAmt > 0
        ? foxIntRound(explicitOtAmt)
        : payType === 'M'
        ? foxIntRound((minRate / daysInMonth / 8) * otHrs)
        : foxIntRound((minRate / 8) * otHrs);

    const arRate = cleanNumeric(resolveCol(norm, 'arRate'));
    const arDays = cleanNumeric(resolveCol(norm, 'arDays'));
    const explicitArrears = cleanNumeric(resolveCol(norm, 'arrearsWages'));
    const pyAr = explicitArrears > 0 ? foxIntRound(explicitArrears) : foxIntRound(arRate * arDays);

    const gpWagNoMeal = pyBsda + pyHra + pyConv + pyWash + pyEdu + pyAr + pyOt;
    const pyMisc = Math.max(0, wgAmt - gpWagNoMeal);

    const displayedOtHours =
      deptCode !== 2 ? Number((otHrs / 2).toFixed(2)) : Number(otHrs.toFixed(2));

    const { branchLocation, stateCode } = parseBranchLocation(resolveCol(norm, 'branchLocation'), defaultBranch);
    const genderRaw = String(resolveCol(norm, 'gender') ?? 'M').trim().toUpperCase();
    const gender: Gender = genderRaw.startsWith('F') ? 'F' : 'M';

    const input: EmployeePayrollInput = {
      employeeId: pfMemberRaw || `EMP-${index + 1}`,
      uan,
      memberName,
      esicIpNumber: esicIpRaw,
      pfMemberNumber: pfMemberRaw,
      natureOfWork,
      deptCode,
      payType,
      branchLocation,
      stateCode,
      gender,
      age: resolveNumericOrDefault(norm, 'age', 30),
      isEpsMember: true,
      pfApplicable: true,
      esicApplicable: true,
      ptApplicable: true,
      lwfApplicable: true,
      wageMonth,
      wageYear,
      daysInMonth,
      paidDays: days,
      printedOtHours: displayedOtHours,
      otHours: displayedOtHours,
      rateBasicPerDay: rBsda,
      rateHraPerDay: rHra,
      rateConveyancePerDay: rConv,
      rateWashingPerDay: rWash,
      rateEducationPerDay: rEdu,
      rateMealPerDay: rMeal,
      earnedBasic: pyBsda,
      earnedDa: 0,
      earnedHra: pyHra,
      earnedSpecialAllowance: pyConv,
      earnedWashing: pyWash,
      earnedEducation: pyEdu,
      earnedBonusMeal: pyMeal,
      rabMiscAmount: pyMisc,
      overtimeWages: pyOt,
      arrearsWages: pyAr,
      manualTds: 0,
      otherDeductions: cleanNumeric(resolveCol(norm, 'otherDeductions')),
      bankAccountNumber: String(resolveCol(norm, 'bankAccountNumber') ?? ''),
      ifscCode: String(resolveCol(norm, 'ifscCode') ?? ''),
      bankName: String(resolveCol(norm, 'bankName') ?? ''),
    };

    const result = calculateEmployeeStatutory(input, config);
    const warnings: string[] = uan.length === 12 ? [] : ['Missing/Invalid 12-digit UAN'];
    rows.push({ rowNumber: startExcelRow + index, rawInput: input, result, warnings });
  });

  const totals = rows.reduce(
    (acc, item) => {
      const r = item.result;
      acc.employees += 1;
      acc.totalGross += r.totalEarnings;
      acc.totalEmpPf += r.empPf;
      acc.totalEmprPfAndEps += r.emprEps + r.emprPfDiff;
      acc.totalEmpEsic += r.empEsic;
      acc.totalEmprEsic += r.emprEsic;
      acc.totalPt += r.pt;
      acc.totalLwf += r.empLwf + r.emprLwf;
      acc.totalDeductions += r.totalDeductions;
      acc.totalNetPayable += r.netPayable;
      return acc;
    },
    {
      employees: 0,
      totalGross: 0,
      totalEmpPf: 0,
      totalEmprPfAndEps: 0,
      totalEmpEsic: 0,
      totalEmprEsic: 0,
      totalPt: 0,
      totalLwf: 0,
      totalDeductions: 0,
      totalNetPayable: 0,
    }
  );

  return { rows, detectedHeaders, totals };
}

export function downloadSamplePayrollTemplate(): void {
  const sampleData = [
    {
      ESI_NO: '2502874271',
      UAN_NO: '101216868767',
      'PF NO': '16069',
      DEPT: 1,
      EMP_NAME: 'DATTA UTTAMRAO GAIKWAD',
      DESI: 'UNSKILLED',
      ACT_DAYS: 26,
      ACT_OTH: 152,
      R_BSDA: 599.42,
      R_HRA: 29.43,
      R_CONV: 11.78,
      R_WASH: 0,
      ACT_RATE: 618.13,
      MIN_RATE: 618.13,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'OM_MAHABALI_INPUT');
  XLSX.writeFile(wb, 'OM_MAHABALI_Input_Template.xlsx');
}