/**
 * JsonlFileLoader — drag-and-drop loader for swarm-produced
 * `<gameId>.jsonl` event-log files.
 *
 * Accepts a file via drag-drop OR file picker, parses and validates it
 * line by line with `loadReplayLibraryNdjson`, and promotes the resulting
 * `readonly IGameEvent[]` to the host page via
 * `onEventsLoaded(events, filename)`. Per-line errors surface in the
 * UI; on ANY error, no events are promoted.
 *
 * The loader is purely client-side — no network calls, no server-side
 * upload. The file's bytes are processed in-browser via `FileReader`.
 */

import React, { useCallback, useRef, useState } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import {
  BattleAction,
  BattleSection,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { AppIcon } from '@/components/ui/AppIcon';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { plural } from '@/utils/formatting/plural';

// =============================================================================
// Public types
// =============================================================================

/**
 * Per-line parse / validation error reported to the user when a file
 * cannot be promoted. `line` is 1-indexed to match the user's editor
 * conventions.
 */
export interface JsonlLineError {
  readonly line: number;
  /**
   * The typed block reason from the load pipeline (adapter attribution
   * code or quarantine reason), with the event type when known.
   */
  readonly error: string;
}

export interface JsonlFileLoaderProps {
  /**
   * Called when a file successfully parses and every line validates.
   * The host page promotes the events as the new replay source.
   */
  readonly onEventsLoaded: (
    events: readonly IGameEvent[],
    filename: string,
  ) => void;
  /** Called when the user clicks the "clear upload" affordance. */
  readonly onClearUpload: () => void;
  /** When set, indicates uploaded events are currently active. */
  readonly uploadedFilename?: string | null;
  /** Status prefix shown before the active replay source name. */
  readonly loadedLabel?: string;
  /** When the header already names this recording, keep only its counts. */
  readonly nameInHeader?: boolean;
  /** Button text for clearing the active replay source. */
  readonly clearLabel?: string;
  /** Accessible label for clearing the active replay source. */
  readonly clearAriaLabel?: string;
  /** Total event count of the currently-loaded file (for the status pill). */
  readonly eventCount?: number;
  /** Min turn from the loaded file (for the status pill). */
  readonly minTurn?: number;
  /** Max turn from the loaded file (for the status pill). */
  readonly maxTurn?: number;
}

// =============================================================================
// Pure parse helper (exported for unit tests)
// =============================================================================

/**
 * Parse a UTF-8 NDJSON string into either a list of events OR a list
 * of per-line errors. Empty lines are tolerated (the runner does NOT
 * write a trailing newline, but we tolerate it). Any single error in
 * the file means no events are returned: promotion is all-or-nothing
 * so the user knows exactly what to fix.
 */
export function parseNdjsonEvents(
  contents: string,
):
  | { readonly ok: true; readonly events: readonly IGameEvent[] }
  | { readonly ok: false; readonly errors: readonly JsonlLineError[] } {
  // The drop zone uses the SAME pipeline as the API read - legacy adapter byte
  // binding, composed baseline schemas, provenance, census projector -
  // all-or-nothing with typed per-line reasons.
  const result = loadReplayLibraryNdjson(contents, 'uploaded-file');
  if (result.kind === 'loaded') {
    return { ok: true, events: result.events };
  }
  return {
    ok: false,
    errors: result.blockedLines.map((blocked) => ({
      line: blocked.line,
      error:
        blocked.eventType === null
          ? blocked.reason
          : `${blocked.reason} (${blocked.eventType})`,
    })),
  };
}

// =============================================================================
// Component
// =============================================================================

/**
 * Drop zone + file picker for swarm-produced `.jsonl` event logs.
 *
 * Renders one of three states:
 *   1. Idle — drop zone visible, "or click to browse" affordance.
 *   2. Errors — per-line error list, drop zone re-enabled for retry.
 *   3. Loaded — status pill with filename + event count + turn range,
 *      "clear upload" button.
 */
export function JsonlFileLoader({
  onEventsLoaded,
  onClearUpload,
  uploadedFilename,
  loadedLabel = 'Loaded',
  nameInHeader = false,
  clearLabel = 'Clear Upload',
  clearAriaLabel = 'Clear Uploaded File',
  eventCount,
  minTurn,
  maxTurn,
}: JsonlFileLoaderProps): React.ReactElement {
  const [errors, setErrors] = useState<readonly JsonlLineError[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Process a single picked / dropped file. Reads as text, runs the
  // parse pipeline, and either promotes events or surfaces errors.
  const handleFile = useCallback(
    (file: File) => {
      // Reset previous error state before this attempt.
      setErrors([]);

      const reader = new FileReader();
      reader.addEventListener('load', () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const result = parseNdjsonEvents(text);
        if (result.ok) {
          onEventsLoaded(result.events, file.name);
        } else {
          setErrors(result.errors);
        }
      });
      reader.addEventListener('error', () => {
        // FileReader errors are rare (browser-level read failures);
        // surface a single line-0 error so the user still sees feedback.
        setErrors([{ line: 0, error: 'file could not be read' }]);
      });
      reader.readAsText(file, 'utf-8');
    },
    [onEventsLoaded],
  );

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const file = event.dataTransfer.files?.[0];
      if (file !== undefined) {
        handleFile(file);
      }
    },
    [handleFile],
  );

  const handleDragOver = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragging(true);
    },
    [],
  );

  const handleDragLeave = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handlePickClick = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const handleFileInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file !== undefined) {
        handleFile(file);
      }
      // Reset the input so picking the same file twice still triggers
      // a change event.
      event.target.value = '';
    },
    [handleFile],
  );

  const handleClearClick = useCallback(() => {
    setErrors([]);
    onClearUpload();
  }, [onClearUpload]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  // "Loaded" state — collapse the drop zone to a status pill so the
  // page's primary content (hex map + scrubber) keeps maximum vertical
  // real estate.
  if (uploadedFilename !== undefined && uploadedFilename !== null) {
    return (
      <div
        data-testid="jsonl-loader-status"
        className="flex items-center justify-between gap-1"
      >
        <div className="text-text-theme-secondary min-w-0 text-sm">
          <div
            className={nameInHeader ? 'truncate sm:hidden' : 'truncate'}
            title={uploadedFilename}
          >
            <span className="text-text-theme-muted">{loadedLabel}</span>{' '}
            <span className="text-text-theme-primary font-mono">
              {uploadedFilename}
            </span>
          </div>
          <span className="text-text-theme-muted block text-xs">
            {eventCount !== undefined && plural(eventCount, 'event')}
            {typeof minTurn === 'number' && typeof maxTurn === 'number'
              ? `${eventCount === undefined ? 'Turns' : ', turns'} ${minTurn}–${maxTurn}`
              : ''}
          </span>
        </div>
        <BattleAction
          icon="media-eject"
          label={clearAriaLabel}
          title={clearLabel}
          onClick={handleClearClick}
          className="shrink-0 whitespace-nowrap"
          data-testid="jsonl-loader-clear"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        data-testid="jsonl-loader-dropzone"
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={handlePickClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handlePickClick();
          }
        }}
        className={`flex min-h-11 cursor-pointer items-center gap-2 text-sm ${isDragging ? 'text-accent' : ''}`}
        title="Drop a .jsonl event-log file or click to browse"
        aria-label="Drop a .jsonl event-log file or click to browse"
      >
        <AppIcon name="upload" size="control" /> <span>.jsonl</span>
        <input
          ref={inputRef}
          type="file"
          accept=".jsonl,application/x-ndjson,application/json,text/plain"
          onChange={handleFileInputChange}
          className="hidden"
          data-testid="jsonl-loader-file-input"
        />
      </div>

      {errors.length > 0 && (
        <BattleSection
          role="alert"
          data-testid="jsonl-loader-errors"
          className="max-h-40 overflow-y-auto"
        >
          <p>{`File rejected (${errors.length} error${errors.length === 1 ? '' : 's'}). No events were loaded.`}</p>
          <ul className="list-inside list-disc space-y-0.5 font-mono text-xs">
            {errors.slice(0, 20).map((err) => (
              <li key={err.line}>
                line {err.line}: {err.error}
              </li>
            ))}
            {errors.length > 20 && (
              <li className="text-text-theme-muted">
                …and {errors.length - 20} more
              </li>
            )}
          </ul>
        </BattleSection>
      )}
    </div>
  );
}
