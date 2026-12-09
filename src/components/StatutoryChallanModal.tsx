import React, { useMemo, useState } from 'react';
import { ExcelParseSummary } from '../lib/payroll/excelPayrollParser';
import { generateEpfoEcrFile } from '../lib/payroll/ecrGenerator';
import {
  buildEsicContributionRows,
  generateEsicContributionCsv,
} from '../lib/payroll/compliancePayoutExporters';

interface StatutoryChallanModalProps {
  isOpen: boolean;
  onClose: () => void;
  summary: ExcelParseSummary;
  wageMonth: number;
  wageYear: number;
  companyName: string;
  initialBranch?: 'ALL' | 'SAMBHAJI_NAGAR' | 'PANT_NAGAR_ESIC';
}

export const StatutoryChallanModal: React.FC<StatutoryChallanModalProps> = ({
  isOpen,
  onClose,
  summary,
  wageMonth,
  wageYear,
  companyName,
  initialBranch = 'ALL',
}) => {
  const [branchTab, setBranchTab] = useState<'ALL' | 'SAMBHAJI_NAGAR' | 'PANT_NAGAR_ESIC'>(
    initialBranch
  );
  const [copiedKey, setCopiedKey] = useState<string>('');

  const filteredRows = useMemo(() => {
    if (branchTab === 'SAMBHAJI_NAGAR') {
      return summary.rows.filter(
        (r) => (r.result.branchLocation || 'SAMBHAJI_NAGAR') === 'SAMBHAJI_NAGAR'
      );
    }
    if (branchTab === 'PANT_NAGAR_ESIC') {
      return summary.rows.filter(
        (r) => r.result.branchLocation === 'PANT_NAGAR' || Boolean(r.result.esicIpNumber)
      );
    }
    return summary.rows;
  }, [summary.rows, branchTab]);

  const ecr = useMemo(
    () => generateEpfoEcrFile(filteredRows, wageYear, wageMonth, branchTab),
    [filteredRows, wageYear, wageMonth, branchTab]
  );

  const esicItems = useMemo(() => buildEsicContributionRows(filteredRows), [filteredRows]);

  const esicTotals = useMemo(() => {
    return esicItems.reduce(
      (acc, item) => {
        acc.emp += item.ipContribution;
        acc.empr += item.employerContribution;
        acc.total += item.totalContribution;
        return acc;
      },
      { emp: 0, empr: 0, total: 0 }
    );
  }, [esicItems]);

  const ptTotal = useMemo(
    () => filteredRows.reduce((sum, r) => sum + Math.round(r.result.pt ?? 0), 0),
    [filteredRows]
  );

  const lwfTotal = useMemo(
    () =>
      filteredRows.reduce(
        (sum, r) => sum + Math.round((r.result.empLwf ?? 0) + (r.result.emprLwf ?? 0)),
        0
      ),
    [filteredRows]
  );

  if (!isOpen) return null;

  const epfoMembers = ecr.totalMembers ?? filteredRows.length;
  const ac1Amount = Math.round(
    (ecr.challanSummary.ac1EmployeePf || 0) + (ecr.challanSummary.ac1EmployerPfDiff || 0)
  );
  const ac2Amount = Math.round(ecr.challanSummary.ac2AdminCharges || 0);
  const ac10Amount = Math.round(ecr.challanSummary.ac10PensionEps || 0);
  const ac21Amount = Math.round(ecr.challanSummary.ac21Edli || 0);
  const epfoTotal = Math.round(ecr.challanSummary.totalChallanPayable || 0);
  const combinedOutflow = epfoTotal + esicTotals.total + ptTotal + lwfTotal;

  const copyText = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#1C1C1B]/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-3xl bg-[#F7F5F0] border border-[#DDD8CE] text-[#1C1C1B] shadow-[0_24px_60px_rgba(28,28,27,0.18)] overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-[#EFECE6] border-b border-[#DDD8CE] flex items-center justify-between gap-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#5C6B4B]">
              Statutory Challan Summary
            </div>
            <h2 className="text-base font-semibold text-[#1C1C1B] mt-0.5">
              {companyName} • {String(wageMonth).padStart(2, '0')}/{wageYear}
            </h2>
            <p className="text-xs text-[#6B675E]">
              Showing <strong>{filteredRows.length}</strong> employee record(s) for this pay run
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl bg-[#1C1C1B] hover:bg-[#323230] text-[#F7F5F0] text-xs font-semibold transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto text-xs">
          {/* Scope Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setBranchTab('ALL')}
                className={`px-3.5 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer ${
                  branchTab === 'ALL'
                    ? 'bg-[#1C1C1B] text-[#F7F5F0]'
                    : 'bg-[#EFECE6] text-[#2B2A27] border border-[#D6D0C4] hover:bg-[#E4DFD5]'
                }`}
              >
                All Employees ({summary.rows.length})
              </button>
              <button
                type="button"
                onClick={() => setBranchTab('SAMBHAJI_NAGAR')}
                className={`px-3.5 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer ${
                  branchTab === 'SAMBHAJI_NAGAR'
                    ? 'bg-[#1C1C1B] text-[#F7F5F0]'
                    : 'bg-[#EFECE6] text-[#2B2A27] border border-[#D6D0C4] hover:bg-[#E4DFD5]'
                }`}
              >
                Sambhajinagar MH
              </button>
              <button
                type="button"
                onClick={() => setBranchTab('PANT_NAGAR_ESIC')}
                className={`px-3.5 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer ${
                  branchTab === 'PANT_NAGAR_ESIC'
                    ? 'bg-[#1C1C1B] text-[#F7F5F0]'
                    : 'bg-[#EFECE6] text-[#2B2A27] border border-[#D6D0C4] hover:bg-[#E4DFD5]'
                }`}
              >
                ESIC IP Members ({esicItems.length})
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyText(ecr.ecrText, 'ecr')}
                className="px-3 py-1.5 rounded-xl bg-[#EFECE6] hover:bg-[#E4DFD5] text-[#2B2A27] border border-[#D6D0C4] font-semibold cursor-pointer"
              >
                {copiedKey === 'ecr' ? 'Copied ECR Text' : 'Copy ECR Text'}
              </button>
              <button
                type="button"
                onClick={() => copyText(generateEsicContributionCsv(filteredRows), 'esic')}
                className="px-3 py-1.5 rounded-xl bg-[#EFECE6] hover:bg-[#E4DFD5] text-[#2B2A27] border border-[#D6D0C4] font-semibold cursor-pointer"
              >
                {copiedKey === 'esic' ? 'Copied ESIC CSV' : 'Copy ESIC CSV'}
              </button>
            </div>
          </div>

          {/* Two Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* EPFO Challan */}
            <div className="rounded-2xl bg-[#EFECE6] border border-[#DDD8CE] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#1C1C1B]">EPFO Combined Challan</span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#DCE2D3] text-[#3F4D31]">
                  {epfoMembers} Members
                </span>
              </div>

              <div className="space-y-1.5 text-xs text-[#2B2A27]">
                <div className="flex justify-between">
                  <span className="text-[#6B675E]">A/c 1 — EE PF + ER PF Diff</span>
                  <span className="font-mono font-semibold">₹{ac1Amount.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B675E]">A/c 2 — Admin Charges (min ₹500)</span>
                  <span className="font-mono font-semibold">₹{ac2Amount.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B675E]">A/c 10 — Pension Fund (EPS)</span>
                  <span className="font-mono font-semibold">₹{ac10Amount.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B675E]">A/c 21 — EDLI Insurance</span>
                  <span className="font-mono font-semibold">₹{ac21Amount.toLocaleString('en-IN')}</span>
                </div>
              </div>

              <div className="pt-3 border-t border-[#DDD8CE] flex items-center justify-between">
                <span className="font-semibold text-[#1C1C1B]">Total EPFO Payable</span>
                <span className="text-base font-bold text-[#4D5E3C] font-mono">
                  ₹{epfoTotal.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {/* ESIC, PT & LWF */}
            <div className="rounded-2xl bg-[#EFECE6] border border-[#DDD8CE] p-5 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#1C1C1B]">ESIC, PT &amp; LWF Summary</span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F7F5F0] text-[#3D3B36] border border-[#D6D0C4]">
                    {esicItems.length} ESIC IP
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-[#2B2A27]">
                  <div className="flex justify-between">
                    <span className="text-[#6B675E]">ESIC Combined (0.75% + 3.25%)</span>
                    <span className="font-mono font-semibold">
                      ₹{esicTotals.total.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B675E]">Professional Tax (PT)</span>
                    <span className="font-mono font-semibold">₹{ptTotal.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B675E]">Labour Welfare Fund (LWF)</span>
                    <span className="font-mono font-semibold">₹{lwfTotal.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#DDD8CE] flex items-center justify-between">
                <span className="font-semibold text-[#1C1C1B]">Combined Statutory Outflow</span>
                <span className="text-base font-bold text-[#1C1C1B] font-mono">
                  ₹{combinedOutflow.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};