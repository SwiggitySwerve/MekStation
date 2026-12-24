/**
 * ExportButton Component
 * Dropdown button for exporting events in various formats.
 */

import React, { useState, useRef, useCallback, useEffect } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { type IBaseEvent } from '@/types/events';
import { logger } from '@/utils/logger';

// =============================================================================
// Constants
// =============================================================================

const COPY_FEEDBACK_DURATION_MS = 2000;

// =============================================================================
// Types
// =============================================================================

export interface ExportButtonProps {
  /** How many events an export holds */
  count: number;
  /** Reads the events when the player exports them */
  readEvents: () => readonly IBaseEvent[];
  /** Optional filename prefix */
  filename?: string;
  /** Optional additional class names */
  className?: string;
}

// =============================================================================
// Export Functions
// =============================================================================

function generateFilename(prefix: string, extension: string): string {
  const date = new Date().toISOString().split('T')[0];
  return `${prefix}-${date}.${extension}`;
}

function downloadFile(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function eventsToJson(events: readonly IBaseEvent[]): string {
  return JSON.stringify(events, null, 2);
}

function eventsToCsv(events: readonly IBaseEvent[]): string {
  if (events.length === 0) return '';

  // Define CSV columns
  const headers = [
    'id',
    'sequence',
    'timestamp',
    'category',
    'type',
    'context.campaignId',
    'context.gameId',
    'context.pilotId',
    'context.unitId',
    'causedBy.eventId',
    'causedBy.relationship',
    'payload',
  ];

  // Build rows
  const rows = events.map((event) => {
    const values = [
      event.id,
      event.sequence.toString(),
      event.timestamp,
      event.category,
      event.type,
      event.context?.campaignId || '',
      event.context?.gameId || '',
      event.context?.pilotId || '',
      event.context?.unitId || '',
      event.causedBy?.eventId || '',
      event.causedBy?.relationship || '',
      JSON.stringify(event.payload),
    ];

    // Escape CSV values
    return values
      .map((v) => {
        const str = String(v);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      })
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

// =============================================================================
// Component
// =============================================================================

export function ExportButton({
  count,
  readEvents,
  filename = 'events-export',
  className = '',
}: ExportButtonProps): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const isDisabled = count === 0;

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Reset copied state after delay
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(
        () => setCopied(false),
        COPY_FEEDBACK_DURATION_MS,
      );
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [copied]);

  // Toggle dropdown
  const handleToggle = useCallback(() => {
    if (!isDisabled) {
      setIsOpen((prev) => !prev);
    }
  }, [isDisabled]);

  // Export as JSON
  const handleExportJson = useCallback(() => {
    const json = eventsToJson(readEvents());
    downloadFile(json, generateFilename(filename, 'json'), 'application/json');
    setIsOpen(false);
  }, [readEvents, filename]);

  // Export as CSV
  const handleExportCsv = useCallback(() => {
    const csv = eventsToCsv(readEvents());
    downloadFile(csv, generateFilename(filename, 'csv'), 'text/csv');
    setIsOpen(false);
  }, [readEvents, filename]);

  // Copy to clipboard
  const handleCopyToClipboard = useCallback(async () => {
    try {
      const json = eventsToJson(readEvents());
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setIsOpen(false);
    } catch (err) {
      logger.error('Failed to copy to clipboard:', err);
    }
  }, [readEvents]);

  return (
    <div className={`relative inline-block ${className}`}>
      {/* Trigger Button */}
      <button
        ref={buttonRef}
        onClick={handleToggle}
        disabled={isDisabled}
        className={`bg-surface-raised hover:bg-border-theme border-border-theme inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium text-slate-300 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${isOpen ? 'ring-accent/30 ring-2' : ''} `}
      >
        <AppIcon name="download" size="inline" />
        Export ({count})
        <AppIcon name="chevron-down" size="inline" />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div
          ref={dropdownRef}
          className="bg-surface-raised/95 border-border-theme animate-in fade-in slide-in-from-top-2 absolute top-full right-0 z-50 mt-2 min-w-[200px] rounded-lg border py-1 shadow-xl backdrop-blur-md duration-150"
        >
          {/* JSON Export */}
          <button
            onClick={handleExportJson}
            className="text-text-theme-secondary hover:bg-surface-base/60 hover:text-text-theme-primary flex w-full items-center gap-3 px-4 py-2.5 text-sm transition-colors duration-100"
          >
            <AppIcon name="document" size="inline" />
            <span className="flex-1 text-left">Export as JSON</span>
          </button>

          {/* CSV Export */}
          <button
            onClick={handleExportCsv}
            className="text-text-theme-secondary hover:bg-surface-base/60 hover:text-text-theme-primary flex w-full items-center gap-3 px-4 py-2.5 text-sm transition-colors duration-100"
          >
            <AppIcon name="table" size="inline" />
            <span className="flex-1 text-left">Export as CSV</span>
          </button>

          {/* Divider */}
          <div className="border-border-theme-subtle my-1 border-t" />

          {/* Copy to Clipboard */}
          <button
            onClick={handleCopyToClipboard}
            className="text-text-theme-secondary hover:bg-surface-base/60 hover:text-text-theme-primary flex w-full items-center gap-3 px-4 py-2.5 text-sm transition-colors duration-100"
          >
            {copied ? (
              <>
                <AppIcon name="check" size="inline" />
                <span className="flex-1 text-left text-emerald-400">
                  Copied!
                </span>
              </>
            ) : (
              <>
                <AppIcon name="copy" size="inline" />
                <span className="flex-1 text-left">Copy to Clipboard</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
