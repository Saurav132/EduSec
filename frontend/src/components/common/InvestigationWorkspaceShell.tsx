import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';

interface InvestigationWorkspaceShellProps {
  ariaLabel: string;
  backLabel: string;
  title: string;
  headerMeta?: React.ReactNode;
  headerActions?: React.ReactNode;
  onClose: () => void;
  showCloseIcon?: boolean;
  closeOnEscape?: boolean;
  children: React.ReactNode;
}

/**
 * Unified full-viewport investigation shell rendered via a document.body portal in browsers
 * (and inline during SSR tests). Eliminates parent layout constraints, sidebar offsets, and
 * underlying dashboard bleed while providing an independent vertical scroll container.
 */
export const InvestigationWorkspaceShell: React.FC<InvestigationWorkspaceShellProps> = ({
  ariaLabel,
  backLabel,
  title,
  headerMeta,
  headerActions,
  onClose,
  showCloseIcon = false,
  closeOnEscape = true,
  children,
}) => {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (closeOnEscape && e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, closeOnEscape]);

  const content = (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[var(--edusec-bg-main)] text-[var(--edusec-text-primary)] antialiased"
      role="region"
      aria-label={ariaLabel}
    >
      {/* Sticky Investigation Header */}
      <header className="sticky top-0 z-20 shrink-0 border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
        <div className="mx-auto w-full max-w-[1440px] px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
            {/* Left: Back Navigation + Identity Metadata + Heading */}
            <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 w-fit shrink-0 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
                <span>{backLabel}</span>
              </button>

              <div className="hidden h-7 w-px bg-[var(--edusec-border)] sm:block" aria-hidden="true" />

              <div className="min-w-0 flex-1">
                {headerMeta && (
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--edusec-text-secondary)]">
                    {headerMeta}
                  </div>
                )}
                <h1 className="mt-1 text-[22px] sm:text-[26px] font-medium tracking-tight text-[var(--edusec-text-primary)] leading-[1.25] break-words">
                  {title}
                </h1>
              </div>
            </div>

            {/* Right: Mode Toggle / Actions */}
            {(headerActions || showCloseIcon) && (
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                {headerActions}
                {showCloseIcon && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] transition-colors cursor-pointer"
                    aria-label="Close investigation workspace"
                    title="Close investigation workspace (Esc)"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Independent Vertical Scroll Container */}
      <main className="flex-1 overflow-y-auto bg-[var(--edusec-bg-main)]">
        <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </div>
      </main>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }

  return content;
};
