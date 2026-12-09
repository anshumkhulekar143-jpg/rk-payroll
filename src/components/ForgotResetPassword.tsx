import React, { useEffect, useState } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabaseClient";

interface ForgotPasswordModalProps {
  isOpen: boolean;
  initialEmail?: string;
  onClose: () => void;
}

/**
 * Forgot Password request modal.
 * Sends a Supabase recovery email redirecting to `${window.location.origin}/reset-password`.
 */
export const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({
  isOpen,
  initialEmail = "",
  onClose,
}) => {
  const [email, setEmail] = useState(initialEmail);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setEmail(initialEmail);
    setStatusMessage(null);
    setErrorMessage(null);
  }, [initialEmail, isOpen]);

  if (!isOpen) return null;

  const handleSendResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage("Please enter your registered email address.");
      return;
    }

    setLoading(true);
    try {
      const redirectTo = `${window.location.origin}/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo,
      });

      if (error) {
        setErrorMessage(error.message || "Unable to send password reset email.");
      } else {
        setStatusMessage(
          `Password reset link sent to ${trimmedEmail}. Check your inbox (and spam folder) and open the link to set a new password.`
        );
      }
    } catch {
      setErrorMessage("Network error while requesting password reset.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-[#0b0f17] p-6 text-slate-100 shadow-[0_0_40px_rgba(34,211,238,0.12)]">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-cyan-400 uppercase">
              RK &amp; SONS PAYROLL • ACCOUNT RECOVERY
            </p>
            <h2 className="mt-1 text-xl font-semibold text-white">
              Forgot Password
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Enter your account email to receive a secure password reset link.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-sm text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSendResetLink} className="space-y-4">
          <div>
            <label
              htmlFor="recovery-email"
              className="mb-1.5 block text-xs font-medium tracking-wider text-slate-300 uppercase"
            >
              Email Address
            </label>
            <input
              id="recovery-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="w-full rounded-xl border border-slate-700 bg-[#06080d] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20"
            />
          </div>

          {errorMessage && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-sm text-red-200">
              {errorMessage}
            </div>
          )}

          {statusMessage && (
            <div className="rounded-xl border border-cyan-500/40 bg-cyan-950/30 px-3.5 py-2.5 text-sm text-cyan-200">
              {statusMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800"
            >
              Back to Login
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-gradient-to-r from-cyan-400 to-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-[0_0_20px_rgba(34,211,238,0.3)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Sending Link..." : "Send Reset Link"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ResetPasswordPageProps {
  onSuccessRedirect?: () => void;
}

/**
 * /reset-password route view.
 * Verifies the recovery session and updates the password via Supabase Auth.
 */
export const ResetPasswordPage: React.FC<ResetPasswordPageProps> = ({
  onSuccessRedirect,
}) => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [readyForReset, setReadyForReset] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const navigateToLogin = () => {
    if (onSuccessRedirect) {
      onSuccessRedirect();
    } else {
      window.location.assign("/");
    }
  };

  useEffect(() => {
    let active = true;

    const inspectRecoveryState = async () => {
      try {
        const hashParams = new URLSearchParams(
          window.location.hash.replace(/^#/, "")
        );
        const queryParams = new URLSearchParams(window.location.search);
        const typeParam = hashParams.get("type") || queryParams.get("type");
        const codeParam = queryParams.get("code");

        if (codeParam) {
          const { error } = await supabase.auth.exchangeCodeForSession(codeParam);
          if (error && active) {
            setErrorMessage(
              "This password reset link is invalid or has expired. Request a new reset link from the login page."
            );
          }
        }

        const { data } = await supabase.auth.getSession();
        if (active) {
          if (data.session || typeParam === "recovery") {
            setReadyForReset(true);
          } else {
            setErrorMessage(
              "No active recovery session was found. Please open the password reset link from your email or request a new one."
            );
          }
        }
      } catch {
        if (active) {
          setErrorMessage("Unable to verify password recovery session.");
        }
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    };

    inspectRecoveryState();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event: AuthChangeEvent, session: Session | null) => {
        if (!active) return;
        if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
          setErrorMessage(null);
          setReadyForReset(true);
          setCheckingSession(false);
        }
      }
    );

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (password.length < 8) {
      setErrorMessage("New password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Password and confirmation password do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setErrorMessage(error.message || "Failed to update password.");
      } else {
        setSuccessMessage(
          "Your password has been updated successfully. Redirecting to sign in..."
        );
        setPassword("");
        setConfirmPassword("");

        setTimeout(() => {
          navigateToLogin();
        }, 1800);
      }
    } catch {
      setErrorMessage("Network error while updating your password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#05070c] px-4 py-10 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-[#0b0f17] p-7 shadow-[0_0_50px_rgba(34,211,238,0.14)]">
        <div className="mb-6">
          <p className="text-xs font-semibold tracking-widest text-cyan-400 uppercase">
            RK &amp; SONS PAYROLL • SECURITY
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-white">
            Set New Password
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Choose a strong new password for your payroll portal account.
          </p>
        </div>

        {checkingSession ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-300">
            Verifying your recovery link...
          </div>
        ) : (
          <form onSubmit={handleUpdatePassword} className="space-y-4">
            <div>
              <label
                htmlFor="new-password"
                className="mb-1.5 block text-xs font-medium tracking-wider text-slate-300 uppercase"
              >
                New Password
              </label>
              <input
                id="new-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-xl border border-slate-700 bg-[#06080d] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="mb-1.5 block text-xs font-medium tracking-wider text-slate-300 uppercase"
              >
                Confirm New Password
              </label>
              <input
                id="confirm-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full rounded-xl border border-slate-700 bg-[#06080d] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400">
              <label className="flex cursor-pointer items-center gap-2 select-none">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-400 focus:ring-cyan-400"
                />
                <span>Show passwords</span>
              </label>
            </div>

            {errorMessage && (
              <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-sm text-red-200">
                {errorMessage}
              </div>
            )}

            {successMessage && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/35 px-3.5 py-2.5 text-sm text-emerald-200">
                {successMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !readyForReset}
              className="w-full rounded-xl bg-gradient-to-r from-cyan-400 to-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-[0_0_24px_rgba(34,211,238,0.3)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Updating Password..." : "Update Password"}
            </button>

            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={navigateToLogin}
                className="text-xs font-medium text-cyan-400 transition hover:text-cyan-300"
              >
                Return to Sign In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default ResetPasswordPage;