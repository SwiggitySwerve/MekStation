import { useEffect, useRef, useState } from 'react';

import { getFileService } from '@/services/persistence/FileService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';

/** How many designs are read from the server at once. */
const CONCURRENT_READS = 4;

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
    const envelopes: unknown[] = new Array(total);
    const unread = new Set<number>();
    let next = 0;
    let done = 0;
    setState({ status: 'exporting', done, total });

    async function readNext(): Promise<void> {
      while (next < total && mounted.current) {
        const index = next++;
        try {
          const envelope = await customUnitApiService.exportUnit(
            targets[index].id,
          );
          if (envelope) envelopes[index] = envelope;
          else unread.add(index);
        } catch {
          unread.add(index);
        }
        done += 1;
        setState({ status: 'exporting', done, total });
      }
    }

    const allNames = () =>
      targets.map(({ chassis, variant }) => `${chassis} ${variant}`);
    try {
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENT_READS, total) }, async () =>
          readNext(),
        ),
      );
      if (!mounted.current) return;
      if (unread.size) {
        setState({
          status: 'failed',
          failed: allNames().filter((_, index) => unread.has(index)),
        });
        return;
      }
      await getFileService().exportBatch(envelopes);
      setState({ status: 'idle' });
    } catch {
      // The download itself failed, so none of them were exported.
      setState({ status: 'failed', failed: allNames() });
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
