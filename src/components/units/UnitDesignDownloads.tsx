/**
 * Download action for a saved library design: the MegaMek file its family
 * uses (MTF or BLK). The exporter loads only on click; it imports the file it
 * wrote before offering it. A file that reads back exactly downloads at once.
 * Any difference is listed first, and the player chooses whether to keep the
 * file. Capital ships and unknown types show why there is no download.
 *
 * A file belongs to the design and revision it was prepared for: when the
 * page moves to another design or revision, or unmounts, a file still being
 * prepared is dropped and a file under review is no longer offered.
 *
 * @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md
 */
import { useEffect, useRef, useState } from 'react';

import type {
  IUnitDesignExportFile,
  UnitDesignExportResult,
} from '@/services/units/unitDesignExport';

import { Button } from '@/components/ui';
import {
  getUnitDesignExportFormat,
  getUnitDesignExportUnavailableReason,
  type IUnitDesignExportSource,
} from '@/services/units/unitDesignExportFormat';

export interface IUnitDesignDownloadsProps {
  readonly unit: IUnitDesignExportSource;
  readonly className?: string;
}

type DownloadState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'preparing' }
  | {
      readonly kind: 'saved' | 'review';
      readonly result: Extract<UnitDesignExportResult, { status: 'ready' }>;
    }
  | {
      readonly kind: 'refused';
      readonly message: string;
      readonly details: readonly string[];
    };

const IDLE: DownloadState = { kind: 'idle' };

const SCOPE_NOTE = 'Library history and IDs stay in MekStation.';

function saveTextFile(file: IUnitDesignExportFile): void {
  const url = URL.createObjectURL(
    new Blob([file.content], { type: file.mimeType }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function prepareDownload(
  unit: IUnitDesignExportSource,
): Promise<UnitDesignExportResult> {
  const { exportSavedUnitDesign } =
    await import('@/services/units/unitDesignExport');
  return exportSavedUnitDesign(unit);
}

export function UnitDesignDownloads({
  unit,
  className,
}: IUnitDesignDownloadsProps): React.ReactElement {
  const [state, setState] = useState<DownloadState>(IDLE);
  // Next keeps this component mounted across designs; a save or revert moves
  // the revision in place. Either way the previous file is not offered.
  const unitKey = `${unit.id}\u0000${unit.currentVersion}`;
  const [shownKey, setShownKey] = useState(unitKey);
  if (shownKey !== unitKey) {
    setShownKey(unitKey);
    setState(IDLE);
  }
  // Only the latest request may save a file; a newer request, another design
  // or revision, or leaving the page retires it.
  const activeRequest = useRef<object | null>(null);
  useEffect(
    () => () => {
      activeRequest.current = null;
    },
    [unitKey],
  );

  const format = getUnitDesignExportFormat(unit);
  if (!format) {
    return (
      <p
        className={`text-text-theme-secondary text-xs ${className ?? ''}`}
        data-testid="unit-design-download-unavailable"
      >
        {getUnitDesignExportUnavailableReason(unit)}
      </p>
    );
  }
  const label = format.toUpperCase();
  const preparing = state.kind === 'preparing';

  const download = () => {
    const request = {};
    activeRequest.current = request;
    const isCurrent = () => {
      if (activeRequest.current !== request) return false;
      activeRequest.current = null;
      return true;
    };
    setState({ kind: 'preparing' });
    void prepareDownload(unit)
      .then((result) => {
        if (!isCurrent()) return;
        if (result.status === 'refused') {
          setState({
            kind: 'refused',
            message: result.message,
            details: result.details,
          });
        } else if (result.readBackMatches) {
          saveTextFile(result.file);
          setState({ kind: 'saved', result });
        } else {
          setState({ kind: 'review', result });
        }
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return;
        setState({
          kind: 'refused',
          message: `Couldn't prepare the ${label}. Reload and try again.`,
          details: error instanceof Error ? [error.message] : [],
        });
      });
  };

  const keepAnyway = () => {
    if (state.kind !== 'review') return;
    saveTextFile(state.result.file);
    setState({ kind: 'saved', result: state.result });
  };

  return (
    <div
      className={`flex max-w-full min-w-0 flex-col items-start gap-2 text-xs [overflow-wrap:anywhere] ${className ?? ''}`}
      data-testid="unit-design-downloads"
    >
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={preparing || state.kind === 'review'}
        aria-busy={preparing}
        onClick={download}
      >
        {preparing ? `Preparing ${label}…` : `Download ${label}`}
      </Button>

      {(state.kind === 'saved' || state.kind === 'review') && (
        <>
          <div
            role={state.kind === 'review' ? 'alert' : 'status'}
            className={`flex w-full flex-col gap-1 ${state.result.readBackMatches ? 'text-text-theme-secondary' : 'text-warning'}`}
          >
            <p>
              {state.kind === 'review'
                ? `${state.result.file.filename} has differences.`
                : state.result.readBackMatches
                  ? `Downloaded ${state.result.file.filename}. Verified in MekStation. Other programs may differ.`
                  : `Downloaded ${state.result.file.filename} with differences.`}
            </p>
            {state.result.caveats.length > 0 && (
              <ul className="list-disc space-y-1 pl-5">
                {state.result.caveats.map((caveat) => (
                  <li key={caveat}>{caveat}</li>
                ))}
              </ul>
            )}
            {state.kind === 'review' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={keepAnyway}
                >
                  Download anyway
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setState(IDLE)}
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
          <details className="text-text-theme-secondary w-full">
            <summary className="min-h-[44px] cursor-pointer py-3">
              Read-back checks
            </summary>
            <ul className="list-disc space-y-1 pl-5">
              {state.result.checked.map((check) => (
                <li key={check}>{check}</li>
              ))}
            </ul>
            <p className="mt-1">{SCOPE_NOTE}</p>
          </details>
        </>
      )}

      {state.kind === 'refused' && (
        <div
          role="alert"
          className="text-warning flex w-full flex-col gap-1 [overflow-wrap:anywhere]"
        >
          <p>{state.message}</p>
          {state.details.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {state.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
