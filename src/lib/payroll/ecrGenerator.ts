import { ParsedPayrollRow } from './excelPayrollParser';
import { StatutoryBreakdown } from './statutoryEngine';

type EcrRowExtra = StatutoryBreakdown & {
  grossWagesForPf?: number;
  pfWages?: number;
  refundOfAdvances?: number;
  emprPfAdmin?: number;
  emprEdli?: number;
};

type RawInputExtra = {
  ncpDays?: number;
  refundOfAdvances?: number;
};

const getEcrFields = (row: StatutoryBreakdown, rawExtra?: RawInputExtra) => {
  const r = row as EcrRowExtra;
  const grossWagesForPf = r.grossWagesForPf ?? r.pfWages ?? r.totalEarnings ?? 0;
  const refundOfAdvances = r.refundOfAdvances ?? rawExtra?.refundOfAdvances ?? 0;
  const emprPfAdmin = r.emprPfAdmin ?? Math.round(grossWagesForPf * 0.005);
  const emprEdli = r.emprEdli ?? Math.round(grossWagesForPf * 0.005);
  return { grossWagesForPf, refundOfAdvances, emprPfAdmin, emprEdli };
};

export interface EcrChallanSummary {
  ac1EmployeePf: number;
  ac1EmployerPfDiff: number;
  ac2AdminCharges: number;
  ac10PensionEps: number;
  ac21Edli: number;
  totalChallanPayable: number;
}

export interface EcrGenerationResult {
  ecrText: string;
  memberCount: number;
  totalMembers: number;
  totalGrossWages: number;
  totalEpfoWages: number;
  totalEpsWages: number;
  totalEdliWages: number;
  totalEePf: number;
  totalErEps: number;
  totalErPfDiff: number;
  totalAdminCharges: number;
  totalEdliCharges: number;
  totalChallanAmount: number;
  challanSummary: EcrChallanSummary;
}

export function generateEpfoEcrFile(
  rows: ParsedPayrollRow[],
  optionsOrYear?:
    | number
    | {
        pfWageCeiling?: number;
        ncpDaysDefault?: number;
      },
  _month?: number,
  _branch?: string
): EcrGenerationResult {
  const options =
    typeof optionsOrYear === 'object' && optionsOrYear !== null ? optionsOrYear : undefined;
  const ceiling = options?.pfWageCeiling ?? 15000;
  const defaultNcp = options?.ncpDaysDefault ?? 0;

  let memberCount = 0;
  let totalGrossWages = 0;
  let totalEpfoWages = 0;
  let totalEpsWages = 0;
  let totalEdliWages = 0;
  let totalEePf = 0;
  let totalErEps = 0;
  let totalErPfDiff = 0;
  let rawAdminCharges = 0;
  let ac21Edli = 0;

  const lines: string[] = [];

  for (const item of rows) {
    const { rawInput, result } = item;
    const rawExtra = rawInput as unknown as RawInputExtra;
    const uan = (result.uan || rawInput.uan || '').trim();
    if (!uan) continue;

    const { grossWagesForPf, refundOfAdvances, emprPfAdmin, emprEdli } = getEcrFields(
      result,
      rawExtra
    );

    const grossWages = Math.round(result.totalEarnings ?? 0);
    const epfoWages = Math.round(grossWagesForPf);
    const cappedWages = ceiling > 0 ? Math.min(epfoWages, ceiling) : epfoWages;
    const epsWages = Math.round(cappedWages);
    const edliWages = Math.round(cappedWages);

    const eePf = Math.round(result.empPf ?? 0);
    const erEps = Math.round(result.emprEps ?? 0);
    const erPfDiff = Math.round(result.emprPfDiff ?? 0);
    const advances = Math.round(refundOfAdvances);

    const daysInMonth = rawInput.daysInMonth || 30;
    const paidDays = rawInput.paidDays ?? daysInMonth;
    const computedNcp =
      rawExtra.ncpDays ?? Math.max(0, daysInMonth - paidDays) ?? defaultNcp;
    const ncpDays = Math.max(0, Math.round(computedNcp));

    memberCount += 1;
    totalGrossWages += grossWages;
    totalEpfoWages += epfoWages;
    totalEpsWages += epsWages;
    totalEdliWages += edliWages;
    totalEePf += eePf;
    totalErEps += erEps;
    totalErPfDiff += erPfDiff;
    rawAdminCharges += emprPfAdmin;
    ac21Edli += emprEdli;

    lines.push(
      [
        uan,
        result.memberName.trim(),
        grossWages,
        epfoWages,
        epsWages,
        edliWages,
        eePf,
        erEps,
        erPfDiff,
        ncpDays,
        advances,
      ].join('#~#')
    );
  }

  const ac02Admin = Math.max(500, Math.round(rawAdminCharges));
  const totalAdminCharges = ac02Admin;
  const totalEdliCharges = Math.round(ac21Edli);
  const totalChallanAmount =
    totalEePf + totalErEps + totalErPfDiff + totalAdminCharges + totalEdliCharges;

  return {
    ecrText: lines.join('\n'),
    memberCount,
    totalMembers: memberCount,
    totalGrossWages,
    totalEpfoWages,
    totalEpsWages,
    totalEdliWages,
    totalEePf,
    totalErEps,
    totalErPfDiff,
    totalAdminCharges,
    totalEdliCharges,
    totalChallanAmount,
    challanSummary: {
      ac1EmployeePf: totalEePf,
      ac1EmployerPfDiff: totalErPfDiff,
      ac2AdminCharges: totalAdminCharges,
      ac10PensionEps: totalErEps,
      ac21Edli: totalEdliCharges,
      totalChallanPayable: totalChallanAmount,
    },
  };
}

export function downloadEpfoEcrTextFile(
  rows: ParsedPayrollRow[],
  companyName: string,
  wageMonth: number,
  wageYear: number,
  options?: { pfWageCeiling?: number; ncpDaysDefault?: number }
): EcrGenerationResult {
  const generated = generateEpfoEcrFile(rows, options);
  const blob = new Blob([generated.ecrText], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (companyName || 'EPFO').replace(/[^a-zA-Z0-9_-]/g, '_');
  link.href = url;
  link.download = `ECR_${safeName}_${wageYear}_${String(wageMonth).padStart(2, '0')}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return generated;
}