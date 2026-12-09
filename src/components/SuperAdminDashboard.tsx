import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { TenantCompany } from './SubscriptionGate';

const SUPER_ADMIN_EMAIL = 'anshumkhulekar.24@gmail.com';

type CompanyWithExpiry = TenantCompany & { valid_until?: string | null };

interface SuperAdminDashboardProps {
  userEmail?: string | null;
  onSelectCompany?: (company: TenantCompany) => void;
}

function getCompanyValidUntil(company: TenantCompany): string | null {
  return (company as CompanyWithExpiry).valid_until ?? null;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  userEmail,
  onSelectCompany,
}) => {
  const isSuperAdmin = (userEmail || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;

  const [companies, setCompanies] = useState<TenantCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const [companyName, setCompanyName] = useState('');
  const [pfCode, setPfCode] = useState('');
  const [esicCode, setEsicCode] = useState('');

  const [assignTargetId, setAssignTargetId] = useState<string | null>(null);
  const [assignEmail, setAssignEmail] = useState('');

  const loadCompanies = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const { data, error } = await supabase
        .from('companies')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        setErrorMsg(error.message);
      } else {
        setCompanies((data as TenantCompany[]) || []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load client companies.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    void loadCompanies();
  }, [isSuperAdmin]);

  if (!isSuperAdmin) {
    return (
      <div className="min-h-[calc(100vh-56px)] bg-[#EAE7E1] text-[#1C1C1B] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[#F7F5F0] border border-[#DDD8CE] p-6 text-center space-y-2">
          <div className="text-sm font-semibold text-[#8E3B28]">Access Restricted</div>
          <p className="text-xs text-[#6B675E]">
            Tenant onboarding and billing controls are available only to the Super Admin account.
          </p>
        </div>
      </div>
    );
  }

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const cleanName = companyName.trim();
    if (!cleanName) {
      setErrorMsg('Please enter a Company Name.');
      return;
    }

    setCreating(true);
    try {
      const defaultExpiry = new Date();
      defaultExpiry.setFullYear(defaultExpiry.getFullYear() + 1);

      const { error } = await supabase.from('companies').insert({
        company_name: cleanName,
        pf_establishment_code: pfCode.trim() || null,
        esic_employer_code: esicCode.trim() || null,
        subscription_status: 'active',
        valid_until: defaultExpiry.toISOString().slice(0, 10),
      });

      if (error) {
        setErrorMsg(error.message);
      } else {
        setCompanyName('');
        setPfCode('');
        setEsicCode('');
        setStatusMsg(`Added client company "${cleanName}".`);
        await loadCompanies();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add client company.');
    } finally {
      setCreating(false);
    }
  };

  const handleExtendValidity = async (company: TenantCompany) => {
    setErrorMsg('');
    const currentValidUntil = getCompanyValidUntil(company);
    const baseDate = currentValidUntil ? new Date(currentValidUntil) : new Date();
    const safeBase = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;
    safeBase.setFullYear(safeBase.getFullYear() + 1);
    const nextDate = safeBase.toISOString().slice(0, 10);

    const { error } = await supabase
      .from('companies')
      .update({ subscription_status: 'active', valid_until: nextDate })
      .eq('id', company.id);

    if (error) {
      setErrorMsg(error.message);
    } else {
      setStatusMsg(`Extended ${company.company_name} validity until ${nextDate}.`);
      await loadCompanies();
    }
  };

  const handleToggleSuspend = async (company: TenantCompany) => {
    setErrorMsg('');
    const nextStatus = company.subscription_status === 'suspended' ? 'active' : 'suspended';

    const { error } = await supabase
      .from('companies')
      .update({ subscription_status: nextStatus })
      .eq('id', company.id);

    if (error) {
      setErrorMsg(error.message);
    } else {
      setStatusMsg(`${company.company_name} status updated to ${nextStatus.toUpperCase()}.`);
      await loadCompanies();
    }
  };

  const handleAssignLogin = async (e: React.FormEvent, companyId: string) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanEmail = assignEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    const { error } = await supabase.from('company_users').insert({
      company_id: companyId,
      email: cleanEmail,
      role: 'client_admin',
    });

    if (error) {
      setErrorMsg(error.message);
    } else {
      setStatusMsg(`Assigned login ${cleanEmail} to company.`);
      setAssignTargetId(null);
      setAssignEmail('');
    }
  };

  return (
    <div className="min-h-[calc(100vh-56px)] bg-[#EAE7E1] text-[#1C1C1B] p-6">
      <div className="max-w-[1440px] mx-auto space-y-5">
        <div className="rounded-2xl bg-[#F7F5F0] border border-[#DDD8CE] p-5 shadow-[0_6px_24px_rgba(28,28,27,0.04)] space-y-4">
          <div className="flex items-center justify-between">
            <h1 className="text-xs font-bold uppercase tracking-[0.14em] text-[#1C1C1B]">
              Onboard Client Company
            </h1>
            <span className="text-[11px] text-[#6B675E]">R K &amp; SONS</span>
          </div>

          <form
            onSubmit={handleAddClient}
            className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs"
          >
            <input
              type="text"
              required
              placeholder="Company Name *"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="md:col-span-5 rounded-xl bg-[#EFECE6] border border-[#D6D0C4] focus:bg-[#F7F5F0] focus:border-[#1C1C1B] px-3.5 py-2.5 text-[#1C1C1B] placeholder-[#8E897E] outline-none"
            />
            <input
              type="text"
              placeholder="PF Code"
              value={pfCode}
              onChange={(e) => setPfCode(e.target.value)}
              className="md:col-span-3 rounded-xl bg-[#EFECE6] border border-[#D6D0C4] focus:bg-[#F7F5F0] focus:border-[#1C1C1B] px-3.5 py-2.5 font-mono text-[#1C1C1B] placeholder-[#8E897E] outline-none"
            />
            <input
              type="text"
              placeholder="ESIC"
              value={esicCode}
              onChange={(e) => setEsicCode(e.target.value)}
              className="md:col-span-2 rounded-xl bg-[#EFECE6] border border-[#D6D0C4] focus:bg-[#F7F5F0] focus:border-[#1C1C1B] px-3.5 py-2.5 font-mono text-[#1C1C1B] placeholder-[#8E897E] outline-none"
            />
            <button
              type="submit"
              disabled={creating}
              className="md:col-span-2 rounded-xl bg-[#1C1C1B] hover:bg-[#323230] disabled:opacity-50 text-[#F7F5F0] font-semibold px-4 py-2.5 transition-colors cursor-pointer"
            >
              {creating ? 'Adding...' : '+ Add Client'}
            </button>
          </form>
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

        <div className="rounded-2xl bg-[#F7F5F0] border border-[#DDD8CE] shadow-[0_6px_24px_rgba(28,28,27,0.04)] overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-[#EFECE6] text-[#6B675E] font-semibold uppercase tracking-wider border-b border-[#DDD8CE]">
              <tr>
                <th className="py-3.5 px-4">Company</th>
                <th className="py-3.5 px-4">PF Code</th>
                <th className="py-3.5 px-4">ESIC</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Valid Until</th>
                <th className="py-3.5 px-4 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E3DA]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#6B675E]">
                    Loading client companies...
                  </td>
                </tr>
              ) : companies.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#6B675E]">
                    No client companies onboarded yet.
                  </td>
                </tr>
              ) : (
                companies.map((c) => {
                  const isSuspended = c.subscription_status === 'suspended';
                  return (
                    <React.Fragment key={c.id}>
                      <tr className="hover:bg-[#EFECE6]/70 transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-[#1C1C1B]">
                          {onSelectCompany ? (
                            <button
                              type="button"
                              onClick={() => onSelectCompany(c)}
                              className="hover:underline text-left font-semibold cursor-pointer"
                            >
                              {c.company_name}
                            </button>
                          ) : (
                            c.company_name
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[#57534B]">
                          {c.pf_establishment_code || '—'}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[#57534B]">
                          {c.esic_employer_code || '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                              isSuspended
                                ? 'bg-[#F5E4DF] text-[#8E3B28]'
                                : 'bg-[#DCE2D3] text-[#3F4D31]'
                            }`}
                          >
                            {isSuspended ? 'SUSPENDED' : 'ACTIVE'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[#3D3B36]">
                          {getCompanyValidUntil(c) || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() =>
                              setAssignTargetId((prev) => (prev === c.id ? null : c.id))
                            }
                            className="px-3 py-1.5 rounded-xl bg-[#EFECE6] hover:bg-[#E4DFD5] text-[#1C1C1B] border border-[#D6D0C4] font-semibold cursor-pointer"
                          >
                            Assign Login
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExtendValidity(c)}
                            className="px-3 py-1.5 rounded-xl bg-[#DCE2D3] hover:bg-[#CDD6C1] text-[#3F4D31] font-semibold cursor-pointer"
                          >
                            Extend
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleSuspend(c)}
                            className="px-3 py-1.5 rounded-xl bg-[#F5E4DF] hover:bg-[#EBD3CC] text-[#8E3B28] font-semibold cursor-pointer"
                          >
                            {isSuspended ? 'Activate' : 'Suspend'}
                          </button>
                        </td>
                      </tr>

                      {assignTargetId === c.id && (
                        <tr className="bg-[#EFECE6]/60">
                          <td colSpan={6} className="px-4 py-3">
                            <form
                              onSubmit={(e) => void handleAssignLogin(e, c.id)}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <input
                                type="email"
                                required
                                placeholder="Client login email (e.g. accounts@client.com)"
                                value={assignEmail}
                                onChange={(e) => setAssignEmail(e.target.value)}
                                className="rounded-xl bg-[#F7F5F0] border border-[#D6D0C4] px-3 py-1.5 text-xs text-[#1C1C1B] w-72 outline-none"
                              />
                              <button
                                type="submit"
                                className="px-3.5 py-1.5 rounded-xl bg-[#1C1C1B] text-[#F7F5F0] font-semibold cursor-pointer"
                              >
                                Save Login
                              </button>
                            </form>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#6B675E] px-1">
          <span className="font-semibold text-[#1C1C1B]">R K &amp; SONS</span>
          <span>Built by A2 DIGITAL</span>
        </div>
      </div>
    </div>
  );
};