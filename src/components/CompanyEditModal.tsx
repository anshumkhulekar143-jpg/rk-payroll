import { useEffect, useState, FormEvent } from 'react';
import { supabase } from '../lib/supabaseClient';
import { TenantCompany } from './SubscriptionGate';

export interface EditableTenantCompany extends TenantCompany {
  pf_code?: string | null;
  pfCode?: string | null;
  company_code?: string | null;
  esic_code?: string | null;
  esicCode?: string | null;
}

interface CompanyEditModalProps {
  company: EditableTenantCompany | null;
  onClose: () => void;
  onSaved: (updated: EditableTenantCompany) => void;
  onOpenDashboard: (company: EditableTenantCompany) => void;
}

export function CompanyEditModal({
  company,
  onClose,
  onSaved,
  onOpenDashboard,
}: CompanyEditModalProps) {
  const [companyName, setCompanyName] = useState('');
  const [pfCode, setPfCode] = useState('');
  const [esicCode, setEsicCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!company) return;
    setCompanyName(company.company_name || '');
    setPfCode(company.pf_code || company.pfCode || company.company_code || '');
    setEsicCode(company.esic_code || company.esicCode || '');
    setErrorMsg('');
  }, [company]);

  if (!company) return null;

  const persistChanges = async (): Promise<EditableTenantCompany | null> => {
    const trimmedName = companyName.trim();
    const trimmedPf = pfCode.trim();
    const trimmedEsic = esicCode.trim();

    if (!trimmedName) {
      setErrorMsg('Company name is required.');
      return null;
    }

    setSaving(true);
    setErrorMsg('');

    try {
      const { data, error } = await supabase
        .from('companies')
        .update({
          company_name: trimmedName,
          pf_code: trimmedPf,
          esic_code: trimmedEsic,
        })
        .eq('id', company.id)
        .select('*')
        .single();

      if (error) {
        setErrorMsg(error.message || 'Failed to update company details.');
        return null;
      }

      const updatedCompany: EditableTenantCompany = {
        ...company,
        ...(data || {}),
        company_name: trimmedName,
        pf_code: trimmedPf,
        esic_code: trimmedEsic,
      };

      onSaved(updatedCompany);
      return updatedCompany;
    } catch {
      setErrorMsg('Unexpected error while saving changes.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const updated = await persistChanges();
    if (updated) {
      onClose();
    }
  };

  const handleSaveAndOpen = async () => {
    const updated = await persistChanges();
    if (updated) {
      onClose();
      onOpenDashboard(updated);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#F7F5F0] text-[#1C1C1B] border border-[#D8D3C8] p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold tracking-tight">
            Edit Company — {company.company_name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-[#6E6A63] hover:text-[#1C1C1B] cursor-pointer"
          >
            Close
          </button>
        </div>

        {errorMsg && (
          <div className="mb-3 rounded-xl bg-[#F5E4DF] border border-[#E2B7AB] px-3 py-2 text-xs font-medium text-[#7A2417]">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5A564F] mb-1">
              Company Name
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              required
              className="w-full rounded-xl border border-[#CFC9BC] bg-white px-3 py-2 text-xs text-[#1C1C1B] outline-none focus:border-[#1C1C1B]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5A564F] mb-1">
              PF Code
            </label>
            <input
              type="text"
              value={pfCode}
              onChange={(e) => setPfCode(e.target.value)}
              placeholder="e.g. MH/AB/12345"
              className="w-full rounded-xl border border-[#CFC9BC] bg-white px-3 py-2 text-xs text-[#1C1C1B] outline-none focus:border-[#1C1C1B]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5A564F] mb-1">
              ESIC Code
            </label>
            <input
              type="text"
              value={esicCode}
              onChange={(e) => setEsicCode(e.target.value)}
              placeholder="e.g. 25000019530001001"
              className="w-full rounded-xl border border-[#CFC9BC] bg-white px-3 py-2 text-xs text-[#1C1C1B] outline-none focus:border-[#1C1C1B]"
            />
          </div>

          <div className="pt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E3DFD5]">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAndOpen()}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-[#DCE2D3] hover:bg-[#CDD6C0] text-[#2B381F] cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save & Open Dashboard'}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-xl text-xs font-semibold border border-[#CFC9BC] bg-white text-[#3E3B36] hover:bg-[#EFECE6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#1C1C1B] hover:bg-[#2F2F2D] text-[#F7F5F0] cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}