import { useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabaseClient';
import { AuthPage } from './components/AuthPage';
import { ResetPasswordPage } from './components/ForgotResetPassword';
import { SubscriptionGate, TenantCompany } from './components/SubscriptionGate';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';
import { PayrollUploadDashboard } from './components/PayrollUploadDashboard';
import { EditableTenantCompany } from './components/CompanyEditModal';

const SUPER_ADMIN_EMAIL = 'anshumkhulekar.24@gmail.com';

const getNormalizedPath = () => {
  const path = window.location.pathname.toLowerCase();
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
};

export function App() {
  const [pathname, setPathname] = useState<string>(() => getNormalizedPath());
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [adminView, setAdminView] = useState<'TENANTS' | 'COMPANY_EDITOR'>('TENANTS');
  const [allCompanies, setAllCompanies] = useState<TenantCompany[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<TenantCompany | null>(null);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(getNormalizedPath());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        window.history.replaceState({}, '', '/reset-password');
        setPathname('/reset-password');
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const isResetRoute = pathname === '/reset-password';
  const isAdminRoute = pathname.startsWith('/admin');
  const userEmail = (session?.user?.email || '').trim().toLowerCase();
  const isSuperAdmin = Boolean(session && userEmail === SUPER_ADMIN_EMAIL);

  useEffect(() => {
    if (!authLoading && session && isAdminRoute && !isSuperAdmin) {
      void supabase.auth.signOut();
    }
  }, [authLoading, session, isAdminRoute, isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin) {
      setAllCompanies([]);
      setSelectedCompany(null);
      return;
    }

    let active = true;
    supabase
      .from('companies')
      .select('*')
      .order('company_name', { ascending: true })
      .then(({ data }) => {
        if (!active || !data) return;
        const list = data as TenantCompany[];
        setAllCompanies(list);
        setSelectedCompany((prev) => {
          if (!prev) return list[0] ?? null;
          return list.find((item) => item.id === prev.id) ?? list[0] ?? null;
        });
      });

    return () => {
      active = false;
    };
  }, [isSuperAdmin, adminView]);

  const handleOpenCompanyDashboard = (company: TenantCompany) => {
    setSelectedCompany(company);
    setAdminView('COMPANY_EDITOR');
  };

  const handleCompanyUpdated = (updated: EditableTenantCompany) => {
    setAllCompanies((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setSelectedCompany((prev) => (prev?.id === updated.id ? updated : prev));
  };

  if (isResetRoute) {
    return (
      <ResetPasswordPage
        onSuccessRedirect={() => {
          window.history.replaceState({}, '', '/');
          setPathname('/');
        }}
      />
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#EAE7E1] text-[#1C1C1B] flex items-center justify-center text-xs font-semibold">
        Loading workspace...
      </div>
    );
  }

  if (!session || (isAdminRoute && !isSuperAdmin)) {
    return <AuthPage />;
  }

  if (isSuperAdmin && isAdminRoute) {
    return (
      <div className="min-h-screen bg-[#EAE7E1] text-[#1C1C1B]">
        <header className="h-14 px-6 bg-[#1C1C1B] text-[#F7F5F0] border-b border-[#2E2D2B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold tracking-tight">R K &amp; SONS</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#DCE2D3] text-[#3F4D31]">
              SUPER ADMIN PORTAL
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAdminView('TENANTS')}
              className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${
                adminView === 'TENANTS'
                  ? 'bg-[#F7F5F0] text-[#1C1C1B]'
                  : 'bg-[#272624] text-[#C9C4BA] hover:text-[#F7F5F0]'
              }`}
            >
              All Companies &amp; Billing
            </button>

            {allCompanies.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={selectedCompany?.id ?? ''}
                  onChange={(e) => {
                    const found = allCompanies.find((c) => c.id === e.target.value) || null;
                    setSelectedCompany(found);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#272624] text-[#F7F5F0] border border-[#3B3936] outline-none cursor-pointer"
                >
                  {allCompanies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company_name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    if (selectedCompany) {
                      handleOpenCompanyDashboard(selectedCompany);
                    }
                  }}
                  disabled={!selectedCompany}
                  className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer disabled:opacity-50 ${
                    adminView === 'COMPANY_EDITOR'
                      ? 'bg-[#DCE2D3] text-[#1C1C1B]'
                      : 'bg-[#272624] hover:bg-[#363532] text-[#F7F5F0] border border-[#3B3936]'
                  }`}
                >
                  Open Dashboard
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void supabase.auth.signOut()}
              className="px-3 py-1.5 rounded-xl bg-[#3A2622] hover:bg-[#4D302A] text-[#F5E4DF] font-semibold cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </header>

        {adminView === 'COMPANY_EDITOR' && selectedCompany ? (
          <PayrollUploadDashboard key={selectedCompany.id} company={selectedCompany} />
        ) : (
          <SuperAdminDashboard
            userEmail={session.user.email}
            onSelectCompany={handleOpenCompanyDashboard}
            onCompanyUpdated={handleCompanyUpdated}
          />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#EAE7E1] text-[#1C1C1B]">
      <header className="h-14 px-6 bg-[#1C1C1B] text-[#F7F5F0] border-b border-[#2E2D2B] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold tracking-tight">R K &amp; SONS</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#272624] text-[#C9C4BA]">
            CLIENT PORTAL
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="hidden sm:inline text-[#9E998F]">{session.user.email}</span>
          <button
            type="button"
            onClick={() => void supabase.auth.signOut()}
            className="px-3 py-1.5 rounded-xl bg-[#272624] hover:bg-[#363532] text-[#F7F5F0] font-semibold cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </header>

      <SubscriptionGate>
        {(company) => <PayrollUploadDashboard company={company} />}
      </SubscriptionGate>
    </div>
  );
}

export default App;