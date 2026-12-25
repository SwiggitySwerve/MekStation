import { useEffect, useRef, useState } from 'react';

import { getFileService } from '@/services/persistence/FileService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  MAX_EXPORT_GROUP,
  type IUnitExportGroup,
} from '@/types/persistence/UnitPersistence';

export interface ExportTarget {
  readonly id: string;
  readonly chassis: string;
  readonly variant: string;
}

export type BatchExportState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'exporting';
      readonly done: number;
      readonly total: number;
    }
  /** Nothing was downloaded; `failed` names the designs that could not be read. */
  | { readonly status: 'failed'; readonly failed: readonly string[] };

/**
 * Export several saved designs as one file of the envelopes a single export
 * gives. It is all or nothing: one unreadable design means no download.
 */
export function useUnitBatchExport(): {
  state: BatchExportState;
  exportUnits(targets: readonly ExportTarget[]): Promise<void>;
  reset(): void;
} {
  const [state, setState] = useState<BatchExportState>({ status: 'idle' });
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function exportUnits(targets: readonly ExportTarget[]) {
    // The ref blocks a second click before the disabled state has rendered.
    if (busy.current || targets.length === 0) return;
    busy.current = true;
    const total = targets.length;
    const envelopes: unknown[] = [];
    const failed: string[] = [];
    const nameOf = ({ chassis, variant }: ExportTarget) =>
      `${chassis} ${variant}`;
    let done = 0;
    setState({ status: 'exporting', done, total });
    try {
      while (done < total && mounted.current) {
        const group = targets.slice(done, done + MAX_EXPORT_GROUP);
        let designs: IUnitExportGroup['designs'] = [];
        try {
          designs = await customUnitApiService.exportUnits(
            group.map(({ id }) => id),
          );
        } catch {
          // Without an answer the whole group counts as unread below.
        }
        const answered = designs.length
          ? group.slice(0, designs.length)
          : group;
        answered.forEach((target, index) => {
          if (designs[index]) envelopes.push(designs[index]);
          else failed.push(nameOf(target));
        });
        done += answered.length;
        setState({ status: 'exporting', done, total });
      }
      if (!mounted.current) return;
      if (failed.length) {
        setState({ status: 'failed', failed });
        return;
      }
      await getFileService().exportBatch(envelopes);
      setState({ status: 'idle' });
    } catch {
      // The download itself failed, so none of them were exported.
      setState({ status: 'failed', failed: targets.map(nameOf) });
    } finally {
      busy.current = false;
    }
  }

  /** Drop a shown failure; an export in progress is left alone. */
  const reset = () =>
    setState((previous) =>
      previous.status === 'failed' ? { status: 'idle' } : previous,
    );

  return { state, exportUnits, reset };
}
