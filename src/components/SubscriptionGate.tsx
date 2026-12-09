import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

export interface TenantCompany {
  id: string;
  company_name: string;
  pan_or_tan?: string | null;
  pf_wage_ceiling?: number | null;
  sambhaji_nagar_address?: string | null;
  pf_establishment_code?: string | null;
  esic_employer_code?: string | null;
  pant_nagar_address?: string | null;
  pant_nagar_pf_code?: string | null;
  pant_nagar_esic_code?: string | null;
  subscription_status?: string | null;
  subscription_expires_at?: string | null;
}

interface SubscriptionGateProps {
  children: (company: TenantCompany) => React.ReactNode;
}

export const SubscriptionGate: React.FC<SubscriptionGateProps> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [company, setCompany] = useState<TenantCompany | null>(null);
  const [blockedReason, setBlockedReason] = useState<string>('');

  useEffect(() => {
    let active = true;

    const loadAssignedCompany = async () => {
      setLoading(true);
      setBlockedReason('');

      const {
        data: { user },
        error: userErr,
      } = await supabase.auth.getUser();

      if (!active) return;

      if (userErr || !user) {
        setBlockedReason('Session expired. Please sign in again.');
        setLoading(false);
        return;
      }

      // Fetch company assignment strictly for the authenticated user
      const { data: memberships, error: memErr } = await supabase
        .from('company_users')
        .select('company_id, role')
        .eq('user_id', user.id)
        .not('company_id', 'is', null);

      if (!active) return;

      if (memErr || !memberships || memberships.length === 0) {
        setBlockedReason('No company workspace is assigned to this login account. Contact R K & SONS.');
        setLoading(false);
        return;
      }

      const targetCompanyId = memberships[0].company_id as string;

      const { data: compData, error: compErr } = await supabase
        .from('companies')
        .select('*')
        .eq('id', targetCompanyId)
        .single();

      if (!active) return;

      if (compErr || !compData) {
        setBlockedReason('Assigned company record could not be loaded.');
        setLoading(false);
        return;
      }

      if (compData.subscription_status === 'suspended' || compData.subscription_status === 'inactive') {
        setBlockedReason('This client workspace subscription is inactive. Please contact R K & SONS.');
        setLoading(false);
        return;
      }

      setCompany(compData as TenantCompany);
      setLoading(false);
    };

    loadAssignedCompany();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-slate-600 text-xs font-medium">
        Verifying client workspace access...
      </div>
    );
  }

  if (!company || blockedReason) {
    return (
      <div className="max-w-lg mx-auto my-12 p-6 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3 text-xs">
        <div className="text-sm font-bold text-rose-700">Workspace Access Restricted</div>
        <p className="text-slate-600 leading-relaxed">
          {blockedReason || 'You do not have access to an active company workspace.'}
        </p>
        <button
          type="button"
          onClick={() => supabase.auth.signOut()}
          className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer"
        >
          Sign Out
        </button>
      </div>
    );
  }

  return <>{children(company)}</>;
};