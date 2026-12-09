import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { ParsedPayrollRow } from '../lib/payroll/excelPayrollParser';
import {
  downloadClientGstInvoicePdf,
  downloadOfferLetterPdf,
  EmployeeMasterRecord,
  validateAadhaarChecksum,
  verifyBankIfscLive,
} from '../lib/payroll/kycAndDocumentGenerators';

interface Phase1Props {
  companyId: string;
  companyName: string;
  establishmentAddress: string;
  siteName: string;
  activePayrollRows: ParsedPayrollRow[];
  billingMonthLabel: string;
}

export const Phase1HrComplianceSuite: React.FC<Phase1Props> = ({
  companyId,
  companyName,
  establishmentAddress,
  siteName,
  activePayrollRows,
  billingMonthLabel,
}) => {
  const [subTab, setSubTab] = useState<'ONBOARDING' | 'KYC_AUDIT' | 'OFFER_LETTER' | 'GST_INVOICE'>('ONBOARDING');
  const [employees, setEmployees] = useState<EmployeeMasterRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Onboarding Form State
  const [form, setForm] = useState<EmployeeMasterRecord>({
    company_id: companyId,
    emp_code: '',
    full_name: '',
    father_or_spouse_name: '',
    gender: 'M',
    doj: new Date().toISOString().slice(0, 10),
    nature_of_work: 'UNSKILLED',
    branch_location: 'PANT_NAGAR',
    aadhaar_number: '',
    aadhaar_verified: false,
    pan_number: '',
    uan: '',
    uan_verified: false,
    esic_ip_number: '',
    esic_verified: false,
    bank_account_number: '',
    ifsc_code: '',
    bank_name: '',
    bank_branch: '',
    bank_verified: false,
    rate_basic_per_day: 599.42,
    rate_hra_per_day: 29.43,
    rate_conv_per_day: 11.78,
    status: 'ACTIVE',
  });

  // Client GST Invoice Form State
  const [invNo, setInvNo] = useState(`RKS/${new Date().getFullYear()}/001`);
  const [invDate, setInvDate] = useState(new Date().toLocaleDateString('en-IN'));
  const [clientGstin, setClientGstin] = useState('');
  const [ratePerEmp, setRatePerEmp] = useState(150);
  const [fixedFee, setFixedFee] = useState(0);
  const [gstRate] = useState(18);
  const [isIgst, setIsIgst] = useState(false);
  const [consultantGstin, setConsultantGstin] = useState('');

  const loadMasterEmployees = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('employees_master')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    if (!error && data) {
      setEmployees(data as EmployeeMasterRecord[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadMasterEmployees();
  }, [companyId]);

  const handleVerifyAadhaar = () => {
    const check = validateAadhaarChecksum(form.aadhaar_number || '');
    if (check.valid) {
      setForm({ ...form, aadhaar_verified: true });
      setErr('');
      setMsg(
        'Format Valid: 12-digit checksum matches UIDAI structure. Attach e-Aadhaar PDF / Offline XML for full identity proof.'
      );
    } else {
      setForm({ ...form, aadhaar_verified: false });
      setErr(check.message);
    }
  };

  const handleVerifyIfsc = async () => {
    setErr('');
    const res = await verifyBankIfscLive(form.ifsc_code || '');
    if (res.valid) {
      setForm({
        ...form,
        ifsc_code: (form.ifsc_code || '').toUpperCase(),
        bank_name: res.bankName,
        bank_branch: `${res.branchName}, ${res.city}`,
        bank_verified: true,
      });
      setMsg(`Bank Verified: ${res.bankName} (${res.branchName})`);
    } else {
      setForm({ ...form, bank_verified: false });
      setErr(res.error || 'IFSC verification failed.');
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    if (!form.emp_code.trim() || !form.full_name.trim()) {
      setErr('Employee Code and Full Name are required.');
      return;
    }

    const uanClean = (form.uan || '').replace(/\D/g, '');
    const esicClean = (form.esic_ip_number || '').replace(/\D/g, '');

    const payload: EmployeeMasterRecord = {
      ...form,
      company_id: companyId,
      branch_location: 'PANT_NAGAR',
      emp_code: form.emp_code.trim().toUpperCase(),
      full_name: form.full_name.trim().toUpperCase(),
      uan: uanClean,
      uan_verified: uanClean.length === 12,
      esic_ip_number: esicClean,
      esic_verified: esicClean.length >= 10,
    };

    const { error } = await supabase
      .from('employees_master')
      .upsert(payload, { onConflict: 'company_id,emp_code' });

    if (error) {
      setErr(error.message);
    } else {
      setMsg(`Saved ${payload.full_name} (${payload.emp_code}) to Employee Master.`);
      loadMasterEmployees();
    }
  };

  const handleSyncFromUploadedExcel = async () => {
    if (activePayrollRows.length === 0) {
      setErr('Upload a payroll Excel file in the Payroll Runner tab first.');
      return;
    }
    setLoading(true);
    setErr('');
    const batch: EmployeeMasterRecord[] = activePayrollRows.map(({ rawInput, result }, idx) => {
      const uanClean = (result.uan || '').replace(/\D/g, '');
      const esicClean = (result.esicIpNumber || '').replace(/\D/g, '');
      return {
        company_id: companyId,
        emp_code: rawInput.employeeId || `EMP-${idx + 1}`,
        full_name: result.memberName.toUpperCase(),
        gender: rawInput.gender,
        nature_of_work: result.natureOfWork || 'UNSKILLED',
        branch_location: 'PANT_NAGAR',
        aadhaar_verified: false,
        uan: uanClean,
        uan_verified: uanClean.length === 12,
        esic_ip_number: esicClean,
        esic_verified: esicClean.length >= 10,
        bank_account_number: rawInput.bankAccountNumber || '',
        ifsc_code: (rawInput.ifscCode || '').toUpperCase(),
        bank_name: rawInput.bankName || '',
        bank_verified: Boolean(rawInput.bankAccountNumber && rawInput.ifscCode),
        rate_basic_per_day: rawInput.rateBasicPerDay || 599.42,
        rate_hra_per_day: rawInput.rateHraPerDay || 29.43,
        rate_conv_per_day: rawInput.rateConveyancePerDay || 11.78,
        status: 'ACTIVE',
      };
    });

    const { error } = await supabase
      .from('employees_master')
      .upsert(batch, { onConflict: 'company_id,emp_code' });

    setLoading(false);
    if (error) setErr(error.message);
    else {
      setMsg(`Synced ${batch.length} employees from uploaded Excel into Master & KYC Registry.`);
      loadMasterEmployees();
    }
  };

  return (
    <div className="p-6 space-y-6">
      {/* Module Header & Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-cyan-400">
            Phase 1 HRMS &amp; Statutory Compliance Suite
          </span>
          <h1 className="text-xl font-bold text-white">{companyName} — Onboarding, KYC &amp; Billing</h1>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          {[
            { id: 'ONBOARDING', label: '1. Aadhaar Onboarding' },
            { id: 'KYC_AUDIT', label: '2. Bank / UAN / ESIC Audit' },
            { id: 'OFFER_LETTER', label: '3. Offer Letter PDF' },
            { id: 'GST_INVOICE', label: '4. Client GST Invoice' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`px-3.5 py-2 rounded-lg font-semibold ${
                subTab === t.id ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {err && <div className="p-3 rounded-lg bg-rose-950 border border-rose-700 text-rose-200 text-xs">{err}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-950 border border-emerald-700 text-emerald-200 text-xs">{msg}</div>}

      {/* SUB-TAB 1: AADHAAR-BASED ONBOARDING */}
      {subTab === 'ONBOARDING' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveEmployee} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <span className="font-bold text-cyan-400 uppercase">New Employee Aadhaar &amp; Statutory Onboarding</span>
              <button
                type="button"
                onClick={handleSyncFromUploadedExcel}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold text-white"
              >
                Import All ({activePayrollRows.length}) from Active Excel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                placeholder="Emp Code * (e.g. 16069)"
                value={form.emp_code}
                onChange={(e) => setForm({ ...form, emp_code: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
              <input
                placeholder="Full Name (As per Aadhaar) *"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
              <input
                placeholder="Father / Spouse Name"
                value={form.father_or_spouse_name || ''}
                onChange={(e) => setForm({ ...form, father_or_spouse_name: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="flex gap-1.5">
                <input
                  placeholder="12-Digit Aadhaar Number"
                  maxLength={12}
                  value={form.aadhaar_number || ''}
                  onChange={(e) =>
                    setForm({ ...form, aadhaar_number: e.target.value.replace(/\D/g, ''), aadhaar_verified: false })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-white"
                />
                <button
                  type="button"
                  onClick={handleVerifyAadhaar}
                  className="px-2.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 font-bold text-white whitespace-nowrap"
                >
                  {form.aadhaar_verified ? 'Format OK ✓' : 'Check Format'}
                </button>
              </div>
              <input
                placeholder="12-Digit EPFO UAN"
                maxLength={12}
                value={form.uan || ''}
                onChange={(e) => setForm({ ...form, uan: e.target.value.replace(/\D/g, '') })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-white"
              />
              <input
                placeholder="10-Digit ESIC IP No"
                maxLength={10}
                value={form.esic_ip_number || ''}
                onChange={(e) => setForm({ ...form, esic_ip_number: e.target.value.replace(/\D/g, '') })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-white"
              />
              <input
                placeholder="Nature of Work (UNSKILLED / SKILLED)"
                value={form.nature_of_work}
                onChange={(e) => setForm({ ...form, nature_of_work: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                placeholder="Bank Account Number"
                value={form.bank_account_number || ''}
                onChange={(e) => setForm({ ...form, bank_account_number: e.target.value.replace(/\D/g, '') })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-white"
              />
              <div className="flex gap-1.5">
                <input
                  placeholder="IFSC Code (e.g. HDFC0001234)"
                  maxLength={11}
                  value={form.ifsc_code || ''}
                  onChange={(e) => setForm({ ...form, ifsc_code: e.target.value.toUpperCase(), bank_verified: false })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-white"
                />
                <button
                  type="button"
                  onClick={handleVerifyIfsc}
                  className="px-2.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-bold text-white whitespace-nowrap"
                >
                  {form.bank_verified ? 'IFSC ✓' : 'Check IFSC'}
                </button>
              </div>
              <input
                placeholder="Bank Name & Branch"
                value={`${form.bank_name || ''}${form.bank_branch ? ` — ${form.bank_branch}` : ''}`}
                readOnly
                className="bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2 text-slate-300"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold">
                + Save Employee Master
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SUB-TAB 2: BANK / UAN / ESIC KYC AUDIT */}
      {subTab === 'KYC_AUDIT' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
          <div className="p-4 border-b border-slate-800 flex justify-between items-center text-xs">
            <span className="font-bold text-cyan-400 uppercase">
              KYC Compliance Readiness ({employees.length} Master Records)
            </span>
            <button onClick={loadMasterEmployees} className="px-3 py-1 bg-slate-800 rounded hover:bg-slate-700">
              {loading ? 'Refreshing...' : 'Refresh Audit'}
            </button>
          </div>
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-slate-800 text-slate-300 uppercase">
              <tr>
                <th className="p-3">Emp Code</th>
                <th className="p-3">Employee Name</th>
                <th className="p-3">Aadhaar Format</th>
                <th className="p-3">EPFO UAN</th>
                <th className="p-3">ESIC IP</th>
                <th className="p-3">Bank A/c &amp; IFSC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {employees.map((emp) => (
                <tr key={emp.emp_code} className="hover:bg-slate-800/40">
                  <td className="p-3 font-mono text-slate-400">{emp.emp_code}</td>
                  <td className="p-3 font-semibold text-white">{emp.full_name}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        emp.aadhaar_verified ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'
                      }`}
                    >
                      {emp.aadhaar_verified ? 'FORMAT OK' : 'PENDING'}
                    </span>
                  </td>
                  <td className="p-3 font-mono">
                    <span className={emp.uan_verified ? 'text-emerald-300' : 'text-rose-400'}>
                      {emp.uan || 'MISSING UAN'}
                    </span>
                  </td>
                  <td className="p-3 font-mono">
                    <span className={emp.esic_verified ? 'text-emerald-300' : 'text-amber-300'}>
                      {emp.esic_ip_number || 'NO ESIC IP'}
                    </span>
                  </td>
                  <td className="p-3 font-mono">
                    {emp.bank_account_number ? (
                      `${emp.bank_account_number} (${emp.ifsc_code || 'No IFSC'})`
                    ) : (
                      <span className="text-rose-400">MISSING BANK</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SUB-TAB 3: OFFER LETTER & APPOINTMENT PDF */}
      {subTab === 'OFFER_LETTER' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex justify-between items-center">
            <span className="font-bold text-cyan-400 uppercase">
              1-Click Appointment &amp; Offer Letter Generator ({employees.length} Employees)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {employees.map((emp) => (
              <div
                key={emp.emp_code}
                className="bg-slate-950 border border-slate-800 rounded-lg p-3.5 flex items-center justify-between"
              >
                <div>
                  <div className="font-bold text-white">{emp.full_name}</div>
                  <div className="text-[11px] text-slate-400">
                    {emp.emp_code} • {emp.nature_of_work}
                  </div>
                </div>
                <button
                  onClick={() => downloadOfferLetterPdf(emp, companyName, establishmentAddress, siteName)}
                  className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 font-semibold text-white"
                >
                  Offer PDF
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: CLIENT GST INVOICE GENERATOR */}
      {subTab === 'GST_INVOICE' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <span className="font-bold text-cyan-400 uppercase block">
            R K &amp; SONS — Client Compliance &amp; Payroll Service GST Invoice
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Invoice Number</label>
              <input
                value={invNo}
                onChange={(e) => setInvNo(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Invoice Date</label>
              <input
                value={invDate}
                onChange={(e) => setInvDate(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Client GSTIN (Optional)</label>
              <input
                placeholder="27AAAAA0000A1Z5"
                value={clientGstin}
                onChange={(e) => setClientGstin(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Service Charge per Employee (Rs.)</label>
              <input
                type="number"
                value={ratePerEmp}
                onChange={(e) => setRatePerEmp(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Fixed Monthly Retainership Fee (Rs.)</label>
              <input
                type="number"
                value={fixedFee}
                onChange={(e) => setFixedFee(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">R K &amp; SONS GSTIN (Optional)</label>
              <input
                placeholder="Your GSTIN"
                value={consultantGstin}
                onChange={(e) => setConsultantGstin(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2 text-white font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-slate-300">
                <input type="checkbox" checked={isIgst} onChange={(e) => setIsIgst(e.target.checked)} />
                Interstate IGST (18%) instead of CGST + SGST (9% + 9%)
              </label>
              <span className="text-cyan-300 font-bold">
                Headcount: {activePayrollRows.length || employees.length} Employees
              </span>
            </div>

            <button
              onClick={() =>
                downloadClientGstInvoicePdf({
                  invoiceNumber: invNo,
                  invoiceDate: invDate,
                  billingMonthLabel,
                  clientName: companyName,
                  clientAddress: establishmentAddress,
                  clientGstin,
                  employeeCount: activePayrollRows.length || employees.length || 1,
                  ratePerEmployee: ratePerEmp,
                  fixedConsultancyFee: fixedFee,
                  gstRatePercent: gstRate,
                  isInterstateIgst: isIgst,
                  consultantGstin,
                })
              }
              className="px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
            >
              Download GST Tax Invoice (PDF)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};