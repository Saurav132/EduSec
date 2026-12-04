import React, { useState } from 'react';
import {
  MessageSquare,
  Send,
  User,
  Activity,
  AlertCircle,
} from 'lucide-react';

import type { IncidentNote, IncidentTimelineEntry } from '../../types';
import { formatIstDateTime } from '../../utils/dateUtils';

interface IncidentTimelineProps {
  timeline: IncidentTimelineEntry[];
  notes: IncidentNote[];
  onAddNote: (content: string, author: string) => Promise<void>;
  addingNote: boolean;
  draftNoteContent?: string;
  onDraftNoteContentChange?: (content: string) => void;
  layout?: 'tabs' | 'split';
}

export const IncidentTimeline: React.FC<IncidentTimelineProps> = ({
  timeline,
  notes,
  onAddNote,
  addingNote,
  draftNoteContent,
  onDraftNoteContentChange,
  layout = 'tabs',
}) => {
  const [activeTab, setActiveTab] = useState<'timeline' | 'notes'>('timeline');
  const [internalNoteContent, setInternalNoteContent] = useState('');
  const noteContent = draftNoteContent !== undefined ? draftNoteContent : internalNoteContent;
  const setNoteContent = (value: string) => {
    if (onDraftNoteContentChange) {
      onDraftNoteContentChange(value);
    } else {
      setInternalNoteContent(value);
    }
  };
  const [noteAuthor, setNoteAuthor] = useState('Security Analyst');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) {
      setValidationError('Investigation note content cannot be empty.');
      return;
    }
    if (noteContent.trim().length < 4) {
      setValidationError('Note must contain at least 4 characters.');
      return;
    }
    if (!noteAuthor.trim()) {
      setValidationError('Analyst name or identifier is required.');
      return;
    }

    setValidationError(null);
    try {
      await onAddNote(noteContent.trim(), noteAuthor.trim());
      setNoteContent('');
    } catch {
      setValidationError('Failed to post note. Please try again.');
    }
  };

  const timelineContent = (
    <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-[var(--edusec-border)]">
      {timeline.length === 0 ? (
        <p className="text-[14px] text-[var(--edusec-text-secondary)]">
          No timeline activity recorded yet.
        </p>
      ) : (
        timeline.map((entry) => (
          <div key={entry.id} className="relative group">
            {/* Dot */}
            <div className="absolute -left-6 top-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
              <span className="h-2 w-2 rounded-full bg-[var(--edusec-text-primary)]" />
            </div>

            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-[14px] font-medium text-[var(--edusec-text-primary)]">
                  {entry.action}
                </span>
                <span className="font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                  {formatIstDateTime(entry.timestamp)}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[var(--edusec-text-secondary)]">
                <User className="h-3.5 w-3.5" />
                <span>{entry.actor}</span>
              </div>
              {entry.details && (
                <p className="mt-1.5 text-[14px] text-[var(--edusec-text-primary)] bg-[var(--edusec-bg-secondary)] border border-[var(--edusec-border)] rounded-[4px] p-2.5">
                  {entry.details}
                </p>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );

  const notesListContent = (
    <div className="space-y-4">
      {notes.length === 0 ? (
        <div className="rounded-[6px] border border-dashed border-[var(--edusec-border)] p-5 text-center text-[14px] text-[var(--edusec-text-secondary)]">
          No investigation notes added yet. Use the form below to record findings or triage hypotheses.
        </div>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => (
            <div
              key={note.id}
              className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                <div className="flex items-center gap-1.5 font-medium text-[var(--edusec-text-primary)]">
                  <User className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                  <span>{note.author}</span>
                </div>
                <span className="font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                  {formatIstDateTime(note.created_at)}
                </span>
              </div>
              <p className="mt-2 text-[14px] text-[var(--edusec-text-primary)] whitespace-pre-wrap leading-relaxed">
                {note.content}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const addNoteForm = (
    <form onSubmit={handleSubmitNote} className="pt-3 border-t border-[var(--edusec-border)]">
      <h5 className="text-[13px] font-medium text-[var(--edusec-text-secondary)] uppercase tracking-wider mb-2">
        Add Investigation Note
      </h5>

      {validationError && (
        <div className="mb-2 flex items-center gap-1.5 rounded-[4px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-2.5 text-[14px] text-red-800 dark:text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="note-author"
            className="text-[14px] font-medium text-[var(--edusec-text-secondary)] shrink-0"
          >
            Analyst:
          </label>
          <input
            id="note-author"
            type="text"
            value={noteAuthor}
            onChange={(e) => setNoteAuthor(e.target.value)}
            className="h-9 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 text-[14px] text-[var(--edusec-text-primary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
            placeholder="Analyst Name / ID"
            required
          />
        </div>

        <textarea
          rows={3}
          value={noteContent}
          onChange={(e) => {
            setNoteContent(e.target.value);
            if (validationError) setValidationError(null);
          }}
          placeholder="Record evidence analysis, containment steps, or hypothesis..."
          className="w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-2.5 text-[14px] text-[var(--edusec-text-primary)] placeholder:text-[var(--edusec-text-secondary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
        />

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={addingNote || !noteContent.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[var(--edusec-accent)] hover:bg-[var(--edusec-accent-hover)] px-3.5 text-[14px] font-medium text-[var(--edusec-accent-text)] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-4 w-4" />
            <span>{addingNote ? 'Posting...' : 'Post Note'}</span>
          </button>
        </div>
      </div>
    </form>
  );

  if (layout === 'split') {
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Incident Timeline Card */}
        <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--edusec-border)] pb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
              <h4 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-primary)]">
                Incident Timeline
              </h4>
            </div>
            <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2.5 py-0.5 tabular-nums text-[13px] font-medium text-[var(--edusec-text-secondary)]">
              {timeline.length}
            </span>
          </div>
          {timelineContent}
        </div>

        {/* Analyst Notes Card */}
        <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--edusec-border)] pb-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
              <h4 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-primary)]">
                Analyst Notes
              </h4>
            </div>
            <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2.5 py-0.5 tabular-nums text-[13px] font-medium text-[var(--edusec-text-secondary)]">
              {notes.length}
            </span>
          </div>
          {notesListContent}
          {addNoteForm}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Sub-tab toggle */}
      <div className="flex items-center justify-between border-b border-[var(--edusec-border)] pb-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('timeline')}
            className={`flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-[14px] font-medium transition-colors cursor-pointer ${
              activeTab === 'timeline'
                ? 'bg-[var(--edusec-accent)] text-[var(--edusec-accent-text)]'
                : 'text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)]'
            }`}
          >
            <Activity className="h-4 w-4" />
            <span>Activity Trail ({timeline.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('notes')}
            className={`flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-[14px] font-medium transition-colors cursor-pointer ${
              activeTab === 'notes'
                ? 'bg-[var(--edusec-accent)] text-[var(--edusec-accent-text)]'
                : 'text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)]'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Analyst Notes ({notes.length})</span>
          </button>
        </div>
      </div>

      {activeTab === 'timeline' && timelineContent}
      {activeTab === 'notes' && notesListContent}
      {addNoteForm}
    </div>
  );
};
