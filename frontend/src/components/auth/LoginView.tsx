import React, { useState } from 'react';
import { AlertCircle, Lock, Moon, Shield, Sun } from 'lucide-react';
import { useTheme } from '../../context/useTheme';

interface LoginViewProps {
  onLogin: (username: string, password: string) => Promise<void>;
  initialMessage?: string | null;
}

export const LoginView: React.FC<LoginViewProps> = ({ onLogin, initialMessage }) => {
  const { theme, toggleTheme } = useTheme();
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
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--edusec-bg-secondary)] px-4 py-12 text-[var(--edusec-text-primary)] antialiased">
      <div className="mb-4 flex w-full max-w-md justify-end">
        <button
          type="button"
          onClick={toggleTheme}
          className="flex h-9 w-9 items-center justify-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)] transition-colors cursor-pointer"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <div className="w-full max-w-md rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-7">
        <div className="flex items-center gap-3 border-b border-[var(--edusec-border)] pb-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[var(--edusec-text-primary)]">
            <Shield className="h-5 w-5 stroke-[2]" />
          </span>
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight text-[var(--edusec-text-primary)]">
              EduSec
            </h1>
            <p className="text-[14px] text-[var(--edusec-text-secondary)]">
              Administrator Console Sign-In
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-[4px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3.5 text-[14px] text-red-800 dark:text-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="admin-username" className="block text-[14px] font-medium text-[var(--edusec-text-primary)]">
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
              placeholder="admin"
              className="mt-1.5 h-10 w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[15px] text-[var(--edusec-text-primary)] placeholder:text-[var(--edusec-text-secondary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-[14px] font-medium text-[var(--edusec-text-primary)]">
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
              className="mt-1.5 h-10 w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[15px] text-[var(--edusec-text-primary)] placeholder:text-[var(--edusec-text-secondary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--edusec-accent)] px-4 text-[14px] font-medium text-[var(--edusec-accent-text)] transition-colors hover:bg-[var(--edusec-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            <Lock className="h-4 w-4" />
            <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
          </button>
        </form>

        <p className="mt-5 border-t border-[var(--edusec-border)] pt-4 text-center text-[13px] text-[var(--edusec-text-secondary)]">
          Authorized administrator access only. Sessions use HttpOnly cookies and CSRF protection.
        </p>
      </div>
    </div>
  );
};
