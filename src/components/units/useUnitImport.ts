import { useEffect, useRef, useState } from 'react';

import type { IImportResult } from '@/services/core/types';

import { customUnitApiService } from '@/services/units/CustomUnitApiService';

import {
  importFailureMessage,
  isRecord,
  readUnitFile,
  renameImportPayload,
  suggestImportVariant,
} from './unitImportShared';

type Selection = { filename: string; payload: Record<string, unknown> };
type ImportState =
  | { status: 'idle' | 'reading' }
  | (Selection & { status: 'ready' | 'importing' })
  | (Selection & { status: 'conflict'; message: string; suggestion: string })
  | {
      status: 'error';
      message: string;
      selection?: Selection;
      warnings?: readonly string[];
    }
  | {
      status: 'success';
      id: string;
      warnings?: readonly string[];
      /** Saved with the unit: it imported, but its construction needs review. */
      constructionWarnings?: readonly string[];
    };

interface UnitImportController {
  state: ImportState;
  selectFile(file: File): Promise<void>;
  submit(variant?: string): Promise<void>;
  reset(): void;
}

/**
 * The one-unit import. Request ownership covers file reads, conflict
 * suggestions and POST completions. A file holding an array of units is handed
 * to `onList` and leaves this controller idle.
 */
export function useUnitImport(
  onImported: (id: string) => void,
  onList?: (results: readonly IImportResult[]) => void,
): UnitImportController {
  const [state, setState] = useState<ImportState>({ status: 'idle' });
  const snapshot = useRef(state);
  const request = useRef(0);
  const commit = (next: ImportState) => {
    snapshot.current = next;
    setState(next);
  };
  const reset = () => {
    request.current += 1;
    commit({ status: 'idle' });
  };
  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );

  async function selectFile(file: File) {
    if (
      snapshot.current.status === 'importing' ||
      snapshot.current.status === 'success'
    )
      return;
    const token = ++request.current;
    commit({ status: 'reading' });
    try {
      const result = await readUnitFile(file);
      if (token !== request.current) return;
      if ('length' in result) {
        commit({ status: 'idle' });
        onList?.(result);
        return;
      }
      if (!result.success || !isRecord(result.unit))
        throw new Error(
          result.errors?.join('\n') || 'Could not read unit file',
        );
      commit({ status: 'ready', filename: file.name, payload: result.unit });
    } catch (error) {
      if (token === request.current)
        commit({
          status: 'error',
          message:
            error instanceof Error ? error.message : 'Could not read unit file',
        });
    }
  }

  async function submit(variant?: string) {
    const current = snapshot.current;
    if (
      current.status !== 'ready' &&
      current.status !== 'conflict' &&
      current.status !== 'error'
    )
      return;
    const selection = current.status === 'error' ? current.selection : current;
    if (!selection || (current.status === 'conflict' && !variant?.trim()))
      return;
    let payload = selection.payload;
    if (variant?.trim()) payload = renameImportPayload(payload, variant);
    const chosen = { filename: selection.filename, payload };
    const token = ++request.current;
    // Synchronous snapshot update closes the double-click/Enter window.
    commit({ status: 'importing', ...chosen });
    try {
      const result = await customUnitApiService.importUnit(payload);
      if (token !== request.current) return;
      if (result.success && result.id) {
        commit({
          status: 'success',
          id: result.id,
          warnings: result.warnings,
          constructionWarnings: result.constructionWarnings,
        });
        onImported(result.id);
      } else if (result.requiresRename) {
        commit({
          status: 'conflict',
          ...chosen,
          message: result.error || 'Unit already exists',
          suggestion: '',
        });
        const suggestion = await suggestImportVariant(payload, result);
        if (token === request.current)
          commit({
            status: 'conflict',
            ...chosen,
            message: result.error || 'Unit already exists',
            suggestion,
          });
      } else {
        commit({
          status: 'error',
          selection: chosen,
          message: importFailureMessage(result),
          warnings: result.warnings,
        });
      }
    } catch (error) {
      if (token === request.current && snapshot.current.status !== 'success')
        commit({
          status: 'error',
          selection: chosen,
          message:
            error instanceof Error
              ? error.message
              : 'Server unavailable. Try again.',
        });
    }
  }
  return { state, selectFile, submit, reset };
}
