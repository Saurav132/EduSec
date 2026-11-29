import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Terminal,
  AlertTriangle,
  FolderKanban,
  Shield,
  Radio,
  Lock,
  KeyRound,
  X,
} from 'lucide-react';
import type { NavigationTab } from '../../types';
import { API_BASE_URL, getAdminKey } from '../../api/config';

interface SidebarProps {
  currentTab: NavigationTab;
  onTabChange: (tab: NavigationTab) => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
  backendOnline: boolean;
  alertsCount?: number;
  incidentsCount?: number;
  onOpenAuthModal?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onTabChange,
  mobileOpen,
  onMobileClose,
  backendOnline,
  alertsCount = 0,
  incidentsCount = 0,
  onOpenAuthModal,
}) => {
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(!!getAdminKey());

  useEffect(() => {
    const handleAuthChange = () => {
      setIsAdminAuthenticated(!!getAdminKey());
    };
    window.addEventListener('edusec-auth-change', handleAuthChange);
    return () => window.removeEventListener('edusec-auth-change', handleAuthChange);
  }, []);

  const displayEndpoint = (() => {
    try {
      const url = new URL(API_BASE_URL);
      return url.host;
    } catch {
      return API_BASE_URL.replace(/^https?:\/\//, '') || '127.0.0.1:8080';
    }
  })();

  const navItems = [
    {
      id: 'overview' as NavigationTab,
      label: 'SOC Overview',
      icon: LayoutDashboard,
      badge: null,
      badgeColor: '',
    },
    {
      id: 'events' as NavigationTab,
      label: 'Security Events',
      icon: Terminal,
      badge: null,
      badgeColor: '',
    },
    {
      id: 'alerts' as NavigationTab,
      label: 'Alerts & Detections',
      icon: AlertTriangle,
      badge: alertsCount > 0 ? String(alertsCount) : null,
      badgeColor: 'bg-red-50 text-red-700 border border-red-200',
    },
    {
      id: 'incidents' as NavigationTab,
      label: 'Incident Response',
      icon: FolderKanban,
      badge: incidentsCount > 0 ? String(incidentsCount) : 'Active',
      badgeColor: 'bg-amber-50 text-amber-800 border border-amber-200',
    },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          onClick={onMobileClose}
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs lg:hidden"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#E4E4E7] bg-white transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0 shadow-xl' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-16 items-center justify-between border-b border-[#E4E4E7] px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FACC15] text-[#18181B] shadow-xs">
              <Shield className="h-4 w-4 stroke-[2.5]" />
            </div>
            <div>
              <span className="font-mono text-sm font-bold tracking-tight text-[#18181B]">
                EduSec
              </span>
              <span className="ml-1.5 rounded-sm bg-zinc-100 px-1.5 py-0.5 text-[9px] font-semibold text-[#71717A]">
                SIEM
              </span>
            </div>
          </div>
          <button
            onClick={onMobileClose}
            className="rounded-lg p-1 text-[#71717A] hover:bg-zinc-100 hover:text-[#18181B] lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Institution Scope Subheading */}
        <div className="border-b border-[#E4E4E7] bg-zinc-50/50 px-5 py-2.5">
          <p className="text-[10px] font-medium tracking-wider text-[#71717A] uppercase">
            Campus Cyber Defense
          </p>
          <p className="truncate text-xs font-semibold text-[#18181B]">
            SOC Telemetry Center
          </p>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onTabChange(item.id);
                  onMobileClose();
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition ${
                  active
                    ? 'border-l-4 border-l-[#EAB308] bg-zinc-100 font-semibold text-[#18181B]'
                    : 'border-l-4 border-l-transparent text-[#71717A] hover:bg-zinc-50 hover:text-[#18181B]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${
                      active ? 'text-[#A16207]' : 'text-[#71717A]'
                    }`}
                  />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.badgeColor}`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Access Control & Operational Role */}
        <div className="border-t border-[#E4E4E7] bg-zinc-50/70 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
              Access Mode
            </span>
            {onOpenAuthModal && (
              <button
                onClick={onOpenAuthModal}
                className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium transition cursor-pointer ${
                  isAdminAuthenticated
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
                title="Manage SOC analyst authorization key"
              >
                {isAdminAuthenticated ? (
                  <>
                    <KeyRound className="h-3 w-3 text-emerald-600" />
                    <span>Analyst Mode</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3 text-amber-600" />
                    <span>Demo (Read-Only)</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Telemetry Status Footer */}
        <div className="border-t border-[#E4E4E7] bg-white p-3.5">
          <div className="flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-zinc-50 p-2.5">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                {backendOnline && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                    backendOnline ? 'bg-emerald-600' : 'bg-red-600'
                  }`}
                />
              </span>
              <div>
                <p className="text-[11px] font-medium text-[#18181B]">
                  {backendOnline ? 'SIEM Engine Online' : 'Backend Offline'}
                </p>
                <p className="text-[10px] text-[#71717A] truncate max-w-[130px]" title={displayEndpoint}>
                  {displayEndpoint}
                </p>
              </div>
            </div>
            <Radio className={`h-4 w-4 ${backendOnline ? 'text-emerald-600' : 'text-red-600'}`} />
          </div>
          <p className="mt-2 text-center text-[10px] text-[#71717A]">EduSec v0.1.0 • Academic SIEM</p>
        </div>
      </aside>
    </>
  );
};
