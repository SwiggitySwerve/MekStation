/**
 * Preview Toolbar Component
 *
 * Toolbar with paper size, zoom, Print and Download PDF controls for the
 * record sheet preview.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 */

import React, { useCallback, useState } from 'react';

import { usePageMenuCommand } from '@/components/desktop/pageMenuCommands';
import { AppIcon } from '@/components/ui/AppIcon';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { PaperSize } from '@/types/printing';
import { logger } from '@/utils/logger';

import { PAPER_SHORT_LABEL } from './paperSizeLabels';
import { PREVIEW_CONTROL_CLASS } from './previewToolbarStyles';
import { RecordSheetActionError } from './RecordSheetActionError';
import { recordSheetIssue, type IRecordSheetIssue } from './recordSheetIssue';

// =============================================================================
// Types
// =============================================================================

type ToolbarAction = 'print' | 'export';

type PhoneView = 'quick' | 'paper';

interface PreviewToolbarProps {
  exportBlocked?: boolean;
  onUsePublished?: () => void;
  phoneView?: PhoneView;
  onPhoneViewChange?: (view: PhoneView) => void;
  /** Callback to export PDF */
  onExportPDF: () => Promise<void>;
  /** Callback to print */
  onPrint: () => Promise<void>;
  /** Current paper size */
  paperSize: PaperSize;
  /** Callback to change paper size */
  onPaperSizeChange: (size: PaperSize) => void;
  /** Zoom controls shown beside the paper size (owned by the preview frame). */
  zoomControls?: React.ReactNode;
  /** Page count shown after the zoom controls on wider screens, e.g. "1 page". */
  pageCount?: string;
  /**
   * Drawn width of the sheet in px. Wider screens centre the toolbar on the
   * sheet's axis at the sheet's width (at least 48rem), so the toolbar panel
   * and the sheet below share their edges.
   */
  sheetWidth?: number;
  /** CSS class name */
  className?: string;
}

interface ToolbarActionError {
  readonly action: ToolbarAction;
  readonly issue: IRecordSheetIssue;
  readonly scope: object;
}

// =============================================================================
// Component
// =============================================================================

/**
 * Preview Toolbar Component
 *
 * Provides export and print controls for the record sheet.
 */
export function PreviewToolbar({
  onExportPDF,
  onPrint,
  exportBlocked = false,
  onUsePublished,
  paperSize,
  onPaperSizeChange,
  zoomControls,
  pageCount,
  sheetWidth,
  className = '',
  phoneView,
  onPhoneViewChange,
}: PreviewToolbarProps): React.ReactElement {
  const [pendingAction, setPendingAction] = useState<ToolbarAction | null>(
    null,
  );
  const [actionError, setActionError] = useState<ToolbarActionError | null>(
    null,
  );
  const pendingRef = React.useRef(false);
  // A late rejection belongs to the unit, paper and view that started it.
  const scope = React.useMemo(
    () => ({ onExportPDF, onPrint, paperSize, phoneView, exportBlocked }),
    [onExportPDF, onPrint, paperSize, phoneView, exportBlocked],
  );

  const runAction = useCallback(
    async (action: ToolbarAction) => {
      if (pendingRef.current || scope.exportBlocked) return;
      pendingRef.current = true;
      setPendingAction(action);
      setActionError(null);
      try {
        if (action === 'print') {
          await onPrint();
        } else {
          await onExportPDF();
        }
      } catch (error) {
        // This failure is handled inline with Retry. Logging it as an error
        // opens Next's development overlay over that recovery control.
        logger.warn(
          action === 'print' ? 'Error printing:' : 'Error exporting PDF:',
          error,
        );
        setActionError({
          action,
          issue: recordSheetIssue(error, action),
          scope,
        });
      } finally {
        pendingRef.current = false;
        setPendingAction(null);
      }
    },
    [onExportPDF, onPrint, scope],
  );

  const isBusy = pendingAction !== null;
  const isPrinting = pendingAction === 'print';
  const isExporting = pendingAction === 'export';
  usePageMenuCommand('file:print', !isBusy && !exportBlocked, () => {
    void runAction('print');
  });

  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionButton = React.useRef<HTMLButtonElement>(null);
  const id = React.useId();
  const phone = phoneView !== undefined;
  const paper = (
    <div className="flex min-w-0 items-center gap-2">
      <label
        htmlFor={id}
        className="text-text-theme-secondary text-[0.8125rem] font-medium"
      >
        {phone ? 'Size' : 'Paper'}
      </label>
      <select
        id={id}
        aria-label="Paper Size"
        className={`${PREVIEW_CONTROL_CLASS} max-w-full min-w-0 max-sm:!min-h-[44px] max-sm:![background-size:24px] max-sm:![background-position:right_6px_center] max-sm:!py-0 max-sm:!pr-[36px]`}
        value={paperSize}
        onChange={(e) => onPaperSizeChange(e.target.value as PaperSize)}
        disabled={isBusy}
      >
        <option value={PaperSize.LETTER}>
          {phone ? PAPER_SHORT_LABEL[PaperSize.LETTER] : 'Letter (8.5" × 11")'}
        </option>
        <option value={PaperSize.A4}>
          {phone ? PAPER_SHORT_LABEL[PaperSize.A4] : 'A4 (210mm × 297mm)'}
        </option>
      </select>
    </div>
  );
  const published = onUsePublished && (
    <button
      type="button"
      className={PREVIEW_CONTROL_CLASS}
      onClick={onUsePublished}
      disabled={isBusy}
    >
      Use published dots
    </button>
  );
  const print = (
    <button
      type="button"
      className={`${PREVIEW_CONTROL_CLASS} inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap max-sm:!px-2 sm:px-4`}
      onClick={() => {
        void runAction('print');
      }}
      disabled={isBusy || exportBlocked}
      aria-busy={isPrinting}
      title="Print"
    >
      <PrintIcon />
      {isPrinting ? 'Printing...' : 'Print'}
    </button>
  );
  const download = (
    <button
      type="button"
      onClick={() => {
        void runAction('export');
      }}
      disabled={isBusy || exportBlocked}
      aria-busy={isExporting}
      title="Download PDF"
      className="border-border-theme-strong bg-surface-raised text-text-theme-primary hover:bg-border-theme focus-visible:ring-accent inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md border !px-2 !text-[0.8125rem] leading-none font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-70 sm:!px-4"
    >
      <DownloadIcon />
      <span className="max-sm:sr-only">
        {isExporting ? 'Exporting...' : 'Download PDF'}
      </span>
      <span aria-hidden="true" className="sm:hidden">
        {isExporting ? '…' : 'PDF'}
      </span>
    </button>
  );

  return (
    <div
      className={`preview-toolbar border-border-theme-subtle bg-surface-raised/40 flex shrink-0 flex-wrap items-center gap-1 border-b p-2 max-sm:[--spacing:4px] sm:mx-[max(1rem,calc((100%_-_var(--preview-sheet-width))_/_2))] sm:mt-4 sm:mb-3 sm:gap-3 sm:rounded-lg sm:border sm:px-4 sm:py-3 max-sm:[&_button]:!py-0 ${className}`}
      style={
        sheetWidth
          ? ({
              '--preview-sheet-width': `max(${sheetWidth}px, 48rem)`,
            } as React.CSSProperties)
          : undefined
      }
      onKeyDown={(event) => {
        if (phone && optionsOpen && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setOptionsOpen(false);
          optionButton.current?.focus();
        }
      }}
    >
      {phone ? (
        <>
          <div
            role="radiogroup"
            aria-label="Preview mode"
            className="border-border-theme-subtle bg-surface-deep mr-auto flex min-w-0 flex-wrap rounded-md border p-0.5"
          >
            {(['quick', 'paper'] as const).map((view) => (
              <label
                key={view}
                className={`has-[:focus-visible]:outline-accent relative flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded px-2.5 text-[0.8125rem] leading-tight font-medium has-[:focus-visible]:outline-2 ${phoneView === view ? 'bg-surface-raised text-text-theme-primary shadow-sm' : 'text-text-theme-secondary'}`}
              >
                <input
                  type="radio"
                  name={`${id}-mode`}
                  checked={phoneView === view}
                  onChange={() => {
                    setOptionsOpen(false);
                    onPhoneViewChange?.(view);
                  }}
                  className="absolute inset-0 !m-0 !h-full !w-full cursor-pointer opacity-0"
                />
                {view === 'quick' ? 'Quick Sheet' : 'Paper'}
              </label>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {download}
            <button
              ref={optionButton}
              type="button"
              aria-label="Print and paper options"
              title="Print and paper options"
              aria-expanded={optionsOpen}
              aria-controls={optionsOpen ? `${id}-options` : undefined}
              onClick={(event) => {
                // WebKit does not focus a clicked button. Keep Escape within
                // this disclosure even when its opener was tapped.
                event.currentTarget.focus({ preventScroll: true });
                setOptionsOpen((open) => !open);
              }}
              className={`${PREVIEW_CONTROL_CLASS} inline-flex min-w-11 shrink-0 items-center justify-center gap-0.5 !px-1`}
            >
              <PrintIcon />
              <AppIcon name="chevron-down" size="inline" aria-hidden="true" />
            </button>
          </div>
          {optionsOpen && (
            <div
              id={`${id}-options`}
              className="flex min-w-0 basis-full flex-wrap items-center justify-between gap-1 pt-1"
            >
              {paper}
              {published}
              {print}
            </div>
          )}
          {zoomControls && (
            <div className="flex min-w-0 grow basis-[max(168px,7rem)] flex-wrap items-center justify-between gap-2">
              <div className="min-w-[min(100%,max(168px,7rem))] flex-1">
                {zoomControls}
              </div>
              {pageCount && (
                <span className="text-text-theme-secondary px-1 text-[0.8125rem] tabular-nums">
                  {pageCount}
                </span>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {paper}
          {zoomControls}
          {published}
          {pageCount && (
            <p
              data-testid="preview-sheet-caption"
              className="text-text-theme-secondary m-0 hidden text-[0.8125rem] whitespace-nowrap tabular-nums sm:block"
            >
              {pageCount}
            </p>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {print}
            {download}
          </div>
        </>
      )}
      {actionError?.scope === scope && !exportBlocked && (
        <RecordSheetActionError
          issue={actionError.issue}
          retryLabel={
            actionError.action === 'print' ? 'Retry print' : 'Retry PDF export'
          }
          onRetry={() => {
            void runAction(actionError.action);
          }}
        />
      )}
    </div>
  );
}
// =============================================================================
// Icons
// =============================================================================

function PrintIcon(): React.ReactElement {
  return (
    <SvgIcon size="inline" aria-hidden="true">
      <polyline points="6 9 6 2 18 2 18 9" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </SvgIcon>
  );
}

function DownloadIcon(): React.ReactElement {
  return <AppIcon name="download" size="inline" aria-hidden="true" />;
}
