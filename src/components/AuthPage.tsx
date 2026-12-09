import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { ForgotPasswordModal } from './ForgotResetPassword';

const SUPER_ADMIN_EMAIL = 'anshumkhulekar.24@gmail.com';
const CLIENT_USERNAME_DOMAIN = 'rkpayroll.in';

function resolveAuthIdentifier(rawInput: string, forceSuperAdmin = false): string {
  const normalized = rawInput.trim().toLowerCase();
  if (!normalized) return '';
  if (forceSuperAdmin || normalized.includes('@')) {
    return normalized;
  }
  return `${normalized}@${CLIENT_USERNAME_DOMAIN}`;
}

interface PortalBranding {
  id: string;
  companyName: string;
}

const PROVIDED_FEATURES = [
  'PF, ESIC, PT & LWF Calculations',
  'Attendance (.xlsx / .dbf) & Muster Roll',
  'Payslips, Wage Registers & Challans',
  'Direct Bank Payouts & Payment Tracking',
];

export const AuthPage: React.FC = () => {
  const isAdminRoute = window.location.pathname.toLowerCase().startsWith('/admin');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [portalBrand, setPortalBrand] = useState<PortalBranding | null>(null);
  const [tilt, setTilt] = useState({ rx: 4, ry: -6 });

  useEffect(() => {
    if (isAdminRoute) {
      setPortalBrand(null);
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const portalSlug = (params.get('portal') || '').trim();
    const companyId = (params.get('company') || '').trim();

    if (!portalSlug && !companyId) {
      setPortalBrand(null);
      return;
    }

    let active = true;
    const loadPortalHeader = async () => {
      try {
        const { data, error } = await supabase.rpc('get_client_portal_branding', {
          p_slug: portalSlug || null,
          p_company_id: companyId || null,
        });

        if (!active || error || !data) return;
        const row = Array.isArray(data) ? data[0] : data;
        if (row?.company_name) {
          setPortalBrand({
            id: String(row.id ?? ''),
            companyName: String(row.company_name),
          });
        }
      } catch {
        // Fallback silently if RPC is not present
      }
    };

    void loadPortalHeader();
    return () => {
      active = false;
    };
  }, [isAdminRoute]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-y * 9).toFixed(2)),
      ry: Number((x * 11).toFixed(2)),
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 4, ry: -6 });
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const resolvedAuthEmail = resolveAuthIdentifier(identifier, isAdminRoute);
    if (!resolvedAuthEmail) {
      setErrorMsg(
        isAdminRoute
          ? 'Please enter the Super Admin email address.'
          : 'Please enter your username or login email.'
      );
      return;
    }

    if (isAdminRoute && resolvedAuthEmail !== SUPER_ADMIN_EMAIL) {
      setErrorMsg('Access denied. This portal is restricted to the Super Admin account.');
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: resolvedAuthEmail,
        password,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      const signedEmail = (data.user?.email || '').trim().toLowerCase();
      if (isAdminRoute && signedEmail !== SUPER_ADMIN_EMAIL) {
        await supabase.auth.signOut();
        setErrorMsg('Access denied. Only the Super Admin can sign in at /admin.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const trimmedIdentifier = identifier.trim();
  const isUsernameShortcut =
    !isAdminRoute && trimmedIdentifier.length > 0 && !trimmedIdentifier.includes('@');

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative min-h-screen bg-[#EAE7E1] text-[#1C1C1B] flex items-center justify-center p-4 sm:p-8 overflow-hidden"
    >
      <style>{`
        @keyframes rkStoneFloat {
          0%, 100% {
            transform: translate3d(0px, 0px, 0px) scale(1);
          }
          50% {
            transform: translate3d(20px, -16px, 0px) scale(1.04);
          }
        }
        @keyframes rk3dCardFloat {
          0%, 100% {
            transform: translate3d(0px, 0px, 28px);
          }
          50% {
            transform: translate3d(0px, -8px, 42px);
          }
        }
        @keyframes rk3dBadgeFloat {
          0%, 100% {
            transform: translate3d(0px, 0px, 48px);
          }
          50% {
            transform: translate3d(0px, 7px, 60px);
          }
        }
        @keyframes rkMeterPulse {
          0%, 100% {
            transform: scaleX(0.76);
          }
          50% {
            transform: scaleX(1);
          }
        }
        .rk-stone-orb {
          animation: rkStoneFloat 16s ease-in-out infinite;
        }
        .rk-3d-float {
          animation: rk3dCardFloat 6s ease-in-out infinite;
        }
        .rk-3d-badge {
          animation: rk3dBadgeFloat 7.2s ease-in-out infinite;
        }
        .rk-meter-bar {
          transform-origin: left;
          animation: rkMeterPulse 4s ease-in-out infinite;
        }
      `}</style>

      {/* Soft Warm Stone & Olive Depth Orbs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="rk-stone-orb absolute -top-24 -left-24 w-[440px] h-[440px] rounded-full blur-3xl opacity-70"
          style={{
            background: 'radial-gradient(circle, rgba(220,226,211,0.9) 0%, rgba(234,231,225,0) 72%)',
          }}
        />
        <div
          className="rk-stone-orb absolute -bottom-28 -right-24 w-[480px] h-[480px] rounded-full blur-3xl opacity-75"
          style={{
            background: 'radial-gradient(circle, rgba(213,204,188,0.88) 0%, rgba(234,231,225,0) 72%)',
            animationDelay: '-8s',
          }}
        />
      </div>

      {/* Main Layout */}
      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left Interactive 3D Payroll Showcase */}
        <div
          className="hidden lg:flex lg:col-span-7 flex-col justify-between rounded-3xl bg-[#F7F5F0]/85 border border-[#DDD8CE] p-7 shadow-[0_14px_40px_rgba(28,28,27,0.05)] min-h-[520px]"
          style={{ perspective: '1400px' }}
        >
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5C6B4B]">
              <span className="h-2 w-2 rounded-full bg-[#6E7D5B]" />
              <span>Precision Payroll &amp; Statutory Suite</span>
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-[#1C1C1B]">
              Move your cursor to explore the 3D payroll stack.
            </h2>
            <p className="text-xs text-[#6B675E] max-w-md">
              Designed to make monthly salary processing, statutory compliance, and bank payouts effortless for your team.
            </p>
          </div>

          {/* 3D Layered Payroll Stack */}
          <div
            className="relative my-5 flex items-center justify-center py-6"
            style={{ transformStyle: 'preserve-3d' }}
          >
            {/* Back Layered Card */}
            <div
              className="w-full max-w-md rounded-2xl bg-[#EFECE6] border border-[#DDD8CE] p-5 shadow-[0_18px_36px_rgba(28,28,27,0.06)] transition-transform duration-200 ease-out"
              style={{
                transformStyle: 'preserve-3d',
                transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(-12px)`,
              }}
            >
              {/* Front Floating 3D Payroll Card */}
              <div
                className="rk-3d-float rounded-2xl bg-[#F7F5F0] border border-[#DDD8CE] p-5 shadow-[0_22px_45px_rgba(28,28,27,0.1)] space-y-4"
                style={{ transformStyle: 'preserve-3d' }}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.12em] text-[#6B675E] font-semibold">
                      Monthly Workflow
                    </div>
                    <div className="text-sm font-semibold text-[#1C1C1B]">
                      Attendance → Calculation → Payout
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-[#DCE2D3] text-[#3F4D31]">
                    3D Preview
                  </span>
                </div>

                {/* Animated Progress / Readiness Bars */}
                <div className="space-y-3 pt-1">
                  <div className="rounded-xl bg-[#EFECE6] p-3 border border-[#E2DDD3] space-y-1.5">
                    <div className="flex justify-between text-[11px] font-medium text-[#2B2A27]">
                      <span>PF, ESIC, PT &amp; LWF Engine</span>
                      <span className="text-[#4D5E3C] font-semibold">100%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#DDD8CE] overflow-hidden">
                      <div className="h-full w-full rounded-full bg-[#6E7D5B] rk-meter-bar" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-[#EFECE6] p-3 border border-[#E2DDD3]">
                      <div className="text-[10px] text-[#6B675E]">Documents</div>
                      <div className="text-xs font-semibold text-[#1C1C1B] mt-0.5">
                        Payslips &amp; Registers
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#EFECE6] p-3 border border-[#E2DDD3]">
                      <div className="text-[10px] text-[#6B675E]">Settlement</div>
                      <div className="text-xs font-semibold text-[#8C5A32] mt-0.5">
                        Bank Payouts (.xlsx)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Floating 3D Bottom Tag */}
                <div
                  className="rk-3d-badge inline-flex items-center gap-2 rounded-xl bg-[#1C1C1B] text-[#F7F5F0] px-3.5 py-2 text-[11px] font-semibold shadow-[0_14px_28px_rgba(28,28,27,0.18)]"
                  style={{ transform: 'translateZ(36px)' }}
                >
                  <span className="h-2 w-2 rounded-full bg-[#B6C5A2]" />
                  <span>Audit-Ready Challan &amp; Payroll Records</span>
                </div>
              </div>
            </div>
          </div>

          {/* What We Provide */}
          <div className="rounded-2xl bg-[#EFECE6] border border-[#DDD8CE] p-4 space-y-2.5">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#5C6B4B]">
              What We Provide
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-[#2B2A27]">
              {PROVIDED_FEATURES.map((item) => (
                <div key={item} className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#6E7D5B] shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Login Card */}
        <div className="lg:col-span-5 w-full rounded-3xl bg-[#F7F5F0] border border-[#DDD8CE] p-7 sm:p-8 shadow-[0_14px_40px_rgba(28,28,27,0.06)] space-y-6">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5C6B4B]">
                <span className="h-2 w-2 rounded-full bg-[#6E7D5B]" />
                <span>
                  {isAdminRoute
                    ? 'SUPER ADMIN PORTAL'
                    : portalBrand
                    ? portalBrand.companyName
                    : 'CLIENT PORTAL'}
                </span>
              </div>

              {isAdminRoute ? (
                <a
                  href="/"
                  className="text-[11px] font-semibold text-[#6B675E] hover:text-[#1C1C1B] underline"
                >
                  Client Login →
                </a>
              ) : (
                <a
                  href="/admin"
                  className="text-[11px] font-semibold text-[#6B675E] hover:text-[#1C1C1B] underline"
                >
                  Admin Login →
                </a>
              )}
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-[#1C1C1B]">
              {isAdminRoute
                ? 'R K & SONS — Admin Control'
                : portalBrand
                ? portalBrand.companyName
                : 'RK&SONS PAYROLL'}
            </h1>
            <p className="text-xs text-[#6B675E]">
              {isAdminRoute
                ? 'Sign in with your Super Admin credentials to manage all client companies.'
                : 'Sign in with your assigned username (without @) or email and password.'}
            </p>
          </div>

          {/* Mobile What We Provide */}
          <div className="lg:hidden rounded-2xl bg-[#EFECE6] border border-[#DDD8CE] p-3.5 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#5C6B4B]">
              What We Provide
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-[#2B2A27]">
              {PROVIDED_FEATURES.map((item) => (
                <div key={item} className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#6E7D5B] shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-[#F5E4DF] border border-[#DFB8AE] text-[#8E3B28] text-xs font-medium">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSignIn} className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-[#3D3B36] mb-1.5">
                {isAdminRoute ? 'Super Admin Email' : 'Username or Email'}
              </label>
              <input
                type={isAdminRoute ? 'email' : 'text'}
                required
                autoComplete={isAdminRoute ? 'email' : 'username'}
                placeholder={isAdminRoute ? 'admin@company.com' : 'e.g. clientname'}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full rounded-xl bg-[#EFECE6] border border-[#D6D0C4] focus:bg-[#F7F5F0] focus:border-[#1C1C1B] px-3.5 py-2.5 text-[#1C1C1B] placeholder-[#8E897E] outline-none transition-colors"
              />
              {isUsernameShortcut && (
                <p className="mt-1 text-[11px] text-[#6B675E]">
                  Signing in as{' '}
                  <span className="font-medium text-[#1C1C1B]">
                    {resolveAuthIdentifier(identifier, false)}
                  </span>
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block font-semibold text-[#3D3B36]">Password</label>
                <button
                  type="button"
                  onClick={() => setIsForgotOpen(true)}
                  className="text-[11px] font-semibold text-[#5C6B4B] hover:text-[#1C1C1B] underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl bg-[#EFECE6] border border-[#D6D0C4] focus:bg-[#F7F5F0] focus:border-[#1C1C1B] px-3.5 py-2.5 text-[#1C1C1B] placeholder-[#8E897E] outline-none transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#1C1C1B] hover:bg-[#31312F] disabled:opacity-50 text-[#F7F5F0] font-semibold text-xs tracking-wide transition-colors cursor-pointer"
            >
              {loading
                ? 'Signing In...'
                : isAdminRoute
                ? 'Sign In to Super Admin Portal'
                : 'Sign In to Client Portal'}
            </button>
          </form>

          <div className="pt-4 border-t border-[#E2DDD3] text-[11px] text-[#6B675E] flex items-center justify-between">
            <span className="font-semibold text-[#1C1C1B]">R K &amp; SONS</span>
            <span>Built by A2 DIGITAL</span>
          </div>
        </div>
      </div>

      <ForgotPasswordModal
        isOpen={isForgotOpen}
        initialEmail={identifier.includes('@') ? identifier.trim() : ''}
        onClose={() => setIsForgotOpen(false)}
      />
    </div>
  );
};