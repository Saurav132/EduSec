import React, { useState } from 'react';
import { LogOut, Menu, Moon, Shield, Sun, X } from 'lucide-react';
import type { HealthResponse, NavigationTab } from '../../types';
import { API_BASE_URL } from '../../api/config';
import { useTheme } from '../../context/useTheme';

interface HeaderProps {
  currentTab?: NavigationTab;
  onTabChange?: (tab: NavigationTab) => void;
  health: HealthResponse | null;
  backendOnline?: boolean;
  alertsCount?: number;
  incidentsCount?: number;
  username?: string | null;
  onLogout: () => Promise<void> | void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab = 'overview',
  onTabChange,
  health,
  backendOnline,
  alertsCount = 0,
  incidentsCount = 0,
  username,
  onLogout,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const isHealthy = health ? health.status === 'healthy' && health.database?.ready === true : Boolean(backendOnline);

  const navItems: { id: NavigationTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'events', label: 'Security Events' },
    { id: 'alerts', label: 'Alerts', count: alertsCount > 0 ? alertsCount : undefined },
    { id: 'incidents', label: 'Incidents', count: incidentsCount > 0 ? incidentsCount : undefined },
  ];

  const handleSelectTab = (tab: NavigationTab) => {
    setMobileMenuOpen(false);
    if (onTabChange) {
      onTabChange(tab);
    }
  };

  const handleLogoutClick = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  const connectivityTooltip =
    health?.database?.details
      ? `${health.database.details} (${API_BASE_URL})`
      : isHealthy
        ? `Backend healthy (${API_BASE_URL})`
        : `Backend unreachable (${API_BASE_URL})`;

  return (
    <header className="sticky top-0 z-30 w-full border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
      <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: Brand Logo + Wordmark (20px) */}
        <div className="flex items-center gap-8">
          <button
            type="button"
            onClick={() => handleSelectTab('overview')}
            className="flex items-center gap-2.5 text-left text-[var(--edusec-text-primary)] focus:outline-hidden cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[var(--edusec-text-primary)]">
              <Shield className="h-4 w-4 stroke-[2]" />
            </span>
            <span className="text-[20px] font-semibold tracking-tight text-[var(--edusec-text-primary)]">
              EduSec
            </span>
          </button>

          {/* Middle: Horizontal Underline Navigation (15px) */}
          <nav aria-label="Primary" className="hidden h-14 items-stretch gap-7 md:flex">
            {navItems.map((item) => {
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex items-center gap-1.5 border-b-2 px-0.5 text-[15px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--edusec-text-primary)] text-[var(--edusec-text-primary)]'
                      : 'border-transparent text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span className="text-[13px] font-normal text-[var(--edusec-text-secondary)] tabular-nums">
                      ({item.count})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right: Connectivity + Theme Toggle + Admin Profile + Logout */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {/* Connectivity Indicator */}
          <div
            className="hidden sm:flex items-center gap-2 text-[14px] text-[var(--edusec-text-secondary)] pr-1"
            title={connectivityTooltip}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isHealthy ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-red-600 dark:bg-red-500'
              }`}
              aria-hidden="true"
            />
            <span className="font-medium text-[var(--edusec-text-primary)]">
              {isHealthy ? 'Connected' : 'Degraded'}
            </span>
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-9 w-9 items-center justify-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] transition-colors cursor-pointer"
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Administrator Profile */}
          {username && (
            <div
              className="hidden sm:flex items-center border-l border-[var(--edusec-border)] pl-3 text-[14px]"
              title={`Signed in as administrator ${username}`}
            >
              <span className="font-medium text-[var(--edusec-text-primary)] max-w-[120px] truncate">
                {username}
              </span>
            </div>
          )}

          {/* Logout */}
          <button
            type="button"
            onClick={handleLogoutClick}
            disabled={loggingOut}
            className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors disabled:opacity-50 cursor-pointer"
            title="Sign out and revoke session"
            aria-label="Sign Out"
          >
            <LogOut className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
            <span>{loggingOut ? 'Signing out...' : 'Sign Out'}</span>
          </button>

          {/* Mobile Hamburger Menu Button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="flex h-9 w-9 items-center justify-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] md:hidden cursor-pointer"
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="border-t border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-4 py-3 md:hidden">
          <nav aria-label="Mobile Navigation" className="flex flex-col space-y-1">
            {navItems.map((item) => {
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center justify-between border-l-2 px-3 py-2.5 text-left text-[15px] font-medium transition-colors ${
                    active
                      ? 'border-[var(--edusec-text-primary)] bg-[var(--edusec-bg-secondary)] text-[var(--edusec-text-primary)]'
                      : 'border-transparent text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span className="text-[13px] text-[var(--edusec-text-secondary)] tabular-nums">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--edusec-border)] pt-3">
            <div className="flex items-center gap-2 text-[14px]">
              <span
                className={`h-2 w-2 rounded-full ${
                  isHealthy ? 'bg-emerald-600' : 'bg-red-600'
                }`}
              />
              <span className="text-[var(--edusec-text-secondary)]">
                {isHealthy ? 'Connected' : 'Degraded'}
              </span>
              {username && (
                <span className="font-medium text-[var(--edusec-text-primary)]">
                  · {username}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleLogoutClick}
              disabled={loggingOut}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] disabled:opacity-50"
            >
              <LogOut className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
              <span>{loggingOut ? 'Signing out...' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
