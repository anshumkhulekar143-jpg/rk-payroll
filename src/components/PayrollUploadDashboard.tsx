import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabaseClient';
import { TenantCompany } from './SubscriptionGate';
import { StatutoryChallanModal } from './StatutoryChallanModal';
import { DirectClientPaymentModal } from './DirectClientPaymentModal';
import { Phase1HrComplianceSuite } from './Phase1HrComplianceSuite';
import { Phase2OperationsSuite } from './Phase2OperationsSuite';
import { AllFeaturesSuite } from './AllFeaturesSuite';
import { DEFAULT_CLIENT_COMPANY } from '../config/brandConfig';
import { BranchLocation } from '../lib/payroll/statutoryEngine';
import {
  downloadSamplePayrollTemplate,
  ExcelParseSummary,
  parseAndCalculateExcel,
  ParsedPayrollRow,
} from '../lib/payroll/excelPayrollParser';
import {
  buildEmployeePayoutList,
  downloadEmployeeAccountPayoutExcel,
} from '../lib/payroll/employeeBankPayout';
import {
  CompanyBranding,
  downloadBatchPayslipsPdf,
  downloadSinglePayslipPdf,
} from '../lib/payroll/payslipPdfGenerator';
import {
  downloadWageRegisterPdf,
} from '../lib/payroll/wageRegisterPdfGenerator';
import { savePayrollRunToSupabase } from '../lib/payroll/payrollPersistence';
import {
  listSavedPayrollRuns,
  loadSavedPayrollRunById,
  SavedPayrollRunMeta,
} from '../lib/payroll/payrollHistoryLoader';
import { dispatchCompanyWebhooks } from '../lib/payroll/webhookDispatcher';

const SHORT_MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

const ACTIVE_PERIOD_PREFIX = 'rk_payroll_active_period_v2_';
const PERIOD_DRAFT_PREFIX = 'rk_payroll_period_v2_';
const ORG_SETTINGS_PREFIX = 'rk_payroll_org_v2_';

type WorkspaceSection = 'PAYROLL' | 'PHASE1_HR' | 'PHASE2_OPS' | 'ALL_FEATURES';

interface DirectPaymentRecord {
  method: 'RAZORPAY' | 'UPI_UTR';
  amount: number;
  referenceId: string;
  paidAt: string;
}

interface ActivePeriodMeta {
  workspaceSection: WorkspaceSection;
  wageMonth: number;
  wageYear: number;
  pfCeiling: number;
  activeFilter: 'SAMBHAJI_NAGAR' | 'PANT_NAGAR_ESIC';
}

interface PeriodDraftData {
  wageMonth: number;
  wageYear: number;
  paymentDate: string;
  uploadedFiles: string[];
  summary: ExcelParseSummary | null;
  lastDirectPayment: DirectPaymentRecord | null;
}

interface OrgSettingsData {
  siteName: string;
  branding: CompanyBranding;
}

function computeDefaultFoxPaymentDate(wageMonth: number, wageYear: number): string {
  const nextMonth = wageMonth === 12 ? 1 : wageMonth + 1;
  const nextYear = wageMonth === 12 ? wageYear + 1 : wageYear;
  return `7TH ${SHORT_MONTHS[nextMonth - 1]} ${nextYear}`;
}

function getPeriodKey(companyId: string, year: number, month: number): string {
  return `${PERIOD_DRAFT_PREFIX}${companyId}_${year}_${month}`;
}

function loadActivePeriodMeta(companyId: string): ActivePeriodMeta | null {
  try {
    const raw = window.localStorage.getItem(`${ACTIVE_PERIOD_PREFIX}${companyId}`);
    return raw ? (JSON.parse(raw) as ActivePeriodMeta) : null;
  } catch {
    return null;
  }
}

function saveActivePeriodMeta(companyId: string, meta: ActivePeriodMeta): void {
  try {
    window.localStorage.setItem(`${ACTIVE_PERIOD_PREFIX}${companyId}`, JSON.stringify(meta));
  } catch {
    // Ignore quota errors
  }
}

function loadPeriodDraft(companyId: string, year: number, month: number): PeriodDraftData | null {
  try {
    const raw = window.localStorage.getItem(getPeriodKey(companyId, year, month));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PeriodDraftData;
    if (parsed.wageMonth !== month || parsed.wageYear !== year) return null;
    return parsed;
  } catch {
    return null;
  }
}

function savePeriodDraft(companyId: string, draft: PeriodDraftData): void {
  try {
    window.localStorage.setItem(
      getPeriodKey(companyId, draft.wageYear, draft.wageMonth),
      JSON.stringify(draft)
    );
  } catch {
    // Ignore quota errors
  }
}

function removePeriodDraft(companyId: string, year: number, month: number): void {
  try {
    window.localStorage.removeItem(getPeriodKey(companyId, year, month));
  } catch {
    // Ignore storage errors
  }
}

function loadOrgSettings(companyId: string): OrgSettingsData | null {
  try {
    const raw = window.localStorage.getItem(`${ORG_SETTINGS_PREFIX}${companyId}`);
    return raw ? (JSON.parse(raw) as OrgSettingsData) : null;
  } catch {
    return null;
  }
}

function saveOrgSettings(companyId: string, settings: OrgSettingsData): void {
  try {
    window.localStorage.setItem(`${ORG_SETTINGS_PREFIX}${companyId}`, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

function buildSummaryFromRows(rows: ParsedPayrollRow[], detectedHeaders?: string[]): ExcelParseSummary {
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

function extractReadableError(err: unknown, fallback = 'Save failed.'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null) {
    const e = err as { message?: string; details?: string; hint?: string; code?: string };
    const parts = [e.message, e.details, e.hint].filter(Boolean);
    if (parts.length > 0) return parts.join(' — ');
  }
  return fallback;
}

const stoneInputClass =
  'w-full rounded-xl bg-[#EFECE6] border border-[#D6D0C4] focus:bg-[#F7F5F0] focus:border-[#1C1C1B] px-3 py-2 text-xs text-[#1C1C1B] placeholder-[#8E897E] outline-none transition-colors';

const stoneCardClass =
  'rounded-2xl bg-[#F7F5F0] border border-[#DDD8CE] shadow-[0_6px_24px_rgba(28,28,27,0.04)]';

const primaryBtnClass =
  'rounded-xl bg-[#1C1C1B] hover:bg-[#323230] text-[#F7F5F0] border border-[#1C1C1B] font-semibold transition-colors';

const secondaryBtnClass =
  'rounded-xl bg-[#EFECE6] hover:bg-[#E4DFD5] text-[#2B2A27] border border-[#D6D0C4] font-semibold transition-colors';

export const PayrollUploadDashboard: React.FC<{ company: TenantCompany }> = ({ company }) => {
  const initialMeta = useMemo(() => loadActivePeriodMeta(company.id), [company.id]);
  const initialMonth = initialMeta?.wageMonth ?? 10;
  const initialYear = initialMeta?.wageYear ?? 2026;
  const initialPeriodDraft = useMemo(
    () => loadPeriodDraft(company.id, initialYear, initialMonth),
    [company.id, initialYear, initialMonth]
  );
  const initialOrg = useMemo(() => loadOrgSettings(company.id), [company.id]);

  const [workspaceSection, setWorkspaceSection] = useState<WorkspaceSection>(
    () => initialMeta?.workspaceSection ?? 'PAYROLL'
  );
  const [wageMonth, setWageMonth] = useState<number>(initialMonth);
  const [wageYear, setWageYear] = useState<number>(initialYear);
  const [pfCeiling, setPfCeiling] = useState<number>(
    () => initialMeta?.pfCeiling ?? (company.pf_wage_ceiling || 25000)
  );
  const [activeFilter, setActiveFilter] = useState<'SAMBHAJI_NAGAR' | 'PANT_NAGAR_ESIC'>(
    () => initialMeta?.activeFilter ?? 'SAMBHAJI_NAGAR'
  );
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [summary, setSummary] = useState<ExcelParseSummary | null>(
    () => initialPeriodDraft?.summary ?? null
  );
  const [uploadedFiles, setUploadedFiles] = useState<string[]>(
    () => initialPeriodDraft?.uploadedFiles ?? []
  );
  const [lastDirectPayment, setLastDirectPayment] = useState<DirectPaymentRecord | null>(
    () => initialPeriodDraft?.lastDirectPayment ?? null
  );
  const [paymentDate, setPaymentDate] = useState<string>(
    () => initialPeriodDraft?.paymentDate ?? computeDefaultFoxPaymentDate(initialMonth, initialYear)
  );

  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [savedRuns, setSavedRuns] = useState<SavedPayrollRunMeta[]>([]);
  const [isChallanOpen, setIsChallanOpen] = useState(false);
  const [isDirectPayOpen, setIsDirectPayOpen] = useState(false);
  const [savingCodes, setSavingCodes] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [showOrgSettings, setShowOrgSettings] = useState(true);

  const periodRequestIdRef = useRef(0);

  const [siteName, setSiteName] = useState<string>(
    () => initialOrg?.siteName ?? 'ENDURANCE TECH LTD. K-120'
  );

  const [branding, setBranding] = useState<CompanyBranding>(
    () =>
      initialOrg?.branding ?? {
        companyName: company.company_name || DEFAULT_CLIENT_COMPANY.companyName,
        panOrTan: company.pan_or_tan ?? '',
        branches: {
          SAMBHAJI_NAGAR: {
            unitLabel: DEFAULT_CLIENT_COMPANY.sambhajiNagarUnitLabel,
            addressLine:
              company.sambhaji_nagar_address &&
              company.sambhaji_nagar_address !== 'Chhatrapati Sambhajinagar, Maharashtra'
                ? company.sambhaji_nagar_address
                : 'PLOT NO. K-208, M.I.D.C., WALUJ, AURANGABAD.',
            pfEstablishmentCode: company.pf_establishment_code || 'MH/AB/01575',
            esicEmployerCode: company.esic_employer_code || '25000019530001001',
          },
          PANT_NAGAR: {
            unitLabel: DEFAULT_CLIENT_COMPANY.pantNagarUnitLabel,
            addressLine: company.pant_nagar_address || DEFAULT_CLIENT_COMPANY.pantNagarDefaultAddress,
            pfEstablishmentCode: company.pant_nagar_pf_code ?? '',
            esicEmployerCode: company.pant_nagar_esic_code ?? '',
          },
        },
      }
  );

  // Check if current Month + Year has already been approved & saved
  const isCurrentPeriodSubmitted = useMemo(
    () => savedRuns.some((r) => r.wage_month === wageMonth && r.wage_year === wageYear),
    [savedRuns, wageMonth, wageYear]
  );

  useEffect(() => {
    saveActivePeriodMeta(company.id, {
      workspaceSection,
      wageMonth,
      wageYear,
      pfCeiling,
      activeFilter,
    });
  }, [company.id, workspaceSection, wageMonth, wageYear, pfCeiling, activeFilter]);

  useEffect(() => {
    saveOrgSettings(company.id, { siteName, branding });
  }, [company.id, siteName, branding]);

  useEffect(() => {
    if (summary || uploadedFiles.length > 0 || lastDirectPayment) {
      savePeriodDraft(company.id, {
        wageMonth,
        wageYear,
        paymentDate,
        uploadedFiles,
        summary,
        lastDirectPayment,
      });
    }
  }, [company.id, wageMonth, wageYear, paymentDate, uploadedFiles, summary, lastDirectPayment]);

  useEffect(() => {
    let active = true;
    listSavedPayrollRuns(company.id)
      .then(async (runs) => {
        if (!active) return;
        setSavedRuns(runs);

        const localDraft = loadPeriodDraft(company.id, wageYear, wageMonth);
        if (!localDraft?.summary) {
          const match = runs.find(
            (r) => r.wage_month === wageMonth && r.wage_year === wageYear
          );
          if (match) {
            setLoadingPeriod(true);
            try {
              const loaded = await loadSavedPayrollRunById(match.id, company.id);
              if (!active) return;
              setSummary(loaded.summary);
              setUploadedFiles(['Cloud History']);
            } catch {
              // Keep empty state if cloud fetch fails
            } finally {
              if (active) setLoadingPeriod(false);
            }
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [company.id]);

  const switchBillingPeriod = async (targetMonth: number, targetYear: number) => {
    const requestId = ++periodRequestIdRef.current;

    setWageMonth(targetMonth);
    setWageYear(targetYear);
    setDeptFilter('ALL');
    setSearchQuery('');
    setErrorMsg('');

    const periodDraft = loadPeriodDraft(company.id, targetYear, targetMonth);
    if (periodDraft && periodDraft.summary) {
      setPaymentDate(periodDraft.paymentDate || computeDefaultFoxPaymentDate(targetMonth, targetYear));
      setSummary(periodDraft.summary);
      setUploadedFiles(periodDraft.uploadedFiles || []);
      setLastDirectPayment(periodDraft.lastDirectPayment ?? null);
      setStatusMsg(
        `Loaded draft for ${SHORT_MONTHS[targetMonth - 1]} ${targetYear} (${periodDraft.summary.rows.length} employees).`
      );
      return;
    }

    setSummary(null);
    setUploadedFiles([]);
    setLastDirectPayment(periodDraft?.lastDirectPayment ?? null);
    setPaymentDate(periodDraft?.paymentDate || computeDefaultFoxPaymentDate(targetMonth, targetYear));

    let runsList = savedRuns;
    if (runsList.length === 0) {
      try {
        runsList = await listSavedPayrollRuns(company.id);
        if (periodRequestIdRef.current !== requestId) return;
        setSavedRuns(runsList);
      } catch {
        runsList = [];
      }
    }

    const matchedRun = runsList.find(
      (r) => r.wage_month === targetMonth && r.wage_year === targetYear
    );

    if (matchedRun) {
      setLoadingPeriod(true);
      try {
        const loaded = await loadSavedPayrollRunById(matchedRun.id, company.id);
        if (periodRequestIdRef.current !== requestId) return;
        setSummary(loaded.summary);
        setUploadedFiles(['Cloud History']);
        setStatusMsg(
          `Loaded saved Pay Run for ${SHORT_MONTHS[targetMonth - 1]} ${targetYear} (${loaded.summary.rows.length} employees).`
        );
      } catch (err) {
        if (periodRequestIdRef.current !== requestId) return;
        setErrorMsg(extractReadableError(err, 'Could not load saved run for this month.'));
      } finally {
        if (periodRequestIdRef.current === requestId) {
          setLoadingPeriod(false);
        }
      }
    } else {
      setStatusMsg(
        `No payroll data found for ${SHORT_MONTHS[targetMonth - 1]} ${targetYear}. Import attendance to start this month.`
      );
    }
  };

  const handleMonthChange = (newMonth: number) => {
    void switchBillingPeriod(newMonth, wageYear);
  };

  const handleYearChange = (newYear: number) => {
    void switchBillingPeriod(wageMonth, newYear);
  };

  const availableDepts = useMemo(() => {
    if (!summary) return [];
    const set = new Set<number>();
    summary.rows.forEach((r) => set.add(r.result.deptCode ?? 1));
    return Array.from(set).sort((a, b) => a - b);
  }, [summary]);

  const visibleRows = useMemo(() => {
    if (!summary) return [];
    const q = searchQuery.trim().toLowerCase();
    return summary.rows.filter((r) => {
      const deptMatch = deptFilter === 'ALL' || String(r.result.deptCode ?? 1) === deptFilter;
      if (!deptMatch) return false;
      if (activeFilter === 'PANT_NAGAR_ESIC') {
        const isPntEsic = r.result.branchLocation === 'PANT_NAGAR' || Boolean(r.result.esicIpNumber);
        if (!isPntEsic) return false;
      }
      if (q) {
        const matchName = r.result.memberName.toLowerCase().includes(q);
        const matchUan = (r.result.uan || '').toLowerCase().includes(q);
        const matchId = (r.rawInput.employeeId || '').toLowerCase().includes(q);
        const matchAc = (r.rawInput.bankAccountNumber || '').toLowerCase().includes(q);
        const matchIfsc = (r.rawInput.ifscCode || '').toLowerCase().includes(q);
        return matchName || matchUan || matchId || matchAc || matchIfsc;
      }
      return true;
    });
  }, [summary, activeFilter, deptFilter, searchQuery]);

  const payoutItems = useMemo(() => buildEmployeePayoutList(visibleRows), [visibleRows]);

  const missingBankCount = useMemo(
    () => payoutItems.filter((item) => !item.hasBankDetails).length,
    [payoutItems]
  );

  const visibleTotals = useMemo(() => {
    return visibleRows.reduce(
      (acc, { rawInput, result }) => {
        acc.otHrs += rawInput.printedOtHours ?? rawInput.otHours ?? 0;
        acc.otAmt += rawInput.overtimeWages ?? 0;
        acc.gross += result.totalEarnings;
        acc.pf += result.empPf;
        acc.emprPf += result.emprEps + result.emprPfDiff;
        acc.esic += result.empEsic;
        acc.emprEsic += result.emprEsic;
        acc.pt += result.pt;
        acc.lwf += result.empLwf;
        acc.ded += result.totalDeductions;
        acc.net += result.netPayable;
        return acc;
      },
      { otHrs: 0, otAmt: 0, gross: 0, pf: 0, emprPf: 0, esic: 0, emprEsic: 0, pt: 0, lwf: 0, ded: 0, net: 0 }
    );
  }, [visibleRows]);

  const fullMonthName = new Date(wageYear, wageMonth - 1, 1).toLocaleString('en-IN', { month: 'long' });

  const handleBlockedImportAttempt = () => {
    setStatusMsg('');
    setErrorMsg(
      `Payroll for ${fullMonthName} ${wageYear} is ALREADY SUBMITTED & APPROVED. Re-importing or appending files for the same month is not allowed. Please select a different Month/Year.`
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, appendMode = false) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    // Guard: prevent re-import if this Month & Year is already approved & saved
    if (isCurrentPeriodSubmitted) {
      e.target.value = '';
      handleBlockedImportAttempt();
      return;
    }

    try {
      setErrorMsg('');
      const filesArray = Array.from(fileList);
      let combinedRows: ParsedPayrollRow[] = appendMode && summary ? [...summary.rows] : [];
      const newNames: string[] = appendMode ? [...uploadedFiles] : [];
      let allHeaders: string[] = appendMode && summary?.detectedHeaders ? [...summary.detectedHeaders] : [];

      for (const file of filesArray) {
        const parsed = await parseAndCalculateExcel(
          file,
          wageMonth,
          wageYear,
          {
            pfWageCeiling: pfCeiling || 25000,
            esicWageLimit: 21000,
            enforcePfCeiling: pfCeiling > 0,
          },
          'SAMBHAJI_NAGAR' as BranchLocation
        );
        combinedRows = [...combinedRows, ...parsed.rows];
        newNames.push(`${file.name} (${parsed.rows.length})`);
        if (parsed.detectedHeaders) {
          allHeaders = Array.from(new Set([...allHeaders, ...parsed.detectedHeaders]));
        }
      }

      if (!appendMode) {
        setDeptFilter('ALL');
      }
      setUploadedFiles(newNames);
      setSummary(buildSummaryFromRows(combinedRows, allHeaders));
      setStatusMsg(
        `Imported ${filesArray.length} file(s) for ${SHORT_MONTHS[wageMonth - 1]} ${wageYear} — ${combinedRows.length} employees ready.`
      );
    } catch (err) {
      setErrorMsg(extractReadableError(err, 'Excel/DBF parsing error.'));
    } finally {
      e.target.value = '';
    }
  };

  const handleClearWorkspaceData = () => {
    if (isCurrentPeriodSubmitted) {
      setErrorMsg(
        `Payroll for ${fullMonthName} ${wageYear} is ALREADY SUBMITTED & APPROVED and cannot be cleared or overwritten.`
      );
      return;
    }
    setSummary(null);
    setUploadedFiles([]);
    setLastDirectPayment(null);
    setDeptFilter('ALL');
    setSearchQuery('');
    setErrorMsg('');
    setStatusMsg(
      `Cleared ${SHORT_MONTHS[wageMonth - 1]} ${wageYear} data. Ready to upload the correct Excel / DBF file.`
    );
    removePeriodDraft(company.id, wageYear, wageMonth);
  };

  const handleSaveBranchCodes = async () => {
    setSavingCodes(true);
    setErrorMsg('');
    const mh = branding.branches.SAMBHAJI_NAGAR;
    const uk = branding.branches.PANT_NAGAR;
    const { error } = await supabase
      .from('companies')
      .update({
        sambhaji_nagar_address: mh.addressLine,
        pf_establishment_code: mh.pfEstablishmentCode || null,
        esic_employer_code: mh.esicEmployerCode || null,
        pant_nagar_address: uk.addressLine,
        pant_nagar_pf_code: uk.pfEstablishmentCode || null,
        pant_nagar_esic_code: uk.esicEmployerCode || null,
      })
      .eq('id', company.id);
    setSavingCodes(false);
    if (error) setErrorMsg(error.message);
    else setStatusMsg('Organisation statutory codes saved.');
  };

  const handleSaveCloud = async () => {
    if (!summary || savingCloud) return;
    setSavingCloud(true);
    setErrorMsg('');
    try {
      await savePayrollRunToSupabase({
        companyId: company.id,
        wageMonth,
        wageYear,
        pfCeiling: pfCeiling || 0,
        summary,
      });
      const updated = await listSavedPayrollRuns(company.id);
      setSavedRuns(updated);

      const hookResults = await dispatchCompanyWebhooks(company.id, 'payroll.approved', {
        companyName: branding.companyName,
        wageMonth,
        wageYear,
        totalEmployees: summary.rows.length,
        totalGross: Math.round(summary.totals.totalGross),
        totalNetPayable: Math.round(summary.totals.totalNetPayable),
      });
      const hookNote =
        hookResults.length > 0
          ? ` • Webhooks: ${hookResults.filter((r) => r.ok).length}/${hookResults.length} delivered`
          : '';

      setStatusMsg(
        `Pay Run for ${fullMonthName} ${wageYear} (${summary.rows.length} employees) Approved & Saved. Same-month re-imports are now locked.${hookNote}`
      );
    } catch (err) {
      setErrorMsg(`Save failed: ${extractReadableError(err)}`);
    } finally {
      setSavingCloud(false);
    }
  };

  const handleExportAccountPayouts = () => {
    try {
      const stats = downloadEmployeeAccountPayoutExcel(
        visibleRows,
        branding.companyName,
        wageMonth,
        wageYear
      );
      if (stats.missingBankCount > 0) {
        setStatusMsg(
          `Exported ${stats.totalEmployees} individual employee payouts (₹${stats.totalAmount.toLocaleString('en-IN')}). Note: ${stats.missingBankCount} employee(s) are missing Account No. or IFSC.`
        );
      } else {
        setStatusMsg(
          `Exported ${stats.totalEmployees} individual employee payouts (₹${stats.totalAmount.toLocaleString('en-IN')}) with verified Account & IFSC.`
        );
      }
    } catch (e) {
      setErrorMsg(extractReadableError(e, 'Failed to export employee payouts.'));
    }
  };

  const handleExportSalarySheetExcel = () => {
    const pfCode = (branding.branches.SAMBHAJI_NAGAR.pfEstablishmentCode || 'MH/AB/01575').trim();
    const wagePeriodText = `${fullMonthName.toUpperCase()} ${wageYear}`;

    const headers = [
      'SR. NO.',
      'WAGE MONTH & YEAR',
      'PF NO. OF EMPLOYEE',
      'NAME OF EMPLOYEE',
      'ESI NO.',
      'UAN NO.',
      'BANK NAME',
      'BANK ACCOUNT NO.',
      'IFSC CODE',
      'NATURE OF WORK',
      'TOTAL DAYS PAYABLE',
      'OVER TIME HOURS',
      'RATE: BS.+DA',
      'RATE: HRA',
      'RATE: EDUCATION',
      'RATE: CONVEY.',
      'RATE: WASHING',
      'RATE: MEAL',
      'PAYABLE: BS.+DA',
      'PAYABLE: HRA',
      'PAYABLE: EDUCATION',
      'PAYABLE: CONVEY.',
      'PAYABLE: WASHING',
      'PAYABLE: MEAL',
      'MISC: R.A.B.',
      'MISC: OVER TIME AMOUNT',
      'MISC: ARREARS',
      'GROSS WAGES',
      'ADVANCE',
      'LWF',
      'E.S.I',
      'PF',
      'PT',
      'TOTAL DEDUCTION',
      'NET WAGES PAYABLE',
      'DATE OF PAYMENT',
      'DEPT',
    ];

    const dataRows = visibleRows.map(({ rawInput, result }, idx) => {
      const pfNoFormatted = rawInput.pfMemberNumber
        ? `${pfCode}/${rawInput.pfMemberNumber}`
        : rawInput.employeeId;

      const rateBsdaDa = Number((rawInput.rateBasicPerDay ?? 0).toFixed(2));
      const rateHra = Number((rawInput.rateHraPerDay ?? 0).toFixed(2));
      const rateEdu = Number((rawInput.rateEducationPerDay ?? 0).toFixed(2));
      const rateConv = Number((rawInput.rateConveyancePerDay ?? 0).toFixed(2));
      const rateWash = Number((rawInput.rateWashingPerDay ?? 0).toFixed(2));
      const rateMeal = Number((rawInput.rateMealPerDay ?? 0).toFixed(2));

      return [
        idx + 1,
        wagePeriodText,
        pfNoFormatted,
        result.memberName,
        result.esicIpNumber || '',
        result.uan || '',
        rawInput.bankName || '',
        rawInput.bankAccountNumber || '',
        (rawInput.ifscCode || '').toUpperCase(),
        rawInput.natureOfWork || 'UNSKILLED',
        Number((rawInput.paidDays ?? 0).toFixed(2)),
        Number((rawInput.printedOtHours ?? rawInput.otHours ?? 0).toFixed(2)),
        rateBsdaDa,
        rateHra,
        rateEdu,
        rateConv,
        rateWash,
        rateMeal,
        Math.round((rawInput.earnedBasic ?? 0) + (rawInput.earnedDa ?? 0)),
        Math.round(rawInput.earnedHra ?? 0),
        Math.round(rawInput.earnedEducation ?? 0),
        Math.round(rawInput.earnedSpecialAllowance ?? 0),
        Math.round(rawInput.earnedWashing ?? 0),
        Math.round(rawInput.earnedBonusMeal ?? 0),
        Math.round(rawInput.rabMiscAmount ?? 0),
        Math.round(rawInput.overtimeWages ?? 0),
        Math.round(rawInput.arrearsWages ?? 0),
        Math.round(result.totalEarnings),
        Math.round(rawInput.otherDeductions ?? 0),
        Math.round(result.empLwf),
        Math.round(result.empEsic),
        Math.round(result.empPf),
        Math.round(result.pt),
        Math.round(result.totalDeductions),
        Math.round(result.netPayable),
        paymentDate,
        result.deptCode ?? 1,
      ];
    });

    // Include Company Name, Site, and Wage Month & Year at the top of the Excel sheet
    const titleRows = [
      [`COMPANY: ${branding.companyName}`],
      [`PRINCIPAL EMPLOYER / SITE: ${siteName}`],
      [`WAGE MONTH & YEAR: ${wagePeriodText}`, '', `DATE OF PAYMENT: ${paymentDate}`],
      [],
      headers,
    ];

    const ws = XLSX.utils.aoa_to_sheet([...titleRows, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${SHORT_MONTHS[wageMonth - 1]}_${wageYear}`);

    const safeCompany = branding.companyName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    XLSX.writeFile(wb, `${safeCompany}_Salary_Sheet_${fullMonthName}_${wageYear}.xlsx`);
  };

  const billingMonthLabel = `${SHORT_MONTHS[wageMonth - 1] ?? wageMonth}-${wageYear}`;
  const totalPayrollCost = visibleTotals.gross + visibleTotals.emprPf + visibleTotals.emprEsic;

  return (
    <div className="rk-warm-shell min-h-[calc(100vh-56px)] flex flex-col lg:flex-row bg-[#EAE7E1] text-[#1C1C1B]">
      {/* Matte Charcoal Left Rail Matching Reference */}
      <aside className="w-full lg:w-64 shrink-0 bg-[#1C1C1B] text-[#C9C4BA] flex flex-col justify-between border-r border-[#2E2D2B]">
        <div className="p-4 space-y-5">
          <div className="rounded-2xl bg-[#262523] border border-[#363532] p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9DAE88]">
              Organisation
            </div>
            <div className="text-sm font-semibold text-[#F7F5F0] truncate mt-0.5">
              {branding.companyName}
            </div>
            <div className="text-[11px] text-[#9E998F] truncate mt-0.5">{siteName}</div>
          </div>

          <nav className="space-y-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setWorkspaceSection('PAYROLL')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                workspaceSection === 'PAYROLL'
                  ? 'bg-[#F7F5F0] text-[#1C1C1B] font-semibold'
                  : 'text-[#C9C4BA] hover:bg-[#272624] hover:text-[#F7F5F0]'
              }`}
            >
              <span>Pay Runs &amp; Registers</span>
              {summary && (
                <span className="px-2 py-0.5 text-[10px] rounded-full bg-[#DCE2D3] text-[#3F4D31] font-semibold">
                  {summary.rows.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceSection('PHASE1_HR')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                workspaceSection === 'PHASE1_HR'
                  ? 'bg-[#F7F5F0] text-[#1C1C1B] font-semibold'
                  : 'text-[#C9C4BA] hover:bg-[#272624] hover:text-[#F7F5F0]'
              }`}
            >
              <span>Employees, KYC &amp; Invoices</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceSection('PHASE2_OPS')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                workspaceSection === 'PHASE2_OPS'
                  ? 'bg-[#F7F5F0] text-[#1C1C1B] font-semibold'
                  : 'text-[#C9C4BA] hover:bg-[#272624] hover:text-[#F7F5F0]'
              }`}
            >
              <span>Attendance &amp; Muster Roll</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceSection('ALL_FEATURES')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                workspaceSection === 'ALL_FEATURES'
                  ? 'bg-[#F7F5F0] text-[#1C1C1B] font-semibold'
                  : 'text-[#C9C4BA] hover:bg-[#272624] hover:text-[#F7F5F0]'
              }`}
            >
              <span>All Features</span>
              <span className="px-2 py-0.5 text-[10px] rounded-full bg-[#DCE2D3] text-[#3F4D31] font-semibold">
                15
              </span>
            </button>

            {summary && (
              <button
                type="button"
                onClick={() => setIsChallanOpen(true)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-[#C9C4BA] hover:bg-[#272624] hover:text-[#F7F5F0] transition-colors cursor-pointer"
              >
                <span>Taxes &amp; Challans</span>
                <span className="text-[10px] text-[#B6C5A2] font-semibold">PF • ESIC</span>
              </button>
            )}
          </nav>
        </div>

        <div className="p-4 border-t border-[#2E2D2B] text-[11px] text-[#9E998F]">
          <div className="font-semibold text-[#F7F5F0]">R K &amp; SONS</div>
          <div className="mt-0.5">Built by A2 DIGITAL</div>
        </div>
      </aside>

      {/* Warm Stone & Alabaster Main Workspace */}
      <main className="flex-1 min-w-0">
        {workspaceSection === 'PHASE1_HR' ? (
          <div className="p-6 max-w-[1600px] mx-auto">
            <div className={`${stoneCardClass} p-5`}>
              <Phase1HrComplianceSuite
                companyId={company.id}
                companyName={branding.companyName}
                establishmentAddress={branding.branches.SAMBHAJI_NAGAR.addressLine}
                siteName={siteName}
                activePayrollRows={visibleRows}
                billingMonthLabel={billingMonthLabel}
              />
            </div>
          </div>
        ) : workspaceSection === 'PHASE2_OPS' ? (
          <div className="p-6 max-w-[1600px] mx-auto">
            <div className={`${stoneCardClass} p-5`}>
              <Phase2OperationsSuite
                companyId={company.id}
                companyName={branding.companyName}
                wageMonth={wageMonth}
                wageYear={wageYear}
                pfCeiling={pfCeiling || 25000}
                activeSummary={summary}
                onPushMusterToPayroll={(newSummary, label) => {
                  if (isCurrentPeriodSubmitted) {
                    handleBlockedImportAttempt();
                    setWorkspaceSection('PAYROLL');
                    return;
                  }
                  setSummary(newSummary);
                  setUploadedFiles([label]);
                  setStatusMsg(`Generated Pay Run for ${newSummary.rows.length} employees from Muster Roll.`);
                  setWorkspaceSection('PAYROLL');
                }}
              />
            </div>
          </div>
        ) : workspaceSection === 'ALL_FEATURES' ? (
          <div className="p-6 max-w-[1600px] mx-auto">
            <AllFeaturesSuite
              company={company}
              branding={branding}
              siteName={siteName}
              paymentDate={paymentDate}
              onChangePaymentDate={setPaymentDate}
              wageMonth={wageMonth}
              wageYear={wageYear}
              pfCeiling={pfCeiling}
              onChangePfCeiling={setPfCeiling}
              payrollRows={summary?.rows ?? []}
              onNavigateSection={setWorkspaceSection}
              onOpenChallans={() => setIsChallanOpen(true)}
              onOpenDirectPay={() => setIsDirectPayOpen(true)}
              onApproveAndSave={handleSaveCloud}
            />
          </div>
        ) : (
          <div className="p-6 max-w-[1600px] mx-auto space-y-5">
            {/* Top Pay Run Header Bar */}
            <div className={`${stoneCardClass} p-5 flex flex-wrap items-center justify-between gap-4`}>
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-lg font-semibold text-[#1C1C1B]">
                    Regular Payroll — {fullMonthName} {wageYear}
                  </h1>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      isCurrentPeriodSubmitted
                        ? 'bg-[#EFE6D5] text-[#6D5224] border-[#DCCAA8]'
                        : summary
                        ? 'bg-[#DCE2D3] text-[#3F4D31] border-[#C3CCB6]'
                        : 'bg-[#EFECE6] text-[#6B675E] border-[#D6D0C4]'
                    }`}
                  >
                    {loadingPeriod
                      ? 'LOADING...'
                      : isCurrentPeriodSubmitted
                      ? 'SUBMITTED & APPROVED'
                      : summary
                      ? 'READY TO FILE'
                      : 'NO DATA'}
                  </span>
                </div>
                <p className="text-xs text-[#6B675E] mt-1">
                  Pay Date: <strong className="text-[#2B2A27]">{paymentDate}</strong> • PF Ceiling:{' '}
                  <strong className="text-[#2B2A27]">₹{pfCeiling.toLocaleString('en-IN')}</strong>
                  {uploadedFiles.length > 0 && ` • Source: ${uploadedFiles.join(', ')}`}
                  {lastDirectPayment &&
                    ` • Last Paid: ₹${lastDirectPayment.amount.toLocaleString('en-IN')} (${lastDirectPayment.referenceId})`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value=""
                  onChange={async (e) => {
                    if (!e.target.value) return;
                    try {
                      const loaded = await loadSavedPayrollRunById(e.target.value, company.id);
                      const m = loaded.runMeta.wage_month;
                      const y = loaded.runMeta.wage_year;
                      const pDate = computeDefaultFoxPaymentDate(m, y);
                      setWageMonth(m);
                      setWageYear(y);
                      setPaymentDate(pDate);
                      setDeptFilter('ALL');
                      setSearchQuery('');
                      setErrorMsg('');
                      setSummary(loaded.summary);
                      setUploadedFiles(['Cloud History']);
                      setStatusMsg(`Loaded saved Pay Run for ${SHORT_MONTHS[m - 1]} ${y}.`);
                    } catch (err) {
                      setErrorMsg(extractReadableError(err, 'Could not load saved run.'));
                    }
                  }}
                  className={`${secondaryBtnClass} px-3 py-2 text-xs cursor-pointer`}
                >
                  <option value="">Pay Run History ({savedRuns.length})</option>
                  {savedRuns.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.wage_month}/{r.wage_year} ({r.total_employees} Emp)
                    </option>
                  ))}
                </select>

                <select
                  value={wageMonth}
                  onChange={(e) => handleMonthChange(Number(e.target.value))}
                  className={`${secondaryBtnClass} px-3 py-2 text-xs cursor-pointer`}
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      {new Date(2026, i, 1).toLocaleString('en-IN', { month: 'long' })}
                    </option>
                  ))}
                </select>

                <select
                  value={wageYear}
                  onChange={(e) => handleYearChange(Number(e.target.value))}
                  className={`${secondaryBtnClass} px-3 py-2 text-xs cursor-pointer`}
                >
                  {[2025, 2026, 2027].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>

                <select
                  value={pfCeiling}
                  onChange={(e) => setPfCeiling(Number(e.target.value))}
                  className={`${secondaryBtnClass} px-3 py-2 text-xs cursor-pointer`}
                >
                  <option value={25000}>PF Cap: ₹25,000</option>
                  <option value={0}>PF: Actual Basic</option>
                  <option value={15000}>PF Cap: ₹15,000</option>
                </select>

                <button
                  type="button"
                  onClick={downloadSamplePayrollTemplate}
                  className={`${secondaryBtnClass} px-3 py-2 text-xs cursor-pointer`}
                >
                  Sample Template
                </button>

                {isCurrentPeriodSubmitted ? (
                  <button
                    type="button"
                    onClick={handleBlockedImportAttempt}
                    className="px-4 py-2 rounded-xl bg-[#E4DFD5] text-[#6B675E] border border-[#D6D0C4] text-xs font-semibold cursor-not-allowed"
                  >
                    Already Submitted ({SHORT_MONTHS[wageMonth - 1]} {wageYear})
                  </button>
                ) : (
                  <>
                    <label className={`${primaryBtnClass} cursor-pointer px-4 py-2 text-xs inline-flex items-center gap-1.5`}>
                      <span>Import Attendance (.xlsx / .dbf)</span>
                      <input
                        type="file"
                        multiple
                        accept=".xlsx,.xls,.csv,.dbf"
                        onChange={(e) => handleFileUpload(e, false)}
                        className="hidden"
                      />
                    </label>

                    {summary && (
                      <label className={`${secondaryBtnClass} cursor-pointer px-3 py-2 text-xs`}>
                        + Append File
                        <input
                          type="file"
                          multiple
                          accept=".xlsx,.xls,.csv,.dbf"
                          onChange={(e) => handleFileUpload(e, true)}
                          className="hidden"
                        />
                      </label>
                    )}

                    {(summary || uploadedFiles.length > 0) && (
                      <button
                        type="button"
                        onClick={handleClearWorkspaceData}
                        className="px-3 py-2 rounded-xl bg-[#F5E4DF] hover:bg-[#EBD3CC] text-[#8E3B28] border border-[#DFB8AE] text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Clear Data
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Collapsible Organisation & Statutory Profile Card */}
            <div className={`${stoneCardClass} overflow-hidden`}>
              <div className="px-5 py-3.5 bg-[#EFECE6]/80 border-b border-[#DDD8CE] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#1C1C1B]">
                    Establishment Profile &amp; Statutory Registration Numbers
                  </span>
                  <span className="text-[11px] text-[#6B675E]">
                    (PF: {branding.branches.SAMBHAJI_NAGAR.pfEstablishmentCode} • ESIC:{' '}
                    {branding.branches.SAMBHAJI_NAGAR.esicEmployerCode || 'Not Set'})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveBranchCodes}
                    disabled={savingCodes}
                    className={`${secondaryBtnClass} px-3 py-1.5 text-xs cursor-pointer`}
                  >
                    {savingCodes ? 'Saving...' : 'Save Settings'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowOrgSettings((prev) => !prev)}
                    className={`${secondaryBtnClass} px-2.5 py-1.5 text-xs cursor-pointer`}
                  >
                    {showOrgSettings ? 'Collapse' : 'Edit Codes'}
                  </button>
                </div>
              </div>

              {showOrgSettings && (
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block font-semibold text-[#3D3B36] mb-1">
                        Principal Employer / Site Name
                      </label>
                      <input
                        value={siteName}
                        onChange={(e) => setSiteName(e.target.value)}
                        className={stoneInputClass}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#3D3B36] mb-1">
                        Pay Day (Wage Register Header)
                      </label>
                      <input
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        className={`${stoneInputClass} font-mono`}
                      />
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#EFECE6] p-4 border border-[#DDD8CE] space-y-2.5 text-xs">
                    <div className="font-semibold text-[#1C1C1B]">
                      Establishment Address &amp; Statutory Codes
                    </div>
                    <input
                      placeholder="Establishment Address"
                      value={branding.branches.SAMBHAJI_NAGAR.addressLine}
                      onChange={(e) =>
                        setBranding({
                          ...branding,
                          branches: {
                            ...branding.branches,
                            SAMBHAJI_NAGAR: {
                              ...branding.branches.SAMBHAJI_NAGAR,
                              addressLine: e.target.value,
                            },
                          },
                        })
                      }
                      className={stoneInputClass}
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <input
                        placeholder="EPFO Code (MH/AB/01575)"
                        value={branding.branches.SAMBHAJI_NAGAR.pfEstablishmentCode ?? ''}
                        onChange={(e) =>
                          setBranding({
                            ...branding,
                            branches: {
                              ...branding.branches,
                              SAMBHAJI_NAGAR: {
                                ...branding.branches.SAMBHAJI_NAGAR,
                                pfEstablishmentCode: e.target.value,
                              },
                            },
                          })
                        }
                        className={`${stoneInputClass} font-mono`}
                      />
                      <input
                        placeholder="ESIC Code"
                        value={branding.branches.SAMBHAJI_NAGAR.esicEmployerCode ?? ''}
                        onChange={(e) =>
                          setBranding({
                            ...branding,
                            branches: {
                              ...branding.branches,
                              SAMBHAJI_NAGAR: {
                                ...branding.branches.SAMBHAJI_NAGAR,
                                esicEmployerCode: e.target.value,
                              },
                            },
                          })
                        }
                        className={`${stoneInputClass} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-[#F5E4DF] border border-[#DFB8AE] text-[#8E3B28] text-xs font-medium">
                {errorMsg}
              </div>
            )}
            {statusMsg && (
              <div className="p-3.5 rounded-xl bg-[#DCE2D3] border border-[#C3CCB6] text-[#3F4D31] text-xs font-medium">
                {statusMsg}
              </div>
            )}

            {!summary && !loadingPeriod && (
              <div className={`${stoneCardClass} p-10 text-center space-y-2`}>
                <div className="text-sm font-semibold text-[#1C1C1B]">
                  No Payroll Data for {fullMonthName} {wageYear}
                </div>
                <p className="text-xs text-[#6B675E]">
                  Click <strong>Import Attendance (.xlsx / .dbf)</strong> above to upload the attendance sheet for{' '}
                  {fullMonthName} {wageYear}.
                </p>
              </div>
            )}

            {summary && (
              <>
                {missingBankCount > 0 && (
                  <div className="p-3.5 rounded-xl bg-[#EFE6D5] border border-[#DCCAA8] text-[#6D5224] text-xs font-medium flex items-center justify-between gap-2">
                    <span>
                      <strong>{missingBankCount}</strong> employee(s) in the current view are missing a Bank Account Number or IFSC Code.
                    </span>
                    <button
                      type="button"
                      onClick={handleExportAccountPayouts}
                      className="underline font-semibold cursor-pointer"
                    >
                      Download Payout Sheet to Review
                    </button>
                  </div>
                )}

                {/* 4-Column Summary Banner */}
                <div className={`${stoneCardClass} p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-[#DDD8CE]`}>
                  <div className="pt-2 sm:pt-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B675E]">
                      Total Payroll Cost
                    </div>
                    <div className="text-2xl font-semibold text-[#1C1C1B] mt-1">
                      ₹{totalPayrollCost.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-[#6B675E] mt-1">
                      Gross ₹{visibleTotals.gross.toLocaleString('en-IN')} + Employer Statutory
                    </div>
                  </div>

                  <div className="pt-4 sm:pt-0 sm:pl-6">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B675E]">
                      Employees&apos; Net Pay
                    </div>
                    <div className="text-2xl font-semibold text-[#4D5E3C] mt-1">
                      ₹{visibleTotals.net.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-[#6B675E] mt-1">
                      {visibleRows.length} Active Employees • {visibleTotals.otHrs.toFixed(2)} OT Hrs
                    </div>
                  </div>

                  <div className="pt-4 sm:pt-0 sm:pl-6">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B675E]">
                      Taxes &amp; Deductions
                    </div>
                    <div className="text-2xl font-semibold text-[#1C1C1B] mt-1">
                      ₹{visibleTotals.ded.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-[#6B675E] mt-1">
                      PF ₹{visibleTotals.pf.toLocaleString('en-IN')} • ESIC ₹{visibleTotals.esic.toLocaleString('en-IN')} • PT ₹{visibleTotals.pt.toLocaleString('en-IN')}
                    </div>
                  </div>

                  <div className="pt-4 sm:pt-0 sm:pl-6 flex flex-col justify-between">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B675E]">
                        Pay Day &amp; Filing
                      </div>
                      <div className="text-lg font-semibold text-[#8C5A32] mt-1">{paymentDate}</div>
                    </div>
                    <div className="flex gap-2 mt-2">
                      <button
                        type="button"
                        onClick={handleSaveCloud}
                        disabled={savingCloud}
                        className={`${primaryBtnClass} px-3 py-1.5 text-xs cursor-pointer disabled:opacity-60`}
                      >
                        {savingCloud
                          ? 'Saving...'
                          : isCurrentPeriodSubmitted
                          ? 'Approved ✓'
                          : 'Approve & Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsChallanOpen(true)}
                        className={`${secondaryBtnClass} px-3 py-1.5 text-xs cursor-pointer`}
                      >
                        View Challans
                      </button>
                    </div>
                  </div>
                </div>

                {/* Filter Bar & Export Actions */}
                <div className={`${stoneCardClass} p-4 flex flex-wrap items-center justify-between gap-3`}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveFilter('SAMBHAJI_NAGAR')}
                      className={`px-3.5 py-2 rounded-xl font-semibold transition-colors cursor-pointer ${
                        activeFilter === 'SAMBHAJI_NAGAR'
                          ? 'bg-[#1C1C1B] text-[#F7F5F0]'
                          : 'bg-[#EFECE6] text-[#2B2A27] hover:bg-[#E4DFD5]'
                      }`}
                    >
                      All Employees ({summary.rows.length})
                    </button>

                    <select
                      value={deptFilter}
                      onChange={(e) => setDeptFilter(e.target.value)}
                      className={`${secondaryBtnClass} px-3 py-2 text-xs cursor-pointer`}
                    >
                      <option value="ALL">All Departments ({summary.rows.length})</option>
                      {availableDepts.map((d) => (
                        <option key={d} value={String(d)}>
                          Dept {d} ({summary.rows.filter((r) => (r.result.deptCode ?? 1) === d).length})
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      placeholder="Search name, UAN, A/c or IFSC..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className={`${stoneInputClass} w-56`}
                    />
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        downloadWageRegisterPdf(visibleRows, branding, wageMonth, wageYear, {
                          siteName,
                          paymentDate,
                          unitFilter: activeFilter === 'PANT_NAGAR_ESIC' ? 'PANT_NAGAR' : 'SAMBHAJI_NAGAR',
                        })
                      }
                      className={`${secondaryBtnClass} px-3 py-2 cursor-pointer`}
                    >
                      Wage Register (PDF)
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBatchPayslipsPdf(visibleRows, branding, wageMonth, wageYear)}
                      className={`${secondaryBtnClass} px-3 py-2 cursor-pointer`}
                    >
                      All Payslips (PDF)
                    </button>
                    <button
                      type="button"
                      onClick={handleExportAccountPayouts}
                      className={`${secondaryBtnClass} px-3 py-2 cursor-pointer`}
                    >
                      Account Payouts (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDirectPayOpen(true)}
                      className={`${primaryBtnClass} px-3 py-2 cursor-pointer`}
                    >
                      Direct Payment
                    </button>
                    <button
                      type="button"
                      onClick={handleExportSalarySheetExcel}
                      className={`${secondaryBtnClass} px-3 py-2 cursor-pointer`}
                    >
                      Export Excel
                    </button>
                  </div>
                </div>

                {/* Clean Data Table */}
                <div className={`${stoneCardClass} overflow-x-auto`}>
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="bg-[#EFECE6] text-[#6B675E] font-semibold uppercase tracking-wider border-b border-[#DDD8CE]">
                      <tr>
                        <th className="py-3.5 px-4">#</th>
                        <th className="py-3.5 px-4">Employee Name</th>
                        <th className="py-3.5 px-4 text-center">Dept</th>
                        <th className="py-3.5 px-4">UAN</th>
                        <th className="py-3.5 px-4">Bank A/c &amp; IFSC</th>
                        <th className="py-3.5 px-4 text-right">Paid Days</th>
                        <th className="py-3.5 px-4 text-right">OT Hrs</th>
                        <th className="py-3.5 px-4 text-right">OT Amt</th>
                        <th className="py-3.5 px-4 text-right">Gross Pay</th>
                        <th className="py-3.5 px-4 text-right">PF</th>
                        <th className="py-3.5 px-4 text-right">ESIC</th>
                        <th className="py-3.5 px-4 text-right">PT</th>
                        <th className="py-3.5 px-4 text-right">LWF</th>
                        <th className="py-3.5 px-4 text-right">Net Pay</th>
                        <th className="py-3.5 px-4 text-center">Payslip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7E3DA]">
                      {visibleRows.map((row, idx) => {
                        const payout = payoutItems[idx];
                        return (
                          <tr
                            key={`${row.rawInput.employeeId}-${row.result.uan}-${idx}`}
                            className="hover:bg-[#EFECE6]/70 transition-colors"
                          >
                            <td className="py-3 px-4 text-[#8E897E]">{idx + 1}</td>
                            <td className="py-3 px-4 font-semibold text-[#1C1C1B]">{row.result.memberName}</td>
                            <td className="py-3 px-4 text-center">
                              <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[#EFECE6] text-[#3D3B36] border border-[#D6D0C4]">
                                {row.result.deptCode ?? 1}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-[#57534B]">{row.result.uan || '—'}</td>
                            <td className="py-3 px-4 font-mono">
                              {payout?.hasBankDetails ? (
                                <span className="text-[#2B2A27]">
                                  {payout.accountNumber} • {payout.ifscCode}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-[#EFE6D5] text-[#6D5224] border border-[#DCCAA8]">
                                  Missing A/c or IFSC
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right text-[#3D3B36]">
                              {row.rawInput.paidDays}/{row.rawInput.daysInMonth}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-[#8C5A32] font-medium">
                              {(row.rawInput.printedOtHours ?? row.rawInput.otHours ?? 0).toFixed(2)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-[#8C5A32] font-medium">
                              ₹{Math.round(row.rawInput.overtimeWages).toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-4 text-right font-medium text-[#1C1C1B]">
                              ₹{row.result.totalEarnings.toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-4 text-right text-[#8E3B28]">₹{row.result.empPf}</td>
                            <td className="py-3 px-4 text-right text-[#8E3B28]">₹{row.result.empEsic}</td>
                            <td className="py-3 px-4 text-right text-[#8E3B28]">₹{row.result.pt}</td>
                            <td className="py-3 px-4 text-right text-[#8E3B28]">₹{row.result.empLwf}</td>
                            <td className="py-3 px-4 text-right font-semibold text-[#4D5E3C]">
                              ₹{row.result.netPayable.toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <button
                                type="button"
                                onClick={() => downloadSinglePayslipPdf(row, branding)}
                                className="px-2.5 py-1 rounded-lg bg-[#EFECE6] hover:bg-[#1C1C1B] text-[#1C1C1B] hover:text-[#F7F5F0] border border-[#D6D0C4] hover:border-[#1C1C1B] text-[11px] font-semibold transition-colors cursor-pointer"
                              >
                                View PDF
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {summary && (
          <>
            <StatutoryChallanModal
              isOpen={isChallanOpen}
              onClose={() => setIsChallanOpen(false)}
              summary={summary}
              wageMonth={wageMonth}
              wageYear={wageYear}
              companyName={branding.companyName}
              initialBranch="ALL"
            />

            <DirectClientPaymentModal
              isOpen={isDirectPayOpen}
              onClose={() => setIsDirectPayOpen(false)}
              companyName={`${branding.companyName} (${payoutItems.length} Employees)`}
              billingPeriod={`${fullMonthName} ${wageYear}`}
              defaultAmount={Math.round(visibleTotals.net)}
              onPaymentRecorded={(record) => {
                setLastDirectPayment(record);
                void dispatchCompanyWebhooks(company.id, 'payroll.direct_payment', {
                  companyName: branding.companyName,
                  wageMonth,
                  wageYear,
                  method: record.method,
                  amount: record.amount,
                  referenceId: record.referenceId,
                  paidAt: record.paidAt,
                });
                setStatusMsg(
                  `Direct payment (${record.method}) of ₹${record.amount.toLocaleString('en-IN')} across ${payoutItems.length} employee accounts recorded — Ref: ${record.referenceId} (${record.paidAt})`
                );
              }}
            />
          </>
        )}
      </main>
    </div>
  );
};