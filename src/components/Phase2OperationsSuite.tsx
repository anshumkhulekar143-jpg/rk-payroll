import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabaseClient';
import { ExcelParseSummary, ParsedPayrollRow } from '../lib/payroll/excelPayrollParser';
import {
  BranchLocation,
  calculateEmployeeStatutory,
  EmployeePayrollInput,
} from '../lib/payroll/statutoryEngine';

type AttendanceCode = 'P' | 'A' | 'WO' | 'HD' | 'L';

interface MusterEmployeeRow {
  empCode: string;
  memberName: string;
  uan: string;
  esicIpNumber: string;
  natureOfWork: string;
  branchLocation: BranchLocation;
  dailyMarks: Record<number, AttendanceCode>;
  otHours: number;
  advance: number;
}

interface AssetRecord {
  id?: string;
  company_id: string;
  emp_code: string;
  employee_name: string;
  asset_category: string;
  asset_label: string;
  serial_or_size: string;
  issued_date: string;
  returned_date?: string | null;
  status: 'ISSUED' | 'RETURNED' | 'DAMAGED';
  remarks?: string;
}

interface EscrowRecord {
  id?: string;
  company_id: string;
  wage_month: number;
  wage_year: number;
  milestone_title: string;
  client_deposit_amount: number;
  statutory_reserve_held: number;
  net_salary_released: number;
  utr_reference: string;
  status: 'HELD_IN_ESCROW' | 'STATUTORY_PAID' | 'FULLY_RELEASED';
}

interface Phase2Props {
  companyId: string;
  companyName: string;
  wageMonth: number;
  wageYear: number;
  pfCeiling: number;
  activeSummary: ExcelParseSummary | null;
  onPushMusterToPayroll: (newSummary: ExcelParseSummary, label: string) => void;
}

const CODE_STYLES: Record<AttendanceCode, string> = {
  P: 'bg-emerald-950 text-emerald-300 border-emerald-700',
  A: 'bg-rose-950 text-rose-300 border-rose-700',
  WO: 'bg-slate-800 text-slate-300 border-slate-600',
  HD: 'bg-amber-950 text-amber-300 border-amber-700',
  L: 'bg-cyan-950 text-cyan-300 border-cyan-700',
};

const NEXT_CODE: Record<AttendanceCode, AttendanceCode> = {
  P: 'A',
  A: 'WO',
  WO: 'HD',
  HD: 'L',
  L: 'P',
};

export const Phase2OperationsSuite: React.FC<Phase2Props> = ({
  companyId,
  companyName,
  wageMonth,
  wageYear,
  pfCeiling,
  activeSummary,
  onPushMusterToPayroll,
}) => {
  const [subTab, setSubTab] = useState<'ATTENDANCE' | 'ASSETS' | 'ESCROW'>('ATTENDANCE');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // ---------------- 1. DAILY MUSTER ROLL STATE ----------------
  const daysInMonth = useMemo(() => new Date(wageYear, wageMonth, 0).getDate(), [wageYear, wageMonth]);
  const dayNumbers = useMemo(() => Array.from({ length: daysInMonth }, (_, i) => i + 1), [daysInMonth]);

  const [musterRows, setMusterRows] = useState<MusterEmployeeRow[]>([]);
  const [newEmpCode, setNewEmpCode] = useState('');
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpUnit, setNewEmpUnit] = useState<BranchLocation>('SAMBHAJI_NAGAR');

  // Seed Muster Roll from uploaded Excel or Master table
  useEffect(() => {
    if (musterRows.length > 0) return;

    if (activeSummary && activeSummary.rows.length > 0) {
      const seeded = activeSummary.rows.slice(0, 60).map(({ rawInput, result }) => {
        const marks: Record<number, AttendanceCode> = {};
        const targetPaid = Math.round(rawInput.paidDays);
        let filled = 0;
        for (let d = 1; d <= daysInMonth; d++) {
          const isSunday = new Date(wageYear, wageMonth - 1, d).getDay() === 0;
          if (isSunday) {
            marks[d] = 'WO';
          } else if (filled < targetPaid) {
            marks[d] = 'P';
            filled++;
          } else {
            marks[d] = 'A';
          }
        }
        return {
          empCode: rawInput.employeeId,
          memberName: result.memberName,
          uan: result.uan,
          esicIpNumber: result.esicIpNumber,
          natureOfWork: result.natureOfWork || 'UNSKILLED',
          branchLocation: result.branchLocation,
          dailyMarks: marks,
          otHours: rawInput.otHours ?? 0,
          advance: rawInput.otherDeductions ?? 0,
        };
      });
      setMusterRows(seeded);
    } else {
      supabase
        .from('employees_master')
        .select('*')
        .eq('company_id', companyId)
        .limit(60)
        .then(({ data }) => {
          if (data && data.length > 0) {
            const seeded: MusterEmployeeRow[] = data.map((emp) => {
              const marks: Record<number, AttendanceCode> = {};
              for (let d = 1; d <= daysInMonth; d++) {
                const isSunday = new Date(wageYear, wageMonth - 1, d).getDay() === 0;
                marks[d] = isSunday ? 'WO' : 'P';
              }
              return {
                empCode: emp.emp_code,
                memberName: emp.full_name,
                uan: emp.uan || '',
                esicIpNumber: emp.esic_ip_number || '',
                natureOfWork: emp.nature_of_work || 'UNSKILLED',
                branchLocation: (emp.branch_location as BranchLocation) || 'SAMBHAJI_NAGAR',
                dailyMarks: marks,
                otHours: 0,
                advance: 0,
              };
            });
            setMusterRows(seeded);
          }
        });
    }
  }, [activeSummary, companyId, daysInMonth, wageMonth, wageYear, musterRows.length]);

  const computePaidDaysFromMarks = (marks: Record<number, AttendanceCode>): number => {
    let total = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const code = marks[d] ?? 'P';
      if (code === 'P' || code === 'L') total += 1;
      else if (code === 'HD') total += 0.5;
    }
    return total;
  };

  const toggleDayCell = (rowIdx: number, day: number) => {
    setMusterRows((prev) =>
      prev.map((row, idx) => {
        if (idx !== rowIdx) return row;
        const curr = row.dailyMarks[day] ?? 'P';
        return {
          ...row,
          dailyMarks: { ...row.dailyMarks, [day]: NEXT_CODE[curr] },
        };
      })
    );
  };

  const handleAddMusterEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmpCode.trim() || !newEmpName.trim()) return;
    const marks: Record<number, AttendanceCode> = {};
    for (let d = 1; d <= daysInMonth; d++) {
      const isSunday = new Date(wageYear, wageMonth - 1, d).getDay() === 0;
      marks[d] = isSunday ? 'WO' : 'P';
    }
    setMusterRows((prev) => [
      {
        empCode: newEmpCode.trim().toUpperCase(),
        memberName: newEmpName.trim().toUpperCase(),
        uan: '',
        esicIpNumber: '',
        natureOfWork: 'UNSKILLED',
        branchLocation: newEmpUnit,
        dailyMarks: marks,
        otHours: 0,
        advance: 0,
      },
      ...prev,
    ]);
    setNewEmpCode('');
    setNewEmpName('');
    setMsg('Added employee to Daily Muster Roll.');
  };

  const handleSyncMusterToPayroll = () => {
    if (musterRows.length === 0) {
      setErr('Add at least one employee in the Muster Roll first.');
      return;
    }

    const RATE_BASIC = 599.42;
    const RATE_HRA = 29.43;
    const RATE_CONV = 11.78;
    const OT_RATE = 11744 / 76;

    const calculatedRows: ParsedPayrollRow[] = musterRows.map((m, idx) => {
      const paidDays = computePaidDaysFromMarks(m.dailyMarks);
      const earnedBasic = Math.round(RATE_BASIC * paidDays);
      const earnedHra = Math.round(RATE_HRA * paidDays);
      const earnedSpecialAllowance = Math.round(RATE_CONV * paidDays);
      const overtimeWages = Math.round(OT_RATE * m.otHours);

      const input: EmployeePayrollInput = {
        employeeId: m.empCode,
        uan: m.uan,
        memberName: m.memberName,
        esicIpNumber: m.esicIpNumber,
        natureOfWork: m.natureOfWork,
        branchLocation: m.branchLocation,
        stateCode: m.branchLocation === 'PANT_NAGAR' ? 'UK' : 'MH',
        gender: 'M',
        age: 30,
        isEpsMember: true,
        pfApplicable: true,
        esicApplicable: true,
        ptApplicable: true,
        lwfApplicable: true,
        wageMonth,
        wageYear,
        daysInMonth,
        paidDays,
        otHours: m.otHours,
        rateBasicPerDay: RATE_BASIC,
        rateHraPerDay: RATE_HRA,
        rateConveyancePerDay: RATE_CONV,
        earnedBasic,
        earnedDa: 0,
        earnedHra,
        earnedSpecialAllowance,
        overtimeWages,
        arrearsWages: 0,
        manualTds: 0,
        otherDeductions: m.advance,
      };

      const result = calculateEmployeeStatutory(input, {
        pfWageCeiling: pfCeiling,
        esicWageLimit: 21000,
        enforcePfCeiling: true,
      });

      return {
        rowNumber: idx + 1,
        rawInput: input,
        result,
        warnings: m.uan.length === 12 ? [] : ['Missing 12-digit UAN'],
      };
    });

    const totals = calculatedRows.reduce(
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

    onPushMusterToPayroll(
      { rows: calculatedRows, totals },
      `Daily Muster Roll (${calculatedRows.length} Emp)`
    );
  };

  // ---------------- 2. ASSET MANAGEMENT STATE ----------------
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [assetForm, setAssetForm] = useState<AssetRecord>({
    company_id: companyId,
    emp_code: '',
    employee_name: '',
    asset_category: 'SAFETY_SHOES',
    asset_label: 'Industrial Steel-Toe Safety Shoes',
    serial_or_size: 'Size 9',
    issued_date: new Date().toISOString().slice(0, 10),
    status: 'ISSUED',
    remarks: '',
  });

  const loadAssets = async () => {
    const { data } = await supabase
      .from('company_assets')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    if (data) setAssets(data as AssetRecord[]);
  };

  // ---------------- 3. ESCROW LEDGER STATE ----------------
  const [escrows, setEscrows] = useState<EscrowRecord[]>([]);
  const computedStatutoryReserve = useMemo(() => {
    if (!activeSummary) return 0;
    const t = activeSummary.totals;
    return Math.round(
      t.totalEmpPf +
        t.totalEmprPfAndEps +
        t.totalEmpEsic +
        t.totalEmprEsic +
        t.totalPt +
        t.totalLwf
    );
  }, [activeSummary]);

  const computedNetPayroll = activeSummary?.totals.totalNetPayable ?? 0;

  const [escrowForm, setEscrowForm] = useState({
    milestone_title: `Endurance Tech K-120 — ${wageMonth}/${wageYear} Manpower Billing`,
    client_deposit_amount: 0,
    utr_reference: '',
  });

  const loadEscrows = async () => {
    const { data } = await supabase
      .from('escrow_ledger')
      .select('*')
      .eq('company_id', companyId)
      .order('updated_at', { ascending: false });
    if (data) setEscrows(data as EscrowRecord[]);
  };

  useEffect(() => {
    loadAssets();
    loadEscrows();
  }, [companyId]);

  const handleIssueAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!assetForm.emp_code.trim() || !assetForm.employee_name.trim()) {
      setErr('Employee Code and Name are required to assign an asset.');
      return;
    }
    const { error } = await supabase.from('company_assets').insert({
      ...assetForm,
      company_id: companyId,
      emp_code: assetForm.emp_code.trim().toUpperCase(),
      employee_name: assetForm.employee_name.trim().toUpperCase(),
    });
    if (error) setErr(error.message);
    else {
      setMsg(`Assigned ${assetForm.asset_label} to ${assetForm.employee_name.toUpperCase()}.`);
      loadAssets();
    }
  };

  const handleMarkAssetReturned = async (id: string) => {
    const { error } = await supabase
      .from('company_assets')
      .update({
        status: 'RETURNED',
        returned_date: new Date().toISOString().slice(0, 10),
      })
      .eq('id', id);
    if (error) setErr(error.message);
    else {
      setMsg('Asset marked as RETURNED.');
      loadAssets();
    }
  };

  const handleCreateEscrowHold = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const deposit = Number(escrowForm.client_deposit_amount) || computedStatutoryReserve + computedNetPayroll;
    const { error } = await supabase.from('escrow_ledger').insert({
      company_id: companyId,
      wage_month: wageMonth,
      wage_year: wageYear,
      milestone_title: escrowForm.milestone_title,
      client_deposit_amount: deposit,
      statutory_reserve_held: computedStatutoryReserve,
      net_salary_released: 0,
      utr_reference: escrowForm.utr_reference || 'PENDING-UTR',
      status: 'HELD_IN_ESCROW',
    });
    if (error) setErr(error.message);
    else {
      setMsg('Escrow deposit locked with Statutory Reserve protection.');
      loadEscrows();
    }
  };

  const handleReleaseEscrowTranche = async (row: EscrowRecord, targetStatus: 'STATUTORY_PAID' | 'FULLY_RELEASED') => {
    if (!row.id) return;
    const releaseAmount =
      targetStatus === 'FULLY_RELEASED'
        ? Math.max(0, Number(row.client_deposit_amount) - Number(row.statutory_reserve_held))
        : Number(row.net_salary_released);

    const { error } = await supabase
      .from('escrow_ledger')
      .update({
        status: targetStatus,
        net_salary_released: releaseAmount,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id);

    if (error) setErr(error.message);
    else {
      setMsg(`Escrow milestone updated to ${targetStatus}.`);
      loadEscrows();
    }
  };

  return (
    <div className="p-6 space-y-6">
      {/* Phase 2 Header & Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-cyan-400">
            Phase 2 Operations, Assets &amp; Escrow Control
          </span>
          <h1 className="text-xl font-bold text-white">{companyName} — Muster Roll, Assets &amp; Escrow</h1>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          {[
            { id: 'ATTENDANCE', label: '1. Daily Attendance Muster Roll' },
            { id: 'ASSETS', label: '2. Asset Management' },
            { id: 'ESCROW', label: '3. Escrow & Statutory Reserve' },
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

      {/* ---------------- TAB 1: DAILY ATTENDANCE MUSTER ROLL ---------------- */}
      {subTab === 'ATTENDANCE' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <form onSubmit={handleAddMusterEmployee} className="flex flex-wrap items-center gap-2">
              <input
                placeholder="Emp Code"
                value={newEmpCode}
                onChange={(e) => setNewEmpCode(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white w-28"
              />
              <input
                placeholder="Employee Full Name"
                value={newEmpName}
                onChange={(e) => setNewEmpName(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white w-52"
              />
              <select
                value={newEmpUnit}
                onChange={(e) => setNewEmpUnit(e.target.value as BranchLocation)}
                className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
              >
                <option value="SAMBHAJI_NAGAR">Sambhajinagar (MH)</option>
                <option value="PANT_NAGAR">Pantnagar (UK)</option>
              </select>
              <button type="submit" className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 font-semibold text-cyan-300">
                + Add Worker
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">
                Click any day cell to cycle: <strong className="text-emerald-300">P</strong> →{' '}
                <strong className="text-rose-300">A</strong> → <strong className="text-slate-300">WO</strong> →{' '}
                <strong className="text-amber-300">HD</strong> → <strong className="text-cyan-300">L</strong>
              </span>
              <button
                onClick={() => {
                  const exportRows = musterRows.map((m) => ({
                    'Emp Code': m.empCode,
                    'Employee Name': m.memberName,
                    Location: m.branchLocation,
                    UAN: m.uan,
                    'Paid Days': computePaidDaysFromMarks(m.dailyMarks),
                    ot_hrs: m.otHours,
                    Advance: m.advance,
                  }));
                  const ws = XLSX.utils.json_to_sheet(exportRows);
                  const wb = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(wb, ws, 'Muster_Attendance');
                  XLSX.writeFile(wb, `Muster_Attendance_${wageMonth}_${wageYear}.xlsx`);
                }}
                className="px-3 py-1.5 rounded bg-slate-800 border border-slate-700 hover:bg-slate-700 font-semibold"
              >
                Export Attendance (.xlsx)
              </button>
              <button
                onClick={handleSyncMusterToPayroll}
                className="px-4 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
              >
                Generate Payroll &amp; Register from Muster →
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-[11px] whitespace-nowrap">
              <thead className="bg-slate-800 text-slate-300 uppercase">
                <tr>
                  <th className="p-2 sticky left-0 bg-slate-800 z-10">Code</th>
                  <th className="p-2 sticky left-14 bg-slate-800 z-10">Employee Name</th>
                  {dayNumbers.map((d) => (
                    <th key={d} className="p-1.5 text-center min-w-[28px]">
                      {d}
                    </th>
                  ))}
                  <th className="p-2 text-right text-cyan-300">Paid Days</th>
                  <th className="p-2 text-right text-amber-300">OT Hrs</th>
                  <th className="p-2 text-right">Advance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {musterRows.map((row, rIdx) => {
                  const paid = computePaidDaysFromMarks(row.dailyMarks);
                  return (
                    <tr key={`${row.empCode}-${rIdx}`} className="hover:bg-slate-800/30">
                      <td className="p-2 font-mono text-slate-400 sticky left-0 bg-slate-900">{row.empCode}</td>
                      <td className="p-2 font-semibold text-white sticky left-14 bg-slate-900">{row.memberName}</td>
                      {dayNumbers.map((d) => {
                        const code = row.dailyMarks[d] ?? 'P';
                        return (
                          <td key={d} className="p-1 text-center">
                            <button
                              type="button"
                              onClick={() => toggleDayCell(rIdx, d)}
                              className={`w-6 h-6 rounded border text-[10px] font-bold ${CODE_STYLES[code]}`}
                            >
                              {code}
                            </button>
                          </td>
                        );
                      })}
                      <td className="p-2 text-right font-bold text-cyan-300">{paid.toFixed(1)}</td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          step="0.5"
                          value={row.otHours}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setMusterRows((prev) =>
                              prev.map((item, i) => (i === rIdx ? { ...item, otHours: val } : item))
                            );
                          }}
                          className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-amber-300"
                        />
                      </td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          value={row.advance}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setMusterRows((prev) =>
                              prev.map((item, i) => (i === rIdx ? { ...item, advance: val } : item))
                            );
                          }}
                          className="w-20 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-white"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---------------- TAB 2: ASSET MANAGEMENT ---------------- */}
      {subTab === 'ASSETS' && (
        <div className="space-y-5 text-xs">
          <form onSubmit={handleIssueAsset} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <span className="font-bold text-cyan-400 uppercase block">
              Assign Safety PPE, Uniform, ID Card, Mobile or Laptop
            </span>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
              <input
                placeholder="Emp Code *"
                value={assetForm.emp_code}
                onChange={(e) => setAssetForm({ ...assetForm, emp_code: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
              <input
                placeholder="Employee Name *"
                value={assetForm.employee_name}
                onChange={(e) => setAssetForm({ ...assetForm, employee_name: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
              <select
                value={assetForm.asset_category}
                onChange={(e) => setAssetForm({ ...assetForm, asset_category: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              >
                <option value="SAFETY_SHOES">Safety Shoes / PPE</option>
                <option value="UNIFORM">Company Uniform (2 Sets)</option>
                <option value="ID_CARD">RFID / Gate Pass ID Card</option>
                <option value="MOBILE">Company Mobile / SIM</option>
                <option value="LAPTOP">Laptop / Tablet</option>
              </select>
              <input
                placeholder="Item Description"
                value={assetForm.asset_label}
                onChange={(e) => setAssetForm({ ...assetForm, asset_label: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
              <input
                placeholder="Serial No / Size"
                value={assetForm.serial_or_size}
                onChange={(e) => setAssetForm({ ...assetForm, serial_or_size: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold">
                + Issue Asset
              </button>
            </div>
          </form>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left whitespace-nowrap">
              <thead className="bg-slate-800 text-slate-300 uppercase">
                <tr>
                  <th className="p-3">Emp Code</th>
                  <th className="p-3">Employee Name</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Asset Item</th>
                  <th className="p-3">Serial / Size</th>
                  <th className="p-3">Issued Date</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {assets.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono text-slate-400">{a.emp_code}</td>
                    <td className="p-3 font-semibold text-white">{a.employee_name}</td>
                    <td className="p-3 text-cyan-300">{a.asset_category}</td>
                    <td className="p-3 text-slate-200">{a.asset_label}</td>
                    <td className="p-3 font-mono text-slate-400">{a.serial_or_size}</td>
                    <td className="p-3 text-slate-400">{a.issued_date}</td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          a.status === 'ISSUED'
                            ? 'bg-amber-950 text-amber-300'
                            : 'bg-emerald-950 text-emerald-300'
                        }`}
                      >
                        {a.status} {a.returned_date ? `(${a.returned_date})` : ''}
                      </span>
                    </td>
                    <td className="p-3 text-center">
                      {a.status === 'ISSUED' && a.id && (
                        <button
                          onClick={() => handleMarkAssetReturned(a.id!)}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-emerald-600 text-emerald-300 hover:text-white text-[11px]"
                        >
                          Mark Returned
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: ESCROW & STATUTORY RESERVE LEDGER ---------------- */}
      {subTab === 'ESCROW' && (
        <div className="space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="text-slate-400">Active Batch Statutory Reserve (EPF + ESIC + PT + LWF)</div>
              <div className="text-xl font-bold text-amber-300 mt-1">
                ₹{computedStatutoryReserve.toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Ring-fenced until EPFO ECR &amp; ESIC challans are filed
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="text-slate-400">Active Batch Net Salary Payout</div>
              <div className="text-xl font-bold text-cyan-300 mt-1">
                ₹{computedNetPayroll.toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Released to employee NEFT accounts after client escrow credit
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="text-slate-400">Total Required Escrow Funding</div>
              <div className="text-xl font-bold text-emerald-300 mt-1">
                ₹{(computedStatutoryReserve + computedNetPayroll).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                100% Principal Employer &amp; Contractor Compliance Protection
              </div>
            </div>
          </div>

          <form onSubmit={handleCreateEscrowHold} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <span className="font-bold text-cyan-400 uppercase block">
              Log Client Escrow Deposit &amp; Lock Statutory Reserve
            </span>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                placeholder="Milestone / Site Billing Reference"
                value={escrowForm.milestone_title}
                onChange={(e) => setEscrowForm({ ...escrowForm, milestone_title: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white md:col-span-2"
              />
              <input
                type="number"
                placeholder={`Deposit Rs. (Default ${(computedStatutoryReserve + computedNetPayroll).toLocaleString('en-IN')})`}
                value={escrowForm.client_deposit_amount || ''}
                onChange={(e) => setEscrowForm({ ...escrowForm, client_deposit_amount: Number(e.target.value) })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono"
              />
              <div className="flex gap-2">
                <input
                  placeholder="Bank UTR / Ref No."
                  value={escrowForm.utr_reference}
                  onChange={(e) => setEscrowForm({ ...escrowForm, utr_reference: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold whitespace-nowrap">
                  Lock Escrow
                </button>
              </div>
            </div>
          </form>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left whitespace-nowrap">
              <thead className="bg-slate-800 text-slate-300 uppercase">
                <tr>
                  <th className="p-3">Period</th>
                  <th className="p-3">Milestone / Client Site</th>
                  <th className="p-3">UTR Ref</th>
                  <th className="p-3 text-right">Client Deposit</th>
                  <th className="p-3 text-right text-amber-300">Statutory Held</th>
                  <th className="p-3 text-right text-cyan-300">Net Salary Released</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-center">Milestone Approval</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {escrows.map((esc) => (
                  <tr key={esc.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono">{esc.wage_month}/{esc.wage_year}</td>
                    <td className="p-3 font-semibold text-white">{esc.milestone_title}</td>
                    <td className="p-3 font-mono text-slate-400">{esc.utr_reference}</td>
                    <td className="p-3 text-right font-bold">₹{Number(esc.client_deposit_amount).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right text-amber-300">₹{Number(esc.statutory_reserve_held).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right text-cyan-300">₹{Number(esc.net_salary_released).toLocaleString('en-IN')}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-cyan-300 border border-cyan-800">
                        {esc.status}
                      </span>
                    </td>
                    <td className="p-3 text-center space-x-1.5">
                      {esc.status === 'HELD_IN_ESCROW' && (
                        <button
                          onClick={() => handleReleaseEscrowTranche(esc, 'STATUTORY_PAID')}
                          className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px]"
                        >
                          Verify Challans Paid
                        </button>
                      )}
                      {esc.status !== 'FULLY_RELEASED' && (
                        <button
                          onClick={() => handleReleaseEscrowTranche(esc, 'FULLY_RELEASED')}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px]"
                        >
                          Release Net Salaries
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};