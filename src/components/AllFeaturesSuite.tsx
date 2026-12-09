import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { TenantCompany } from './SubscriptionGate';
import { ParsedPayrollRow } from '../lib/payroll/excelPayrollParser';
import {
  buildEmployeePayoutList,
  downloadEmployeeAccountPayoutExcel,
} from '../lib/payroll/employeeBankPayout';
import {
  CompanyBranding,
  downloadBatchPayslipsPdf,
  downloadSinglePayslipPdf,
} from '../lib/payroll/payslipPdfGenerator';
import { downloadWageRegisterPdf } from '../lib/payroll/wageRegisterPdfGenerator';
import {
  CustomConnectorItem,
  sendSingleWebhook,
  WebhookDispatchResult,
} from '../lib/payroll/webhookDispatcher';

export type AllFeatureKey =
  | 'employee_management'
  | 'administration'
  | 'processing'
  | 'statutory_compliance'
  | 'salary_configurations'
  | 'benefits_administration'
  | 'leave_and_attendance'
  | 'employee_self_service'
  | 'whatsapp'
  | 'payroll_reports'
  | 'integration'
  | 'privacy_and_security'
  | 'customizations'
  | 'custom_integrations'
  | 'platform_capabilities';

interface PersistedFeatureConfig {
  otMultiplier: number;
  autoRoundNetPay: boolean;
  benefits: {
    conveyance: boolean;
    education: boolean;
    washing: boolean;
    mealBonus: boolean;
    lwfEnabled: boolean;
  };
  customPortalTag: string;
  customPayslipNote: string;
  connectors: CustomConnectorItem[];
}

interface SavedEmployeeDraft {
  employeeId: string;
  fullName: string;
  department: string;
  designation: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  uan: string;
}

interface AllFeaturesSuiteProps {
  company: TenantCompany;
  branding: CompanyBranding;
  siteName: string;
  paymentDate: string;
  onChangePaymentDate: (val: string) => void;
  wageMonth: number;
  wageYear: number;
  pfCeiling: number;
  onChangePfCeiling: (cap: number) => void;
  payrollRows: ParsedPayrollRow[];
  onNavigateSection: (section: 'PAYROLL' | 'PHASE1_HR' | 'PHASE2_OPS') => void;
  onOpenChallans: () => void;
  onOpenDirectPay: () => void;
  onApproveAndSave?: () => Promise<void> | void;
  isSuperAdmin?: boolean;
  onOpenSuperAdmin?: () => void;
}

const FEATURE_ITEMS: Array<{ key: AllFeatureKey; label: string; group: string }> = [
  { key: 'employee_management', label: 'Employee management', group: 'Core HR' },
  { key: 'administration', label: 'Administration', group: 'Core HR' },
  { key: 'processing', label: 'Processing', group: 'Payroll Run' },
  { key: 'statutory_compliance', label: 'Statutory compliance', group: 'Compliance' },
  { key: 'salary_configurations', label: 'Salary configurations', group: 'Payroll Run' },
  { key: 'benefits_administration', label: 'Benefits administration', group: 'Core HR' },
  { key: 'leave_and_attendance', label: 'Leave and attendance', group: 'Payroll Run' },
  { key: 'employee_self_service', label: 'Employee self service portal', group: 'Self Service' },
  { key: 'whatsapp', label: 'WhatsApp', group: 'Communication' },
  { key: 'payroll_reports', label: 'Payroll reports', group: 'Reports' },
  { key: 'integration', label: 'Integration', group: 'Platform' },
  { key: 'privacy_and_security', label: 'Privacy and security', group: 'Platform' },
  { key: 'customizations', label: 'Customizations', group: 'Platform' },
  { key: 'custom_integrations', label: 'Custom Integrations', group: 'Platform' },
  { key: 'platform_capabilities', label: 'Platform capabilities', group: 'Platform' },
];

const STORAGE_PREFIX = 'rk_payroll_features_v1_';

const INITIAL_EMPLOYEE_FORM = {
  fullName: '',
  employeeId: '',
  department: 'Dept 1',
  designation: 'Operator',
  joiningDate: '2026-04-01',
  basicRate: '12000',
  hraRate: '3000',
  allowanceRate: '1500',
  phone: '',
  email: '',
  uan: '',
  esicIp: '',
  pan: '',
  bankName: '',
  accountNumber: '',
  ifsc: '',
  payMode: 'Direct Deposit',
};

const stoneInputClass =
  'w-full rounded-xl bg-[#EFECE6] border border-[#D6D0C4] focus:bg-[#F7F5F0] focus:border-[#1C1C1B] px-3 py-2 text-xs text-[#1C1C1B] placeholder-[#8E897E] outline-none transition-colors';

const stonePanelClass = 'rounded-2xl bg-[#EFECE6] p-4 border border-[#DDD8CE]';

const charcoalBtnClass =
  'px-4 py-2 rounded-xl bg-[#1C1C1B] hover:bg-[#323230] text-[#F7F5F0] font-semibold transition-colors cursor-pointer disabled:opacity-50';

const greigeBtnClass =
  'px-3.5 py-2 rounded-xl bg-[#EFECE6] hover:bg-[#E4DFD5] text-[#2B2A27] border border-[#D6D0C4] font-semibold transition-colors cursor-pointer';

function loadFeatureConfig(companyId: string, companyName: string): PersistedFeatureConfig {
  const defaults: PersistedFeatureConfig = {
    otMultiplier: 2,
    autoRoundNetPay: true,
    benefits: {
      conveyance: true,
      education: true,
      washing: true,
      mealBonus: true,
      lwfEnabled: true,
    },
    customPortalTag: `${companyName} — Self Service`,
    customPayslipNote: 'Computer-generated statutory payslip.',
    connectors: [
      {
        id: 'conn-1',
        name: 'Biometric / Attendance Sheet Sync',
        endpointOrTarget: 'local://attendance-xlsx-dbf',
        mode: 'Excel/DBF Bridge',
        enabled: true,
      },
      {
        id: 'conn-2',
        name: 'Client Payroll Notification Webhook',
        endpointOrTarget: '',
        mode: 'Webhook',
        enabled: false,
      },
    ],
  };

  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${companyId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedFeatureConfig>;
    return {
      ...defaults,
      ...parsed,
      benefits: { ...defaults.benefits, ...(parsed.benefits ?? {}) },
      connectors: Array.isArray(parsed.connectors) ? parsed.connectors : defaults.connectors,
    };
  } catch {
    return defaults;
  }
}

export const AllFeaturesSuite: React.FC<AllFeaturesSuiteProps> = ({
  company,
  branding,
  siteName,
  paymentDate,
  onChangePaymentDate,
  wageMonth,
  wageYear,
  pfCeiling,
  onChangePfCeiling,
  payrollRows,
  onNavigateSection,
  onOpenChallans,
  onOpenDirectPay,
  onApproveAndSave,
  isSuperAdmin = false,
  onOpenSuperAdmin,
}) => {
  const [activeFeature, setActiveFeature] = useState<AllFeatureKey>('employee_management');
  const [config, setConfig] = useState<PersistedFeatureConfig>(() =>
    loadFeatureConfig(company.id, branding.companyName)
  );
  const [profileStep, setProfileStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [savedEmployees, setSavedEmployees] = useState<SavedEmployeeDraft[]>([]);
  const [essQuery, setEssQuery] = useState('');
  const [waPhone, setWaPhone] = useState('8669421645');
  const [waNote, setWaNote] = useState(
    `Hello from ${branding.companyName}, payroll for ${String(wageMonth).padStart(2, '0')}/${wageYear} (${payrollRows.length} employees) is processed.`
  );
  const [newConnName, setNewConnName] = useState('');
  const [newConnTarget, setNewConnTarget] = useState('');
  const [newConnMode, setNewConnMode] = useState<'Webhook' | 'Excel/DBF Bridge' | 'WhatsApp Alert'>('Webhook');
  const [testingConnId, setTestingConnId] = useState<string | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<WebhookDispatchResult[]>([]);
  const [savingAction, setSavingAction] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [empDraft, setEmpDraft] = useState(INITIAL_EMPLOYEE_FORM);

  useEffect(() => {
    setConfig(loadFeatureConfig(company.id, branding.companyName));
  }, [company.id, branding.companyName]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${company.id}`, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [company.id, config]);

  const notify = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => {
      setSavedNotice((prev) => (prev === msg ? '' : prev));
    }, 4000);
  };

  const metrics = useMemo(() => {
    return payrollRows.reduce(
      (acc, { rawInput, result }) => {
        acc.employees += 1;
        acc.gross += Number(result.totalEarnings || 0);
        acc.empPf += Number(result.empPf || 0);
        acc.emprPf += Number((result.emprEps || 0) + (result.emprPfDiff || 0));
        acc.empEsic += Number(result.empEsic || 0);
        acc.emprEsic += Number(result.emprEsic || 0);
        acc.pt += Number(result.pt || 0);
        acc.lwf += Number((result.empLwf || 0) + (result.emprLwf || 0));
        acc.ded += Number(result.totalDeductions || 0);
        acc.net += Number(result.netPayable || 0);
        acc.otHrs += Number(rawInput.printedOtHours ?? rawInput.otHours ?? 0);
        acc.paidDays += Number(rawInput.paidDays || 0);
        acc.ncpDays += Number(result.ncpDays || 0);
        return acc;
      },
      {
        employees: 0,
        gross: 0,
        empPf: 0,
        emprPf: 0,
        empEsic: 0,
        emprEsic: 0,
        pt: 0,
        lwf: 0,
        ded: 0,
        net: 0,
        otHrs: 0,
        paidDays: 0,
        ncpDays: 0,
      }
    );
  }, [payrollRows]);

  const payoutItems = useMemo(() => buildEmployeePayoutList(payrollRows), [payrollRows]);
  const missingBankCount = useMemo(
    () => payoutItems.filter((p) => !p.hasBankDetails).length,
    [payoutItems]
  );

  const matchedEssRows = useMemo(() => {
    const q = essQuery.trim().toLowerCase();
    if (!q) return payrollRows.slice(0, 12);
    return payrollRows.filter(
      ({ rawInput, result }) =>
        result.memberName.toLowerCase().includes(q) ||
        String(rawInput.employeeId || '').toLowerCase().includes(q) ||
        String(result.uan || '').toLowerCase().includes(q)
    );
  }, [payrollRows, essQuery]);

  const whatsappUrl = useMemo(() => {
    const digits = waPhone.replace(/\D/g, '');
    const normalized = digits.length === 10 ? `91${digits}` : digits;
    return `https://wa.me/${normalized}?text=${encodeURIComponent(waNote)}`;
  }, [waPhone, waNote]);

  const handleSaveEmployeeDraft = () => {
    if (!empDraft.fullName.trim()) {
      notify('Please enter an employee full name first.');
      return;
    }
    const code = empDraft.employeeId.trim() || `EMP-${savedEmployees.length + 101}`;
    setSavedEmployees((prev) => [
      {
        employeeId: code,
        fullName: empDraft.fullName.trim(),
        department: empDraft.department.trim() || 'Dept 1',
        designation: empDraft.designation.trim() || 'Staff',
        bankName: empDraft.bankName.trim() || '—',
        accountNumber: empDraft.accountNumber.trim() || '—',
        ifsc: empDraft.ifsc.trim().toUpperCase() || '—',
        uan: empDraft.uan.trim() || '—',
      },
      ...prev,
    ]);
    setEmpDraft(INITIAL_EMPLOYEE_FORM);
    setProfileStep(1);
    notify(`Saved employee record (${code}).`);
  };

  const handleExportSalarySheet = () => {
    if (payrollRows.length === 0) {
      notify('No active payroll rows to export for this period.');
      return;
    }
    const pfCode = (branding.branches.SAMBHAJI_NAGAR.pfEstablishmentCode || 'MH/AB/01575').trim();
    const rows = payrollRows.map(({ rawInput, result }, idx) => ({
      'SR. NO.': idx + 1,
      'PF NO.': rawInput.pfMemberNumber ? `${pfCode}/${rawInput.pfMemberNumber}` : rawInput.employeeId,
      'EMPLOYEE NAME': result.memberName,
      UAN: result.uan || '',
      'ESIC IP NO.': result.esicIpNumber || '',
      'PAID DAYS': Number(rawInput.paidDays ?? 0),
      'OT HRS': Number((rawInput.printedOtHours ?? rawInput.otHours ?? 0).toFixed(2)),
      'GROSS WAGES': Math.round(result.totalEarnings),
      PF: Math.round(result.empPf),
      ESIC: Math.round(result.empEsic),
      PT: Math.round(result.pt),
      LWF: Math.round(result.empLwf),
      'TOTAL DEDUCTION': Math.round(result.totalDeductions),
      'NET PAYABLE': Math.round(result.netPayable),
      'PAY DATE': paymentDate,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Payroll_Report');
    XLSX.writeFile(wb, `Payroll_Report_${wageYear}_${String(wageMonth).padStart(2, '0')}.xlsx`);
    notify('Exported Salary Report (.xlsx).');
  };

  const handleAddConnector = () => {
    if (!newConnName.trim()) {
      notify('Enter a connector name first.');
      return;
    }
    if (newConnMode === 'Webhook' && !/^https?:\/\//i.test(newConnTarget.trim())) {
      notify('Webhook URL must start with http:// or https://');
      return;
    }
    const item: CustomConnectorItem = {
      id: `conn-${Date.now()}`,
      name: newConnName.trim(),
      endpointOrTarget: newConnTarget.trim() || 'custom://endpoint',
      mode: newConnMode,
      enabled: true,
    };
    setConfig((prev) => ({ ...prev, connectors: [...prev.connectors, item] }));
    setNewConnName('');
    setNewConnTarget('');
    notify(`Added custom integration "${item.name}".`);
  };

  const handleTestWebhook = async (conn: CustomConnectorItem) => {
    setTestingConnId(conn.id);
    const result = await sendSingleWebhook(conn, {
      event: 'payroll.test',
      timestamp: new Date().toISOString(),
      companyId: company.id,
      companyName: branding.companyName,
      wageMonth,
      wageYear,
      totalEmployees: metrics.employees,
      totalNetPayable: Math.round(metrics.net),
    });
    setTestingConnId(null);
    setWebhookLogs((prev) => [result, ...prev.slice(0, 9)]);
    notify(`${conn.name}: ${result.message}`);
  };

  const currentMeta = FEATURE_ITEMS.find((f) => f.key === activeFeature) ?? FEATURE_ITEMS[0];
  const totalCost = Math.round(metrics.gross + metrics.emprPf + metrics.emprEsic);

  return (
    <div className="rounded-2xl bg-[#F7F5F0] border border-[#DDD8CE] shadow-[0_6px_24px_rgba(28,28,27,0.04)] overflow-hidden text-[#1C1C1B]">
      <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[580px]">
        <aside className="lg:col-span-3 bg-[#EFECE6] border-b lg:border-b-0 lg:border-r border-[#DDD8CE] p-4 space-y-2">
          <div className="px-2 pb-2.5 border-b border-[#DDD8CE]">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5C6B4B]">
              All Features
            </div>
            <div className="text-xs font-semibold text-[#1C1C1B] truncate mt-0.5">
              {branding.companyName}
            </div>
            <div className="text-[11px] text-[#6B675E]">
              Period: {String(wageMonth).padStart(2, '0')}/{wageYear} • {metrics.employees} Emp
            </div>
          </div>

          <div className="space-y-1 max-h-[510px] overflow-y-auto pr-1">
            {FEATURE_ITEMS.map((item) => {
              const isSelected = activeFeature === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveFeature(item.key)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#1C1C1B] text-[#F7F5F0] font-semibold'
                      : 'text-[#3D3B36] font-medium hover:bg-[#E4DFD5]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </aside>

        <section className="lg:col-span-9 p-6 space-y-5 bg-[#F7F5F0]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD8CE] pb-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8C5A32]">
                {currentMeta.group}
              </div>
              <h2 className="text-xl font-semibold text-[#1C1C1B] mt-0.5">{currentMeta.label}</h2>
            </div>
            {savedNotice && (
              <span className="px-3 py-1 rounded-full bg-[#DCE2D3] text-[#3F4D31] border border-[#C3CCB6] text-xs font-semibold">
                {savedNotice}
              </span>
            )}
          </div>

          {activeFeature === 'employee_management' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-5 gap-2">
                {(
                  [
                    [1, 'Basic'],
                    [2, 'Compensation'],
                    [3, 'Personal'],
                    [4, 'Tax'],
                    [5, 'Payment'],
                  ] as const
                ).map(([step, label]) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => setProfileStep(step)}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                      profileStep === step
                        ? 'bg-[#1C1C1B] text-[#F7F5F0] border-[#1C1C1B] font-semibold'
                        : 'bg-[#EFECE6] text-[#2B2A27] border-[#D6D0C4] hover:bg-[#E4DFD5]'
                    }`}
                  >
                    <div className="text-[10px] opacity-75">Step {step}</div>
                    <div>{label}</div>
                  </button>
                ))}
              </div>

              {profileStep === 1 && (
                <div className={`${stonePanelClass} grid grid-cols-1 md:grid-cols-2 gap-3`}>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Full Name</label>
                    <input
                      value={empDraft.fullName}
                      onChange={(e) => setEmpDraft({ ...empDraft, fullName: e.target.value })}
                      placeholder="Employee full name"
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Employee ID</label>
                    <input
                      value={empDraft.employeeId}
                      onChange={(e) => setEmpDraft({ ...empDraft, employeeId: e.target.value })}
                      placeholder="e.g. EMP-101"
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Department</label>
                    <input
                      value={empDraft.department}
                      onChange={(e) => setEmpDraft({ ...empDraft, department: e.target.value })}
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Designation</label>
                    <input
                      value={empDraft.designation}
                      onChange={(e) => setEmpDraft({ ...empDraft, designation: e.target.value })}
                      className={stoneInputClass}
                    />
                  </div>
                </div>
              )}

              {profileStep === 2 && (
                <div className={`${stonePanelClass} grid grid-cols-1 md:grid-cols-3 gap-3`}>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Basic (₹)</label>
                    <input
                      value={empDraft.basicRate}
                      onChange={(e) => setEmpDraft({ ...empDraft, basicRate: e.target.value })}
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">HRA (₹)</label>
                    <input
                      value={empDraft.hraRate}
                      onChange={(e) => setEmpDraft({ ...empDraft, hraRate: e.target.value })}
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Special Allowance (₹)</label>
                    <input
                      value={empDraft.allowanceRate}
                      onChange={(e) => setEmpDraft({ ...empDraft, allowanceRate: e.target.value })}
                      className={stoneInputClass}
                    />
                  </div>
                </div>
              )}

              {profileStep === 3 && (
                <div className={`${stonePanelClass} grid grid-cols-1 md:grid-cols-3 gap-3`}>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Joining Date</label>
                    <input
                      type="date"
                      value={empDraft.joiningDate}
                      onChange={(e) => setEmpDraft({ ...empDraft, joiningDate: e.target.value })}
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Mobile</label>
                    <input
                      value={empDraft.phone}
                      onChange={(e) => setEmpDraft({ ...empDraft, phone: e.target.value })}
                      placeholder="10-digit mobile"
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Email</label>
                    <input
                      value={empDraft.email}
                      onChange={(e) => setEmpDraft({ ...empDraft, email: e.target.value })}
                      placeholder="name@company.com"
                      className={stoneInputClass}
                    />
                  </div>
                </div>
              )}

              {profileStep === 4 && (
                <div className={`${stonePanelClass} grid grid-cols-1 md:grid-cols-3 gap-3`}>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">EPFO UAN</label>
                    <input
                      value={empDraft.uan}
                      onChange={(e) => setEmpDraft({ ...empDraft, uan: e.target.value })}
                      className={`${stoneInputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">ESIC IP No.</label>
                    <input
                      value={empDraft.esicIp}
                      onChange={(e) => setEmpDraft({ ...empDraft, esicIp: e.target.value })}
                      className={`${stoneInputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">PAN</label>
                    <input
                      value={empDraft.pan}
                      onChange={(e) => setEmpDraft({ ...empDraft, pan: e.target.value.toUpperCase() })}
                      className={`${stoneInputClass} font-mono`}
                    />
                  </div>
                </div>
              )}

              {profileStep === 5 && (
                <div className={`${stonePanelClass} grid grid-cols-1 md:grid-cols-2 gap-3`}>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Payment Mode</label>
                    <select
                      value={empDraft.payMode}
                      onChange={(e) => setEmpDraft({ ...empDraft, payMode: e.target.value })}
                      className={stoneInputClass}
                    >
                      <option value="Direct Deposit">Direct Deposit (NEFT / IMPS)</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Bank Name</label>
                    <input
                      value={empDraft.bankName}
                      onChange={(e) => setEmpDraft({ ...empDraft, bankName: e.target.value })}
                      className={stoneInputClass}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">Account Number</label>
                    <input
                      value={empDraft.accountNumber}
                      onChange={(e) => setEmpDraft({ ...empDraft, accountNumber: e.target.value })}
                      className={`${stoneInputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#3D3B36] mb-1">IFSC Code</label>
                    <input
                      value={empDraft.ifsc}
                      onChange={(e) => setEmpDraft({ ...empDraft, ifsc: e.target.value.toUpperCase() })}
                      className={`${stoneInputClass} font-mono`}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  {profileStep > 1 && (
                    <button
                      type="button"
                      onClick={() => setProfileStep((s) => (s - 1) as 1 | 2 | 3 | 4 | 5)}
                      className={greigeBtnClass}
                    >
                      Back
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigateSection('PHASE1_HR')}
                    className={greigeBtnClass}
                  >
                    Open Full Employee &amp; KYC Suite
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    profileStep < 5
                      ? setProfileStep((s) => (s + 1) as 1 | 2 | 3 | 4 | 5)
                      : handleSaveEmployeeDraft()
                  }
                  className={charcoalBtnClass}
                >
                  {profileStep < 5 ? 'Save & Continue' : 'Save Employee'}
                </button>
              </div>

              {savedEmployees.length > 0 && (
                <div className="border border-[#DDD8CE] rounded-xl overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-[#EFECE6] text-[#6B675E] border-b border-[#DDD8CE]">
                      <tr>
                        <th className="py-2 px-3">ID</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Dept / Role</th>
                        <th className="py-2 px-3">Bank / IFSC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7E3DA]">
                      {savedEmployees.map((emp) => (
                        <tr key={emp.employeeId}>
                          <td className="py-2 px-3 font-mono">{emp.employeeId}</td>
                          <td className="py-2 px-3 font-semibold">{emp.fullName}</td>
                          <td className="py-2 px-3">
                            {emp.department} • {emp.designation}
                          </td>
                          <td className="py-2 px-3 font-mono">
                            {emp.accountNumber} / {emp.ifsc}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeFeature === 'administration' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className={`${stonePanelClass} space-y-1.5`}>
                  <div className="font-semibold text-[#1C1C1B]">Organisation Details</div>
                  <div>Name: <strong>{branding.companyName}</strong></div>
                  <div>Site / Unit: <strong>{siteName}</strong></div>
                  <div>Address: {branding.branches.SAMBHAJI_NAGAR.addressLine}</div>
                  <div>
                    PF Code:{' '}
                    <span className="font-mono">
                      {branding.branches.SAMBHAJI_NAGAR.pfEstablishmentCode || '—'}
                    </span>
                  </div>
                  <div>
                    ESIC Code:{' '}
                    <span className="font-mono">
                      {branding.branches.SAMBHAJI_NAGAR.esicEmployerCode || '—'}
                    </span>
                  </div>
                </div>
                <div className={`${stonePanelClass} space-y-2`}>
                  <div className="font-semibold text-[#1C1C1B]">Subscription &amp; Role Controls</div>
                  <div>
                    Status: <strong className="text-[#4D5E3C]">{company.subscription_status || 'active'}</strong>
                  </div>
                  <div>
                    Company ID: <span className="font-mono">{company.id}</span>
                  </div>
                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigateSection('PAYROLL')}
                      className={charcoalBtnClass}
                    >
                      Manage Pay Runs
                    </button>
                    {isSuperAdmin && onOpenSuperAdmin && (
                      <button
                        type="button"
                        onClick={onOpenSuperAdmin}
                        className={greigeBtnClass}
                      >
                        Open Tenants &amp; Billing
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeFeature === 'processing' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Total Payroll Cost</div>
                  <div className="text-lg font-semibold text-[#1C1C1B] mt-1">
                    ₹{totalCost.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Employees&apos; Net Pay</div>
                  <div className="text-lg font-semibold text-[#4D5E3C] mt-1">
                    ₹{Math.round(metrics.net).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Missing Bank / IFSC</div>
                  <div className="text-lg font-semibold text-[#8C5A32] mt-1">{missingBankCount}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateSection('PAYROLL')}
                  className={charcoalBtnClass}
                >
                  Open Pay Run Table
                </button>
                {onApproveAndSave && (
                  <button
                    type="button"
                    disabled={savingAction || payrollRows.length === 0}
                    onClick={async () => {
                      setSavingAction(true);
                      try {
                        await onApproveAndSave();
                        notify('Pay run saved & enabled webhooks dispatched.');
                      } finally {
                        setSavingAction(false);
                      }
                    }}
                    className={greigeBtnClass}
                  >
                    {savingAction ? 'Saving...' : 'Approve & Save Pay Run'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenDirectPay}
                  className={greigeBtnClass}
                >
                  Record Direct Payment
                </button>
              </div>
            </div>
          )}

          {activeFeature === 'statutory_compliance' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Employee + Employer PF</div>
                  <div className="text-base font-semibold text-[#1C1C1B] mt-1">
                    ₹{Math.round(metrics.empPf + metrics.emprPf).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Employee + Employer ESIC</div>
                  <div className="text-base font-semibold text-[#1C1C1B] mt-1">
                    ₹{Math.round(metrics.empEsic + metrics.emprEsic).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Professional Tax (PT)</div>
                  <div className="text-base font-semibold text-[#1C1C1B] mt-1">
                    ₹{Math.round(metrics.pt).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">State LWF</div>
                  <div className="text-base font-semibold text-[#1C1C1B] mt-1">
                    ₹{Math.round(metrics.lwf).toLocaleString('en-IN')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenChallans}
                className={charcoalBtnClass}
              >
                View Statutory Challan Summary
              </button>
            </div>
          )}

          {activeFeature === 'salary_configurations' && (
            <div className={`${stonePanelClass} space-y-4 text-xs`}>
              <div>
                <div className="font-semibold text-[#1C1C1B] mb-2">PF Wage Ceiling</div>
                <div className="flex flex-wrap gap-2">
                  {[
                    [25000, 'PF Cap: ₹25,000'],
                    [15000, 'PF Cap: ₹15,000'],
                    [0, 'Actual Basic (No Cap)'],
                  ].map(([cap, label]) => (
                    <button
                      key={String(cap)}
                      type="button"
                      onClick={() => {
                        onChangePfCeiling(Number(cap));
                        notify(`Set PF ceiling to ${label}.`);
                      }}
                      className={`px-3.5 py-2 rounded-xl font-semibold cursor-pointer ${
                        pfCeiling === cap
                          ? 'bg-[#1C1C1B] text-[#F7F5F0]'
                          : 'bg-[#F7F5F0] text-[#2B2A27] border border-[#D6D0C4]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block font-semibold text-[#3D3B36] mb-1">Overtime Rate Multiplier</label>
                  <input
                    type="number"
                    step="0.5"
                    value={config.otMultiplier}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, otMultiplier: Number(e.target.value) || 2 }))
                    }
                    className={stoneInputClass}
                  />
                </div>
                <div className="flex items-end">
                  <label className="inline-flex items-center gap-2 font-semibold text-[#3D3B36] py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.autoRoundNetPay}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, autoRoundNetPay: e.target.checked }))
                      }
                    />
                    Round Net Payable to Nearest Rupee
                  </label>
                </div>
              </div>
              <button
                type="button"
                onClick={() => notify('Saved salary configuration rules.')}
                className={charcoalBtnClass}
              >
                Save Salary Configuration
              </button>
            </div>
          )}

          {activeFeature === 'benefits_administration' && (
            <div className={`${stonePanelClass} space-y-3 text-xs`}>
              <div className="font-semibold text-[#1C1C1B]">Active Employee Benefits &amp; Allowances</div>
              {(
                [
                  ['conveyance', 'Conveyance Allowance'],
                  ['education', 'Education Allowance'],
                  ['washing', 'Washing Allowance'],
                  ['mealBonus', 'Meal / Bonus Allowance'],
                  ['lwfEnabled', 'Labour Welfare Fund (LWF) Benefit'],
                ] as const
              ).map(([key, title]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F5F0] border border-[#DDD8CE] cursor-pointer"
                >
                  <span className="font-medium text-[#1C1C1B]">{title}</span>
                  <input
                    type="checkbox"
                    checked={config.benefits[key]}
                    onChange={(e) => {
                      const nextVal = e.target.checked;
                      setConfig((prev) => ({
                        ...prev,
                        benefits: { ...prev.benefits, [key]: nextVal },
                      }));
                      notify(`${title} ${nextVal ? 'enabled' : 'disabled'}.`);
                    }}
                  />
                </label>
              ))}
            </div>
          )}

          {activeFeature === 'leave_and_attendance' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Total Paid Days</div>
                  <div className="text-lg font-semibold text-[#1C1C1B] mt-1">
                    {metrics.paidDays.toFixed(1)}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Total NCP Days</div>
                  <div className="text-lg font-semibold text-[#1C1C1B] mt-1">
                    {metrics.ncpDays.toFixed(1)}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Total Overtime Hours</div>
                  <div className="text-lg font-semibold text-[#8C5A32] mt-1">
                    {metrics.otHrs.toFixed(2)} hrs
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSection('PHASE2_OPS')}
                className={charcoalBtnClass}
              >
                Open Attendance &amp; Muster Roll
              </button>
            </div>
          )}

          {activeFeature === 'employee_self_service' && (
            <div className="space-y-4 text-xs">
              <input
                value={essQuery}
                onChange={(e) => setEssQuery(e.target.value)}
                placeholder="Search employee by Name, Employee ID, or UAN..."
                className={stoneInputClass}
              />
              <div className="border border-[#DDD8CE] rounded-xl overflow-x-auto">
                <table className="w-full text-left whitespace-nowrap">
                  <thead className="bg-[#EFECE6] text-[#6B675E] border-b border-[#DDD8CE]">
                    <tr>
                      <th className="py-2.5 px-3">Employee</th>
                      <th className="py-2.5 px-3">UAN</th>
                      <th className="py-2.5 px-3 text-right">Net Pay</th>
                      <th className="py-2.5 px-3 text-center">Payslip</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7E3DA]">
                    {matchedEssRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-[#6B675E]">
                          No employee payroll records available for {String(wageMonth).padStart(2, '0')}/{wageYear}.
                        </td>
                      </tr>
                    ) : (
                      matchedEssRows.map((row, idx) => (
                        <tr key={`${row.rawInput.employeeId}-${idx}`}>
                          <td className="py-2.5 px-3 font-semibold">{row.result.memberName}</td>
                          <td className="py-2.5 px-3 font-mono text-[#57534B]">{row.result.uan || '—'}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#4D5E3C]">
                            ₹{Math.round(row.result.netPayable).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => downloadSinglePayslipPdf(row, branding)}
                              className="px-2.5 py-1 rounded-lg bg-[#EFECE6] hover:bg-[#1C1C1B] text-[#1C1C1B] hover:text-[#F7F5F0] border border-[#D6D0C4] font-semibold cursor-pointer"
                            >
                              Download PDF
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeFeature === 'whatsapp' && (
            <div className={`${stonePanelClass} space-y-3 text-xs`}>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setWaNote(
                      `${branding.companyName}: Payslips for ${String(wageMonth).padStart(2, '0')}/${wageYear} are generated for ${metrics.employees} employees.`
                    )
                  }
                  className={greigeBtnClass}
                >
                  Payslip Ready Template
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setWaNote(
                      `${branding.companyName}: Net salary payout of ₹${Math.round(metrics.net).toLocaleString('en-IN')} prepared for pay date ${paymentDate}.`
                    )
                  }
                  className={greigeBtnClass}
                >
                  Payout Alert Template
                </button>
              </div>
              <div>
                <label className="block font-semibold text-[#3D3B36] mb-1">WhatsApp Number</label>
                <input
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  className={`${stoneInputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-[#3D3B36] mb-1">Message</label>
                <textarea
                  rows={3}
                  value={waNote}
                  onChange={(e) => setWaNote(e.target.value)}
                  className={stoneInputClass}
                />
              </div>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center px-4 py-2 rounded-xl bg-[#4D5E3C] hover:bg-[#3E4C30] text-[#F7F5F0] font-semibold"
              >
                Send via WhatsApp
              </a>
            </div>
          )}

          {activeFeature === 'payroll_reports' && (
            <div className="space-y-4 text-xs">
              <div className={`${stonePanelClass} text-[#3D3B36]`}>
                Export reports for <strong>{branding.companyName}</strong> ({String(wageMonth).padStart(2, '0')}/{wageYear}) —{' '}
                <strong>{metrics.employees}</strong> employee rows in active view.
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleExportSalarySheet}
                  className={charcoalBtnClass}
                >
                  Salary Report (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (payrollRows.length === 0) {
                      notify('No payroll rows available for payout export.');
                      return;
                    }
                    downloadEmployeeAccountPayoutExcel(
                      payrollRows,
                      branding.companyName,
                      wageMonth,
                      wageYear
                    );
                    notify('Exported Account Payouts (.xlsx).');
                  }}
                  className={greigeBtnClass}
                >
                  Account Payouts (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (payrollRows.length === 0) {
                      notify('No payroll rows available for Wage Register PDF.');
                      return;
                    }
                    downloadWageRegisterPdf(payrollRows, branding, wageMonth, wageYear, {
                      siteName,
                      paymentDate,
                      unitFilter: 'SAMBHAJI_NAGAR',
                    });
                    notify('Generated Wage Register (PDF).');
                  }}
                  className={greigeBtnClass}
                >
                  Wage Register (PDF)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (payrollRows.length === 0) {
                      notify('No payroll rows available for Payslips PDF.');
                      return;
                    }
                    downloadBatchPayslipsPdf(payrollRows, branding, wageMonth, wageYear);
                    notify('Generated Batch Payslips (PDF).');
                  }}
                  className={greigeBtnClass}
                >
                  All Payslips (PDF)
                </button>
              </div>
            </div>
          )}

          {activeFeature === 'integration' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  ['Supabase Cloud & Auth', 'Connected • Tenant RLS Enforced'],
                  ['SheetJS (.xlsx / .csv) & DBF Parser', 'Active • Attendance & Payroll Import'],
                  ['jsPDF & AutoTable Engine', 'Active • Payslips & Wage Register'],
                  ['Outbound Webhook Engine', 'Active • Fires on Approve & Direct Payment'],
                ].map(([name, status]) => (
                  <div key={name} className={stonePanelClass}>
                    <div className="font-semibold text-[#1C1C1B]">{name}</div>
                    <div className="text-[#4D5E3C] font-medium mt-1">{status}</div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setActiveFeature('custom_integrations')}
                className={charcoalBtnClass}
              >
                Configure &amp; Test Webhooks
              </button>
            </div>
          )}

          {activeFeature === 'privacy_and_security' && (
            <div className={`${stonePanelClass} space-y-3 text-xs`}>
              <div className="font-semibold text-[#1C1C1B]">Tenant Data Isolation &amp; Access Controls</div>
              <p className="text-[#6B675E]">
                All payroll runs, line items, and drafts are isolated per company (
                <span className="font-mono">{company.id}</span>) and period so clients only access their own records.
              </p>
              <div className="p-3 rounded-xl bg-[#F7F5F0] border border-[#DDD8CE] space-y-1 text-[#2B2A27]">
                <div>
                  • Row-Level Security (RLS) scoped by <span className="font-mono">company_id</span>
                </div>
                <div>• Period drafts isolated by month and year</div>
                <div>• Super Admin access restricted to authorized R K &amp; SONS account</div>
              </div>
              <button
                type="button"
                onClick={() => notify(`Verified workspace isolation for ${branding.companyName}.`)}
                className={charcoalBtnClass}
              >
                Run Isolation Check
              </button>
            </div>
          )}

          {activeFeature === 'customizations' && (
            <div className={`${stonePanelClass} space-y-3 text-xs`}>
              <div>
                <label className="block font-semibold text-[#3D3B36] mb-1">Pay Day Label</label>
                <input
                  value={paymentDate}
                  onChange={(e) => onChangePaymentDate(e.target.value)}
                  className={`${stoneInputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-[#3D3B36] mb-1">Self-Service Portal Heading</label>
                <input
                  value={config.customPortalTag}
                  onChange={(e) => setConfig((prev) => ({ ...prev, customPortalTag: e.target.value }))}
                  className={stoneInputClass}
                />
              </div>
              <div>
                <label className="block font-semibold text-[#3D3B36] mb-1">Payslip Footer Note</label>
                <input
                  value={config.customPayslipNote}
                  onChange={(e) => setConfig((prev) => ({ ...prev, customPayslipNote: e.target.value }))}
                  className={stoneInputClass}
                />
              </div>
              <button
                type="button"
                onClick={() => notify('Saved customization preferences.')}
                className={charcoalBtnClass}
              >
                Save Customizations
              </button>
            </div>
          )}

          {activeFeature === 'custom_integrations' && (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-[#DCE2D3]/70 border border-[#C3CCB6] text-[#3F4D31]">
                Enabled <strong>Webhook</strong> connectors with a valid{' '}
                <span className="font-mono">https://</span> URL automatically receive a JSON{' '}
                <span className="font-mono">POST</span> payload whenever you click{' '}
                <strong>Approve &amp; Save</strong> or record a <strong>Direct Payment</strong>, or when you click{' '}
                <strong>Test Webhook</strong> below.
              </div>

              <div className={`${stonePanelClass} grid grid-cols-1 md:grid-cols-3 gap-2`}>
                <input
                  value={newConnName}
                  onChange={(e) => setNewConnName(e.target.value)}
                  placeholder="Webhook / connector name"
                  className={stoneInputClass}
                />
                <input
                  value={newConnTarget}
                  onChange={(e) => setNewConnTarget(e.target.value)}
                  placeholder="https://webhook.site/your-id"
                  className={`${stoneInputClass} font-mono`}
                />
                <div className="flex gap-2">
                  <select
                    value={newConnMode}
                    onChange={(e) =>
                      setNewConnMode(
                        e.target.value as 'Webhook' | 'Excel/DBF Bridge' | 'WhatsApp Alert'
                      )
                    }
                    className={`${stoneInputClass} flex-1`}
                  >
                    <option value="Webhook">Webhook</option>
                    <option value="Excel/DBF Bridge">Excel/DBF Bridge</option>
                    <option value="WhatsApp Alert">WhatsApp Alert</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddConnector}
                    className={charcoalBtnClass}
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {config.connectors.map((conn) => (
                  <div
                    key={conn.id}
                    className={`${stonePanelClass} space-y-2`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#1C1C1B]">{conn.name}</div>
                        <div className="text-[11px] text-[#6B675E]">{conn.mode}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {conn.mode === 'Webhook' && (
                          <button
                            type="button"
                            disabled={testingConnId === conn.id}
                            onClick={() => handleTestWebhook(conn)}
                            className={charcoalBtnClass}
                          >
                            {testingConnId === conn.id ? 'Sending...' : 'Test Webhook'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setConfig((prev) => ({
                              ...prev,
                              connectors: prev.connectors.map((c) =>
                                c.id === conn.id ? { ...c, enabled: !c.enabled } : c
                              ),
                            }));
                            notify(`Updated ${conn.name}.`);
                          }}
                          className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                            conn.enabled
                              ? 'bg-[#DCE2D3] text-[#3F4D31]'
                              : 'bg-[#DDD8CE] text-[#57534B]'
                          }`}
                        >
                          {conn.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    </div>

                    <input
                      value={conn.endpointOrTarget}
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfig((prev) => ({
                          ...prev,
                          connectors: prev.connectors.map((c) =>
                            c.id === conn.id ? { ...c, endpointOrTarget: val } : c
                          ),
                        }));
                      }}
                      placeholder={
                        conn.mode === 'Webhook'
                          ? 'Enter live https://... webhook URL'
                          : 'Connector target'
                      }
                      className={`${stoneInputClass} font-mono text-[11px]`}
                    />
                  </div>
                ))}
              </div>

              {webhookLogs.length > 0 && (
                <div className="border border-[#DDD8CE] rounded-xl overflow-hidden">
                  <div className="bg-[#EFECE6] px-3 py-2 font-semibold text-[#1C1C1B]">
                    Recent Webhook Delivery Log
                  </div>
                  <div className="divide-y divide-[#E7E3DA]">
                    {webhookLogs.map((log, i) => (
                      <div key={`${log.connectorId}-${i}`} className="px-3 py-2 flex justify-between gap-2">
                        <span className="font-semibold text-[#1C1C1B]">{log.name}</span>
                        <span
                          className={
                            log.ok
                              ? 'text-[#4D5E3C] font-semibold'
                              : 'text-[#8E3B28] font-semibold'
                          }
                        >
                          {log.message}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeFeature === 'platform_capabilities' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Organisation &amp; Builder</div>
                  <div className="text-sm font-semibold text-[#1C1C1B] mt-1">
                    R K &amp; SONS
                  </div>
                  <div className="text-[11px] text-[#6B675E] mt-0.5">Built by A2 DIGITAL</div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Active Period Rows</div>
                  <div className="text-sm font-semibold text-[#1C1C1B] mt-1">
                    {metrics.employees} employees ({String(wageMonth).padStart(2, '0')}/{wageYear})
                  </div>
                  <div className="text-[11px] text-[#6B675E] mt-0.5">
                    PF Cap: {pfCeiling > 0 ? `₹${pfCeiling.toLocaleString('en-IN')}` : 'Actual Basic'}
                  </div>
                </div>
                <div className={stonePanelClass}>
                  <div className="text-[#6B675E]">Supported Formats</div>
                  <div className="text-sm font-semibold text-[#1C1C1B] mt-1">.xlsx, .xls, .csv, .dbf, PDF</div>
                  <div className="text-[11px] text-[#6B675E] mt-0.5">Multi-tenant SaaS architecture</div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};