import React, { useState } from 'react';
import { AlertCircle, Lock, Shield } from 'lucide-react';

interface LoginViewProps {
  onLogin: (username: string, password: string) => Promise<void>;
  initialMessage?: string | null;
}

export const LoginView: React.FC<LoginViewProps> = ({ onLogin, initialMessage }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialMessage || null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const submittedPassword = password;
    setPassword('');

    if (!username.trim() || !submittedPassword) {
      setError('Please enter both username and password.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await onLogin(username.trim(), submittedPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid username or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAFAF8] px-4 py-12 text-[#18181B] antialiased">
      <div className="w-full max-w-md rounded-xl border border-[#E4E4E7] bg-white p-7 shadow-sm">
        <div className="flex items-center gap-3 border-b border-[#E4E4E7] pb-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FACC15] text-[#18181B] shadow-xs">
            <Shield className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-mono text-base font-bold tracking-tight text-[#18181B]">EduSec</h1>
              <span className="rounded-sm bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#71717A]">
                SIEM
              </span>
            </div>
            <p className="text-xs text-[#71717A]">Administrator Console Sign-In</p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="admin-username" className="block text-xs font-medium text-[#18181B]">
              Administrator Username
            </label>
            <input
              id="admin-username"
              name="username"
              type="text"
              autoComplete="username"
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={submitting}
              placeholder="Enter administrator username"
              className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-[#18181B] placeholder:text-zinc-400 focus:border-[#EAB308] focus:ring-1 focus:ring-[#EAB308] focus:outline-hidden disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-xs font-medium text-[#18181B]">
              Password
            </label>
            <input
              id="admin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              placeholder="Enter password"
              className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-[#18181B] placeholder:text-zinc-400 focus:border-[#EAB308] focus:ring-1 focus:ring-[#EAB308] focus:outline-hidden disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#EAB308] bg-[#FACC15] px-4 py-2.5 text-xs font-semibold text-[#18181B] shadow-xs transition hover:bg-[#EAB308] focus:ring-2 focus:ring-[#EAB308] focus:ring-offset-1 focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
          </button>
        </form>

        <p className="mt-5 border-t border-zinc-100 pt-4 text-center text-[11px] text-[#71717A]">
          Authorized administrator access only. Sessions are protected with HttpOnly cookies and CSRF tokens.
        </p>
      </div>
    </div>
  );
};
