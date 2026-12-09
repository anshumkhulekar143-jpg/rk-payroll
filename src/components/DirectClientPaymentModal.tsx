import React, { useEffect, useState } from 'react';

export interface RecordedDirectPayment {
  method: 'RAZORPAY' | 'UPI_UTR';
  amount: number;
  referenceId: string;
  paidAt: string;
  payerName?: string;
}

interface DirectClientPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyName: string;
  billingPeriod: string;
  defaultAmount?: number;
  clientEmail?: string;
  clientPhone?: string;
  onPaymentRecorded?: (record: RecordedDirectPayment) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const existing = document.getElementById('razorpay-checkout-js') as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve(Boolean(window.Razorpay));
        return;
      }
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = 'razorpay-checkout-js';
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve(Boolean(window.Razorpay));
    };
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export const DirectClientPaymentModal: React.FC<DirectClientPaymentModalProps> = ({
  isOpen,
  onClose,
  companyName,
  billingPeriod,
  defaultAmount = 5000,
  clientEmail = '',
  clientPhone = '',
  onPaymentRecorded,
}) => {
  const [payTab, setPayTab] = useState<'GATEWAY' | 'UPI_UTR'>('GATEWAY');
  const [amount, setAmount] = useState<number>(defaultAmount);
  const [utrNumber, setUtrNumber] = useState<string>('');
  const [payerName, setPayerName] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setAmount(defaultAmount);
      setErrorMsg('');
      setSuccessMsg('');
      setLoading(false);
    }
  }, [isOpen, defaultAmount]);

  if (!isOpen) return null;

  const razorpayKeyId = (import.meta.env.VITE_RAZORPAY_KEY_ID as string | undefined)?.trim();

  const handleRazorpayCheckout = async () => {
    setErrorMsg('');
    setSuccessMsg('');

    const numericAmount = Number(amount);
    if (!numericAmount || numericAmount <= 0) {
      setErrorMsg('Please enter a valid payment amount greater than ₹0.');
      return;
    }

    if (!razorpayKeyId) {
      setErrorMsg(
        'VITE_RAZORPAY_KEY_ID is not configured in .env. Add your Razorpay Key ID or use "Submit UPI / UTR Ref".'
      );
      return;
    }

    setLoading(true);
    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      setLoading(false);
      setErrorMsg('Could not load Razorpay Checkout. Check your network connection or ad-blocker.');
      return;
    }

    try {
      const options: Record<string, unknown> = {
        key: razorpayKeyId,
        amount: Math.round(numericAmount * 100),
        currency: 'INR',
        name: companyName,
        description: `Direct Settlement — ${billingPeriod}`,
        prefill: {
          name: payerName.trim() || companyName,
          email: clientEmail,
          contact: clientPhone,
        },
        theme: {
          color: '#2563eb',
        },
        handler: (response: { razorpay_payment_id?: string }) => {
          const refId = response.razorpay_payment_id || `RZP_${Date.now()}`;
          const paidAt = new Date().toLocaleString('en-IN');
          setSuccessMsg(`Payment completed! Reference ID: ${refId}`);
          onPaymentRecorded?.({
            method: 'RAZORPAY',
            amount: numericAmount,
            referenceId: refId,
            paidAt,
            payerName: payerName.trim() || undefined,
          });
          setLoading(false);
        },
        modal: {
          ondismiss: () => {
            setLoading(false);
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err) {
      setLoading(false);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to launch Razorpay Checkout.');
    }
  };

  const handleSubmitUtr = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const numericAmount = Number(amount);
    const cleanUtr = utrNumber.trim().toUpperCase();

    if (!numericAmount || numericAmount <= 0) {
      setErrorMsg('Please enter a valid amount greater than ₹0.');
      return;
    }
    if (cleanUtr.length < 6) {
      setErrorMsg('Please enter a valid UPI / Bank Transaction UTR reference number (min 6 characters).');
      return;
    }

    const paidAt = new Date().toLocaleString('en-IN');
    setSuccessMsg(`Payment logged under UTR ${cleanUtr} for ₹${numericAmount.toLocaleString('en-IN')}.`);
    onPaymentRecorded?.({
      method: 'UPI_UTR',
      amount: numericAmount,
      referenceId: cleanUtr,
      paidAt,
      payerName: payerName.trim() || undefined,
    });
    setUtrNumber('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-400">
              Direct Website Payment
            </div>
            <h2 className="text-base font-bold">
              {companyName} • {billingPeriod}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          {/* Method Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setPayTab('GATEWAY');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
                payTab === 'GATEWAY'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pay Online (UPI / Netbanking)
            </button>
            <button
              type="button"
              onClick={() => {
                setPayTab('UPI_UTR');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
                payTab === 'UPI_UTR'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Submit UPI / UTR Ref
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
              {successMsg}
            </div>
          )}

          {/* Amount & Payer Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Amount (INR ₹)</label>
              <input
                type="number"
                min={1}
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 focus:border-blue-600 px-3 py-2 text-sm font-bold text-slate-900 outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payer Name</label>
              <input
                type="text"
                placeholder="Authorized signatory / client"
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs text-slate-900 outline-none"
              />
            </div>
          </div>

          {payTab === 'GATEWAY' ? (
            <div className="space-y-3 pt-1">
              <p className="text-slate-500 leading-relaxed">
                Complete payment directly in the browser via UPI, Netbanking, or Card without manual NEFT file uploads.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleRazorpayCheckout}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-sm shadow-sm cursor-pointer"
              >
                {loading
                  ? 'Opening Checkout...'
                  : `Pay ₹${Number(amount || 0).toLocaleString('en-IN')} Directly`}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitUtr} className="space-y-3 pt-1">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">UPI Ref / Transaction UTR</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 634412345678"
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs font-mono text-slate-900 outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm cursor-pointer"
              >
                Record Direct Payment
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};