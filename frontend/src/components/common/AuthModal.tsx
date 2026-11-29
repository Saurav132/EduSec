import React, { useState } from 'react';
import { KeyRound, ShieldAlert, CheckCircle2, Lock, Unlock, X } from 'lucide-react';
import { apiClient } from '../../api/client';
import { getAdminKey, setAdminKey } from '../../api/config';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  requiredAction?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  requiredAction,
}) => {
  const currentKey = getAdminKey();
  const [keyInput, setKeyInput] = useState<string>(currentKey || '');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) {
      setErrorMessage('Please enter an administrator or analyst key.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await apiClient.verifyAuth(keyInput.trim());
      if (res.authenticated) {
        setAdminKey(keyInput.trim());
        setSuccessMessage(`Authenticated successfully as ${res.role || 'administrator'}.`);
        setTimeout(() => {
          if (onSuccess) onSuccess();
          onClose();
        }, 800);
      } else {
        setErrorMessage(res.message || 'Invalid administrator key.');
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message || 'Authentication request failed.';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = () => {
    setAdminKey(null);
    setKeyInput('');
    setSuccessMessage('Logged out. Operational permissions reverted to read-only.');
    setTimeout(() => {
      onClose();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900">SOC Analyst Authentication</h2>
              <p className="text-xs text-zinc-500">EduSec Role-Based Access Control</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {requiredAction && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <span className="font-semibold">Authentication Required:</span>{' '}
              {requiredAction} is restricted to authorized operators.
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>{errorMessage}</div>
          </div>
        )}

        {successMessage && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <div>{successMessage}</div>
          </div>
        )}

        <form onSubmit={handleVerify} className="mt-5 space-y-4">
          <div>
            <label htmlFor="adminKey" className="block text-xs font-medium text-zinc-700">
              Admin / Analyst Access Key
            </label>
            <input
              id="adminKey"
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Enter EDUSEC_AUTH_ADMIN_KEY..."
              className="mt-1.5 w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-hidden"
              autoFocus
            />
            <p className="mt-1.5 text-[11px] text-zinc-500">
              In production, this token is configured via <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[10px]">EDUSEC_AUTH_ADMIN_KEY</code> on Weeny Cloud.
            </p>
          </div>

          <div className="flex items-center justify-between pt-2">
            {currentKey ? (
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
              >
                Log Out
              </button>
            ) : (
              <span />
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-zinc-800 disabled:opacity-50"
              >
                <Unlock className="h-3.5 w-3.5" />
                {submitting ? 'Verifying...' : 'Unlock Analyst Mode'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
