import { supabase } from '../supabaseClient';
import { ExcelParseSummary } from './excelPayrollParser';

function toSafeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function formatSupabaseError(err: unknown, fallback: string): Error {
  if (err instanceof Error) return err;
  if (typeof err === 'object' && err !== null) {
    const e = err as { message?: string; details?: string; hint?: string; code?: string };
    const parts = [e.message, e.details, e.hint].filter(Boolean);
    if (parts.length > 0) {
      return new Error(parts.join(' — '));
    }
  }
  return new Error(fallback);
}

export async function savePayrollRunToSupabase(params: {
  companyId: string;
  wageMonth: number;
  wageYear: number;
  pfCeiling: number;
  summary: ExcelParseSummary;
}): Promise<string> {
  const { companyId, wageMonth, wageYear, pfCeiling, summary } = params;
  const { totals, rows } = summary;

  if (!companyId) {
    throw new Error('Missing company ID. Please select or assign a company before saving.');
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr) {
    throw formatSupabaseError(authErr, 'Authentication check failed while saving payroll run.');
  }

  const runPayload = {
    company_id: companyId,
    wage_month: toSafeNum(wageMonth, 1),
    wage_year: toSafeNum(wageYear, new Date().getFullYear()),
    pf_ceiling_applied: toSafeNum(pfCeiling, 0),
    total_employees: toSafeNum(totals.employees, rows.length),
    total_gross: toSafeNum(totals.totalGross, 0),
    total_emp_pf: toSafeNum(totals.totalEmpPf, 0),
    total_empr_pf_eps: toSafeNum(totals.totalEmprPfAndEps, 0),
    total_emp_esic: toSafeNum(totals.totalEmpEsic, 0),
    total_empr_esic: toSafeNum(totals.totalEmprEsic, 0),
    total_pt: toSafeNum(totals.totalPt, 0),
    total_lwf: toSafeNum(totals.totalLwf, 0),
    total_net_payable: toSafeNum(totals.totalNetPayable, 0),
    created_by: user?.id ?? null,
  };

  const { data: runData, error: runErr } = await supabase
    .from('payroll_runs')
    .upsert(runPayload, { onConflict: 'company_id,wage_month,wage_year' })
    .select('id')
    .single();

  if (runErr || !runData?.id) {
    throw formatSupabaseError(runErr, 'Failed to save payroll_runs header.');
  }

  const runId = runData.id as string;

  const { error: delErr } = await supabase.from('payroll_items').delete().eq('payroll_run_id', runId);
  if (delErr) {
    throw formatSupabaseError(delErr, 'Failed to clear previous payroll_items before saving.');
  }

  const lineItems = rows.map(({ rawInput, result }) => ({
    payroll_run_id: runId,
    company_id: companyId,
    emp_code: String(rawInput.employeeId ?? '').trim() || 'EMP',
    member_name: String(result.memberName ?? '').trim(),
    uan: result.uan ? String(result.uan).trim() : null,
    esic_ip_number: rawInput.esicIpNumber ? String(rawInput.esicIpNumber).trim() : null,
    branch_location: result.branchLocation,
    state_code: result.stateCode,
    days_in_month: toSafeNum(rawInput.daysInMonth, 30),
    paid_days: toSafeNum(rawInput.paidDays, 0),
    ncp_days: toSafeNum(result.ncpDays, 0),
    earned_basic: toSafeNum(rawInput.earnedBasic, 0),
    earned_da: toSafeNum(rawInput.earnedDa, 0),
    earned_hra: toSafeNum(rawInput.earnedHra, 0),
    earned_special_allowance: toSafeNum(rawInput.earnedSpecialAllowance, 0),
    overtime_wages: toSafeNum(rawInput.overtimeWages, 0),
    gross_earnings: toSafeNum(result.totalEarnings, 0),
    epf_wages: toSafeNum(result.epfWages, 0),
    eps_wages: toSafeNum(result.epsWages, 0),
    edli_wages: toSafeNum(result.edliWages, 0),
    emp_pf: toSafeNum(result.empPf, 0),
    emp_esic: toSafeNum(result.empEsic, 0),
    pt: toSafeNum(result.pt, 0),
    emp_lwf: toSafeNum(result.empLwf, 0),
    tds: toSafeNum(result.tds, 0),
    other_deductions: toSafeNum(result.otherDeductions, 0),
    total_deductions: toSafeNum(result.totalDeductions, 0),
    net_payable: toSafeNum(result.netPayable, 0),
    empr_eps: toSafeNum(result.emprEps, 0),
    empr_pf_diff: toSafeNum(result.emprPfDiff, 0),
    empr_edli: 0,
    empr_pf_admin: 0,
    empr_esic: toSafeNum(result.emprEsic, 0),
    empr_lwf: toSafeNum(result.emprLwf, 0),
    bank_account_number: rawInput.bankAccountNumber ? String(rawInput.bankAccountNumber).trim() : null,
    ifsc_code: rawInput.ifscCode ? String(rawInput.ifscCode).trim().toUpperCase() : null,
  }));

  const chunkSize = 100;
  for (let i = 0; i < lineItems.length; i += chunkSize) {
    const batch = lineItems.slice(i, i + chunkSize);
    const { error: itemsErr } = await supabase.from('payroll_items').insert(batch);
    if (itemsErr) {
      throw formatSupabaseError(itemsErr, `Failed to insert payroll_items batch starting at row ${i + 1}.`);
    }
  }

  return runId;
}