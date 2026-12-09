export type StateCode = 'MH' | 'UK';
export type BranchLocation = 'SAMBHAJI_NAGAR' | 'PANT_NAGAR';
export type Gender = 'M' | 'F' | 'O';

export interface PayrollConfig {
  pfWageCeiling: number;
  esicWageLimit: number;
  enforcePfCeiling: boolean;
}

export const DEFAULT_PAYROLL_CONFIG: PayrollConfig = {
  pfWageCeiling: 25000,
  esicWageLimit: 21000,
  enforcePfCeiling: true, // FoxPro: IF PF_WGS > 25000 -> PF_WGS = 25000
};

export const BRANCH_STATE_MAP: Record<BranchLocation, StateCode> = {
  SAMBHAJI_NAGAR: 'MH',
  PANT_NAGAR: 'UK',
};

export interface EmployeePayrollInput {
  employeeId: string;
  uan: string;
  memberName: string;
  esicIpNumber?: string;
  pfMemberNumber?: string;
  natureOfWork?: string;
  deptCode?: number;
  payType?: 'D' | 'M'; // 'D' = Daily rated, 'M' = Monthly rated
  branchLocation: BranchLocation;
  stateCode: StateCode;
  gender: Gender;
  age: number;
  dateOfJoining?: string;
  isEpsMember: boolean;
  pfApplicable: boolean;
  esicApplicable: boolean;
  ptApplicable: boolean;
  lwfApplicable: boolean;
  wageMonth: number;
  wageYear: number;
  daysInMonth: number;
  paidDays: number; // FoxPro DAYS (after CL_DY adjustment if ACT_RATE != MIN_RATE)
  printedOtHours?: number; // FoxPro OT_HRS / 2 (when DEPT != 2)
  otHours?: number; // Raw OT_HRS in DBF/Excel
  rateBasicPerDay?: number; // R_BSDA
  rateHraPerDay?: number; // R_HRA
  rateConveyancePerDay?: number; // R_CONV
  rateWashingPerDay?: number; // R_WASH
  rateEducationPerDay?: number; // R_EDU
  rateMealPerDay?: number; // R_MEAL
  earnedBasic: number; // PY_BSDA
  earnedDa: number;
  earnedHra: number; // PY_HRA
  earnedSpecialAllowance: number; // PY_CONV
  earnedWashing?: number; // PY_WASH
  earnedEducation?: number; // PY_EDU
  earnedBonusMeal?: number; // PY_MEAL (P_BONUS)
  rabMiscAmount?: number; // PY_MISC (R.A.B.)
  overtimeWages: number; // PY_OT
  arrearsWages?: number; // PYAR
  manualTds: number;
  otherDeductions: number; // ADVANCE
  bankAccountNumber?: string;
  ifscCode?: string;
  bankName?: string;
  esicReasonCode?: number;
  lastWorkingDay?: string;
}

export interface StatutoryBreakdown {
  employeeId: string;
  uan: string;
  memberName: string;
  esicIpNumber: string;
  pfMemberNumber: string;
  natureOfWork: string;
  deptCode: number;
  branchLocation: BranchLocation;
  stateCode: StateCode;
  totalEarnings: number; // GP_WG
  ncpDays: number;
  epfWages: number; // PF_WGS
  epsWages: number;
  edliWages: number;
  empPf: number; // TOT_PF
  emprEps: number; // ER_FPF1 (capped at 2083)
  emprPfDiff: number; // ER_PF1 (TOT_PF - ER_FPF1)
  esicWages: number; // WG_ESI
  empEsic: number; // T_ESI
  emprEsic: number; // TESIERC
  pt: number; // PT
  empLwf: number; // LWF
  emprLwf: number;
  tds: number;
  otherDeductions: number; // ADVANCE
  totalDeductions: number; // T_DED
  netPayable: number; // NP
}

// FoxPro round helper: INT(x + 0.5)
export function foxIntRound(val: number): number {
  return Math.floor(val + 0.5);
}

// FoxPro ceil helper: INT(x + 0.99)
export function foxEsicCeil(val: number): number {
  return Math.floor(val + 0.99);
}

export function calculateEmployeeStatutory(
  input: EmployeePayrollInput,
  config: PayrollConfig = DEFAULT_PAYROLL_CONFIG
): StatutoryBreakdown {
  const pyBsda = foxIntRound(input.earnedBasic + input.earnedDa);
  const pyHra = foxIntRound(input.earnedHra);
  const pyConv = foxIntRound(input.earnedSpecialAllowance);
  const pyWash = foxIntRound(input.earnedWashing ?? 0);
  const pyEdu = foxIntRound(input.earnedEducation ?? 0);
  const pyMeal = foxIntRound(input.earnedBonusMeal ?? 0);
  const pyOt = foxIntRound(input.overtimeWages);
  const pyMisc = foxIntRound(input.rabMiscAmount ?? 0);
  const pyAr = foxIntRound(input.arrearsWages ?? 0);

  // FoxPro: GP_WG = PY_BSDA + PY_HRA + PY_CONV + PY_WASH + PY_EDU + PY_MEAL + PY_OT + PY_MISC + PYAR
  const totalEarnings = pyBsda + pyHra + pyConv + pyWash + pyEdu + pyMeal + pyOt + pyMisc + pyAr;
  const ncpDays = Math.max(0, Math.round(input.daysInMonth - input.paidDays));

  // 1. ESIC (FoxPro: IF ESI_NO > 0 -> WG_ESI = PY_BSDA, T_ESI = INT(WG_ESI * 0.0075 + 0.99))
  const esiDigits = (input.esicIpNumber ?? '').replace(/\D/g, '');
  const hasEsiNo = Number(esiDigits) > 0;
  let esicWages = 0;
  let empEsic = 0;
  let emprEsic = 0;

  if (input.esicApplicable && hasEsiNo && pyBsda > 0) {
    esicWages = pyBsda;
    empEsic = foxEsicCeil(esicWages * 0.0075);
    emprEsic = foxEsicCeil(esicWages * 0.0325);
  }

  // 2. EPF (FoxPro: IF PF_NO > 0 -> DEPT=7 ? PY_BSDA+PY_CONV : MIN(PY_BSDA, 25000))
  const pfMemberDigits = (input.pfMemberNumber ?? '').replace(/\D/g, '');
  const uanDigits = (input.uan ?? '').replace(/\D/g, '');
  const hasPfNo = Number(pfMemberDigits) > 0 || Number(uanDigits) > 0;
  const dept = input.deptCode ?? 1;

  let epfWages = 0;
  let epsWages = 0;
  let edliWages = 0;
  let empPf = 0;
  let emprEps = 0;
  let emprPfDiff = 0;

  if (input.pfApplicable && hasPfNo && pyBsda > 0) {
    if (dept === 7) {
      epfWages = pyBsda + pyConv;
    } else if (dept === 3) {
      epfWages = pyBsda;
    } else {
      const cap = config.enforcePfCeiling ? config.pfWageCeiling || 25000 : Number.MAX_SAFE_INTEGER;
      epfWages = Math.min(pyBsda, cap);
    }

    edliWages = Math.min(epfWages, 15000);
    epsWages = input.isEpsMember && input.age < 58 ? Math.min(epfWages, 25000) : 0;

    // FoxPro: TOT_PF = INT((PF_WGS * PFRATE / 100) + 0.5)
    empPf = foxIntRound((epfWages * 12) / 100);
    // FoxPro: er_fpf1 = MIN(INT((PF_WGS * 0.0833) + 0.5), 2083)
    emprEps = epsWages > 0 ? Math.min(foxIntRound(epfWages * 0.0833), 2083) : 0;
    emprPfDiff = Math.max(0, empPf - emprEps);
  }

  // 3. PT (FoxPro: IF D_PT='Y' AND SEX='M': <=7500 -> 0, <=10000 -> 175, >10000 -> (MONTH=2 ? 300 : 200))
  let pt = 0;
  if (input.ptApplicable && input.stateCode === 'MH' && input.gender === 'M') {
    if (totalEarnings > 7500 && totalEarnings <= 10000) {
      pt = 175;
    } else if (totalEarnings > 10000) {
      pt = input.wageMonth === 2 ? 300 : 200;
    }
  }

  // 4. LWF (FoxPro: IF (MONTH=6 OR MONTH=12) AND UPPER(D_LWF)='Y' -> LWF = 25, ELSE 0)
  let empLwf = 0;
  let emprLwf = 0;
  if (input.lwfApplicable && (input.wageMonth === 6 || input.wageMonth === 12) && totalEarnings > 0) {
    if (input.stateCode === 'MH') {
      empLwf = 25;
      emprLwf = 75;
    } else {
      empLwf = 5;
      emprLwf = 10;
    }
  }

  const tds = foxIntRound(input.manualTds || 0);
  const advance = foxIntRound(input.otherDeductions || 0);
  // FoxPro: t_ded = food + tot_pf + t_esi + pt + advance + lwf
  const totalDeductions = empPf + empEsic + pt + empLwf + tds + advance;
  const netPayable = Math.max(0, totalEarnings - totalDeductions);

  return {
    employeeId: input.employeeId,
    uan: input.uan,
    memberName: input.memberName,
    esicIpNumber: input.esicIpNumber ?? '',
    pfMemberNumber: input.pfMemberNumber ?? '',
    natureOfWork: input.natureOfWork ?? 'UNSKILLED',
    deptCode: dept,
    branchLocation: input.branchLocation,
    stateCode: input.stateCode,
    totalEarnings,
    ncpDays,
    epfWages,
    epsWages,
    edliWages,
    empPf,
    emprEps,
    emprPfDiff,
    esicWages,
    empEsic,
    emprEsic,
    pt,
    empLwf,
    emprLwf,
    tds,
    otherDeductions: advance,
    totalDeductions,
    netPayable,
  };
}