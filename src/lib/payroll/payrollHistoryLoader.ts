import { supabase } from '../supabaseClient';
import { ExcelParseSummary, ParsedPayrollRow } from './excelPayrollParser';
import { BranchLocation, StateCode } from './statutoryEngine';

export interface SavedPayrollRunMeta {
  id: string;
  company_id: string;
  wage_month: number;
  wage_year: number;
  pf_ceiling_applied: number;
  total_employees: number;
  total_gross: number;
  total_net_payable: number;
  created_at?: string;
}

export interface LoadedPayrollRun {
  runMeta: SavedPayrollRunMeta;
  summary: ExcelParseSummary;
}

export async function listSavedPayrollRuns(companyId: string): Promise<SavedPayrollRunMeta[]> {
  if (!companyId) return [];

  const { data, error } = await supabase
    .from('payroll_runs')
    .select(
      'id, company_id, wage_month, wage_year, pf_ceiling_applied, total_employees, total_gross, total_net_payable, created_at'
    )
    .eq('company_id', companyId)
    .order('wage_year', { ascending: false })
    .order('wage_month', { ascending: false });

  if (error) throw error;
  return (data ?? []) as SavedPayrollRunMeta[];
}

export async function loadSavedPayrollRunById(
  runId: string,
  expectedCompanyId?: string
): Promise<LoadedPayrollRun> {
  if (!runId) {
    throw new Error('Missing payroll run ID.');
  }

  let runQuery = supabase
    .from('payroll_runs')
    .select(
      'id, company_id, wage_month, wage_year, pf_ceiling_applied, total_employees, total_gross, total_net_payable, created_at'
    )
    .eq('id', runId);

  if (expectedCompanyId) {
    runQuery = runQuery.eq('company_id', expectedCompanyId);
  }

  const { data: runMeta, error: runErr } = await runQuery.single();
  if (runErr || !runMeta) {
    throw new Error('Payroll run not found or access denied for this company.');
  }

  const scopedCompanyId = expectedCompanyId || (runMeta.company_id as string);

  const { data: items, error: itemsErr } = await supabase
    .from('payroll_items')
    .select('*')
    .eq('payroll_run_id', runId)
    .eq('company_id', scopedCompanyId)
    .order('emp_code', { ascending: true });

  if (itemsErr) throw itemsErr;

  const rows: ParsedPayrollRow[] = (items ?? []).map((row) => {
    const gross = Number(row.gross_earnings ?? 0);
    const empPf = Number(row.emp_pf ?? 0);
    const emprEps = Number(row.empr_eps ?? 0);
    const emprPfDiff = Number(row.empr_pf_diff ?? 0);
    const empEsic = Number(row.emp_esic ?? 0);
    const emprEsic = Number(row.empr_esic ?? 0);
    const pt = Number(row.pt ?? 0);
    const empLwf = Number(row.emp_lwf ?? 0);
    const emprLwf = Number(row.empr_lwf ?? 0);
    const tds = Number(row.tds ?? 0);
    const otherDed = Number(row.other_deductions ?? 0);
    const totalDeductions = Number(row.total_deductions ?? 0);
    const netPayable = Number(row.net_payable ?? 0);

    return {
      rawInput: {
        employeeId: String(row.emp_code ?? ''),
        memberName: String(row.member_name ?? ''),
        uan: row.uan ? String(row.uan) : '',
        esicIpNumber: row.esic_ip_number ? String(row.esic_ip_number) : '',
        branchLocation: (row.branch_location as BranchLocation) || 'SAMBHAJI_NAGAR',
        stateCode: (row.state_code as StateCode) || 'MH',
        daysInMonth: Number(row.days_in_month ?? 30),
        paidDays: Number(row.paid_days ?? 0),
        earnedBasic: Number(row.earned_basic ?? 0),
        earnedDa: Number(row.earned_da ?? 0),
        earnedHra: Number(row.earned_hra ?? 0),
        earnedSpecialAllowance: Number(row.earned_special_allowance ?? 0),
        overtimeWages: Number(row.overtime_wages ?? 0),
        otherDeductions: otherDed,
        bankAccountNumber: row.bank_account_number ? String(row.bank_account_number) : '',
        ifscCode: row.ifsc_code ? String(row.ifsc_code) : '',
      },
      result: {
        memberName: String(row.member_name ?? ''),
        uan: row.uan ? String(row.uan) : '',
        esicIpNumber: row.esic_ip_number ? String(row.esic_ip_number) : '',
        branchLocation: (row.branch_location as BranchLocation) || 'SAMBHAJI_NAGAR',
        stateCode: (row.state_code as StateCode) || 'MH',
        ncpDays: Number(row.ncp_days ?? 0),
        totalEarnings: gross,
        epfWages: Number(row.epf_wages ?? 0),
        epsWages: Number(row.eps_wages ?? 0),
        edliWages: Number(row.edli_wages ?? 0),
        empPf,
        empEsic,
        pt,
        empLwf,
        tds,
        otherDeductions: otherDed,
        totalDeductions,
        netPayable,
        emprEps,
        emprPfDiff,
        emprEsic,
        emprLwf,
        deptCode: 1,
      },
    } as unknown as ParsedPayrollRow;
  });

  const totals = rows.reduce(
    (acc, { result }) => {
      acc.employees += 1;
      acc.totalGross += result.totalEarnings;
      acc.totalEmpPf += result.empPf;
      acc.totalEmprPfAndEps += result.emprEps + result.emprPfDiff;
      acc.totalEmpEsic += result.empEsic;
      acc.totalEmprEsic += result.emprEsic;
      acc.totalPt += result.pt;
      acc.totalLwf += result.empLwf + result.emprLwf;
      acc.totalDeductions += result.totalDeductions;
      acc.totalNetPayable += result.netPayable;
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

  return {
    runMeta: runMeta as SavedPayrollRunMeta,
    summary: { rows, totals },
  };
}