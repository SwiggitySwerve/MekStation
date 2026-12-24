import { useEffect, useRef, useState } from 'react';

import type { IImportResult } from '@/services/core/types';

import { customUnitApiService } from '@/services/units/CustomUnitApiService';

import {
  importFailureMessage,
  isRecord,
  readUnitFile,
  renameImportPayload,
  suggestImportVariant,
  type ImportPayload,
} from './unitImportShared';

export interface BatchLine {
  readonly key: number;
  /** The unit's own name where the file states one, else the file name. */
  readonly name: string;
  /** File name, plus the entry number for a unit inside an array file. */
  readonly source: string;
  readonly status:
    | 'unreadable'
    | 'ready'
    | 'queued'
    | 'importing'
    | 'imported'
    | 'taken'
    | 'failed';
  /** What was last sent, or will be sent first. Absent when unreadable. */
  readonly payload?: ImportPayload;
  readonly message?: string;
  /** The server's free name for a taken line, and the editable field's value. */
  readonly suggestion?: string;
  readonly variant?: string;
  readonly id?: string;
  readonly warnings?: readonly string[];
  readonly constructionWarnings?: readonly string[];
}

type Outcome = Pick<
  BatchLine,
  | 'status'
  | 'message'
  | 'suggestion'
  | 'variant'
  | 'id'
  | 'warnings'
  | 'constructionWarnings'
>;

interface BatchState {
  /** Null until a batch has been read. */
  readonly lines: readonly BatchLine[] | null;
  readonly reading: boolean;
  readonly running: boolean;
}

const IDLE: BatchState = { lines: null, reading: false, running: false };

export interface UnitBatchImport extends BatchState {
  readonly active: boolean;
  readonly started: boolean;
  load(files: readonly File[]): Promise<void>;
  show(results: readonly IImportResult[]): void;
  clear(): void;
  setVariant(key: number, variant: string): void;
  importReady(): Promise<void>;
  retry(key: number): Promise<void>;
  renameLine(key: number): Promise<void>;
  renameAll(): Promise<void>;
}

function lineName(payload: ImportPayload, source: string): string {
  if ('sourceFormat' in payload)
    return payload.variant ? `${source} as ${String(payload.variant)}` : source;
  const unit = isRecord(payload.unit) ? payload.unit : payload;
  if (typeof unit.chassis !== 'string') return source;
  return `${unit.chassis} ${String(unit.variant || unit.model || '')}`.trim();
}

function readLine(
  result: IImportResult,
  source: string,
): Omit<BatchLine, 'key'> {
  if (result.success && isRecord(result.unit))
    return {
      source,
      name: lineName(result.unit, source),
      status: 'ready',
      payload: result.unit,
    };
  return {
    source,
    name: source,
    status: 'unreadable',
    message: result.errors?.join('\n') || 'Could not read unit file',
  };
}

function readEntries(
  results: readonly IImportResult[],
): Omit<BatchLine, 'key'>[] {
  return results.map((result, index) =>
    readLine(result, `${result.filename}, entry ${index + 1}`),
  );
}

/** Read one file into its lines; a file that cannot be read gives one line. */
async function readFileLines(file: File): Promise<Omit<BatchLine, 'key'>[]> {
  try {
    const result = await readUnitFile(file);
    return 'length' in result
      ? readEntries(result)
      : [readLine(result, file.name)];
  } catch (error) {
    const errors = error instanceof Error ? [error.message] : [];
    return [
      readLine({ success: false, filename: file.name, errors }, file.name),
    ];
  }
}

/** Send one unit. The route creates only, so a taken name stores nothing. */
async function sendUnit(payload: ImportPayload): Promise<Outcome> {
  try {
    const result = await customUnitApiService.importUnit(payload);
    if (result.success && result.id)
      return {
        status: 'imported',
        id: result.id,
        warnings: result.warnings,
        constructionWarnings: result.constructionWarnings,
      };
    if (result.requiresRename) {
      const suggestion = await suggestImportVariant(payload, result);
      return {
        status: 'taken',
        message: result.error || 'Unit already exists',
        suggestion,
        variant: suggestion,
      };
    }
    return {
      status: 'failed',
      message: importFailureMessage(result),
      warnings: result.warnings,
    };
  } catch (error) {
    return {
      status: 'failed',
      message:
        error instanceof Error
          ? error.message
          : 'Server unavailable. Try again.',
    };
  }
}

export function canRename(line: BatchLine): boolean {
  return line.status === 'taken' && Boolean(line.variant?.trim());
}

/**
 * The many-unit import. Units are sent one after another. `clear` (and
 * unmounting) stops the run after the unit in flight; `onRunEnd` still
 * receives the ids of everything that run imported.
 */
export function useUnitBatchImport(
  onRunEnd: (ids: readonly string[]) => void,
): UnitBatchImport {
  const [state, setState] = useState<BatchState>(IDLE);
  const snapshot = useRef(state);
  const session = useRef(0);
  const commit = (next: BatchState) => {
    snapshot.current = next;
    setState(next);
  };
  useEffect(
    () => () => {
      session.current += 1;
    },
    [],
  );

  const present = (lines: readonly Omit<BatchLine, 'key'>[]) =>
    commit({
      lines: lines.map((line, key) => ({ ...line, key })),
      reading: false,
      running: false,
    });

  function clear() {
    session.current += 1;
    commit(IDLE);
  }

  async function load(files: readonly File[]) {
    const token = ++session.current;
    commit({ lines: null, reading: true, running: false });
    const lines = await Promise.all(files.map(readFileLines));
    if (token === session.current) present(lines.flat());
  }

  /** Show the entries of one array file that has already been read. */
  function show(results: readonly IImportResult[]) {
    session.current += 1;
    present(readEntries(results));
  }

  function patch(token: number, key: number, change: Partial<BatchLine>) {
    const current = snapshot.current;
    if (token !== session.current || !current.lines) return;
    commit({
      ...current,
      lines: current.lines.map((line) =>
        line.key === key ? { ...line, ...change } : line,
      ),
    });
  }

  /**
   * Send the chosen lines in order. `renaming` sends each under the name in its
   * field. With `acceptSuggestions`, a line whose untouched suggestion was
   * taken by an earlier line is sent once more under the newer suggestion.
   */
  async function run(
    chosen: (line: BatchLine) => boolean,
    renaming = false,
    acceptSuggestions = false,
  ) {
    const { lines, running } = snapshot.current;
    const targets = lines?.filter(chosen) ?? [];
    if (running || !lines || targets.length === 0) return;
    const token = session.current;
    // Synchronous snapshot update closes the double-click window.
    commit({
      ...snapshot.current,
      running: true,
      lines: lines.map((line) =>
        targets.includes(line) ? { ...line, status: 'queued' } : line,
      ),
    });
    const imported: string[] = [];
    for (const line of targets) {
      if (token !== session.current) break;
      if (!line.payload) continue;
      let payload =
        renaming && line.variant
          ? renameImportPayload(line.payload, line.variant)
          : line.payload;
      const send = () => {
        patch(token, line.key, {
          status: 'importing',
          payload,
          name: lineName(payload, line.source),
        });
        return sendUnit(payload);
      };
      let outcome = await send();
      if (
        acceptSuggestions &&
        line.variant === line.suggestion &&
        outcome.status === 'taken' &&
        outcome.suggestion &&
        token === session.current
      ) {
        payload = renameImportPayload(payload, outcome.suggestion);
        outcome = await send();
      }
      if (outcome.id) imported.push(outcome.id);
      patch(token, line.key, { message: undefined, ...outcome });
    }
    if (token === session.current)
      commit({ ...snapshot.current, running: false });
    if (imported.length) onRunEnd(imported);
  }

  const lines = state.lines;
  return {
    ...state,
    /** True while files are being read and while a batch is listed. */
    active: state.reading || lines !== null,
    /** True once anything has been sent; the chosen files are then fixed. */
    started: Boolean(
      lines?.some(
        (line) => line.status !== 'ready' && line.status !== 'unreadable',
      ),
    ),
    load,
    show,
    clear,
    setVariant: (key, variant) => patch(session.current, key, { variant }),
    importReady: () => run((line) => line.status === 'ready'),
    retry: (key) => run((line) => line.key === key && line.status === 'failed'),
    renameLine: (key) =>
      run((line) => line.key === key && canRename(line), true),
    renameAll: () => run(canRename, true, true),
  };
}
