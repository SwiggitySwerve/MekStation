import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';

import { useToast } from '@/components/shared/Toast';
import { Button, Input } from '@/components/ui';
import { DialogTemplate } from '@/components/ui/DialogTemplate';

import { UnitBatchImportList } from './UnitBatchImportList';
import { canRename, useUnitBatchImport } from './useUnitBatchImport';
import { useUnitImport } from './useUnitImport';

/** Sent when a unit was imported outside the Custom Units page. */
export const UNIT_IMPORTED_EVENT = 'mekstation:unit-imported';

/**
 * One file with one unit is imported through the single-unit view. Several
 * files, or a JSON file holding an array, are listed and imported together.
 * `onImported` is called once per single import and once per batch run.
 */
export function UnitImportDialog({
  initialFiles,
  onClose,
  onImported,
}: {
  /** Files already chosen, such as a drop on the desktop window. */
  initialFiles?: readonly File[];
  onClose: () => void;
  onImported: (id: string) => void;
}): React.ReactElement {
  const { showToast } = useToast();
  const batch = useUnitBatchImport((ids) => {
    showToast({
      message:
        ids.length === 1 ? '1 unit imported' : `${ids.length} units imported`,
      variant: 'success',
    });
    onImported(ids[ids.length - 1]);
  });
  const { state, selectFile, submit, reset } = useUnitImport((id) => {
    showToast({ message: 'Unit imported', variant: 'success' });
    onImported(id);
  }, batch.show);
  const [variant, setVariant] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const fileInputId = useId();
  const successMessage = useRef<HTMLParagraphElement>(null);
  const close = () => {
    reset();
    batch.clear();
    onClose();
  };
  const busy = state.status === 'importing';
  const success = state.status === 'success';
  useEffect(() => {
    document.getElementById(fileInputId)?.focus();
  }, [fileInputId, fileInputKey]);
  useEffect(() => {
    if (success) successMessage.current?.focus();
  }, [success]);
  const choose = (files: readonly File[]) => {
    if (files.length === 0) return;
    setVariant(null);
    if (files.length === 1) {
      batch.clear();
      void selectFile(files[0]);
    } else {
      reset();
      void batch.load(files);
    }
  };
  const dropped = useRef(initialFiles);
  const readDropped = useRef(choose);
  useEffect(() => {
    if (dropped.current) readDropped.current(dropped.current);
  }, []);
  const restart = () => {
    reset();
    setVariant(null);
    setFileInputKey((key) => key + 1);
  };
  const canSubmit =
    state.status === 'ready' ||
    (state.status === 'conflict' &&
      Boolean((variant ?? state.suggestion).trim())) ||
    (state.status === 'error' && Boolean(state.selection));
  const warnings = 'warnings' in state ? state.warnings : undefined;
  const constructionWarnings = success ? state.constructionWarnings : undefined;
  const needsReview = Boolean(constructionWarnings?.length);
  const noticesId = useId();
  const readyCount =
    batch.lines?.filter((line) => line.status === 'ready').length ?? 0;
  const renameable = batch.lines?.some(canRename) ?? false;
  return (
    <DialogTemplate
      isOpen
      topLayer // A long list's buttons must stay above the phone's bottom bar.
      onClose={close}
      title={batch.active ? 'Import Units' : 'Import Unit'}
      subtitle="Select or drop JSON, MTF or BLK files. Unsupported units will show a reason. MTF and JSON imports do not check construction rules; BLK imports list the construction issues the BLK reader finds."
      footer={
        batch.active ? (
          <>
            <Button onClick={close} variant="secondary">
              {batch.running
                ? 'Stop And Close'
                : batch.started && readyCount === 0
                  ? 'Done'
                  : 'Cancel'}
            </Button>
            {(readyCount > 0 || batch.running) && (
              <Button
                type="submit"
                form="unit-import"
                variant="primary"
                isLoading={batch.running}
              >
                {batch.running
                  ? 'Importing…'
                  : `Import ${readyCount} ${readyCount === 1 ? 'Unit' : 'Units'}`}
              </Button>
            )}
            {renameable && !batch.running && (
              <Button
                type="button"
                variant="primary"
                onClick={() => void batch.renameAll()}
              >
                Rename And Import All
              </Button>
            )}
          </>
        ) : (
          <>
            <Button onClick={close} variant="secondary">
              {success ? 'Done' : 'Cancel'}
            </Button>
            {!success && (
              <Button
                type="submit"
                form="unit-import"
                disabled={!canSubmit || busy}
                isLoading={busy}
              >
                {state.status === 'error'
                  ? 'Retry'
                  : busy
                    ? 'Importing…'
                    : 'Import'}
              </Button>
            )}
          </>
        )
      }
    >
      <form
        id="unit-import"
        aria-label="Import unit file"
        className="min-w-0 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (batch.active) {
            void batch.importReady();
            return;
          }
          void submit(
            state.status === 'conflict'
              ? (variant ?? state.suggestion)
              : undefined,
          );
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const files = Array.from(event.dataTransfer.files);
          if (!busy && !success && !batch.started) choose(files);
        }}
      >
        {!success && !batch.started && (
          <Input
            key={fileInputKey}
            id={fileInputId}
            label="Unit file"
            type="file"
            accept=".json,.mtf,.blk"
            multiple
            disabled={busy}
            onChange={(event) => choose(Array.from(event.target.files ?? []))}
          />
        )}
        {batch.active && <UnitBatchImportList batch={batch} />}
        {state.status === 'reading' && <p role="status">Reading file…</p>}
        {'filename' in state && <p className="break-all">{state.filename}</p>}
        {state.status === 'error' && (
          <>
            <p role="alert" className="break-words whitespace-pre-wrap">
              {state.message}
            </p>
            <Button type="button" onClick={restart}>
              Choose another file
            </Button>
          </>
        )}
        {state.status === 'conflict' && (
          <>
            <p role="alert">{state.message}</p>
            <Input
              label="New variant"
              value={variant ?? state.suggestion}
              onChange={(event) => setVariant(event.target.value)}
            />
            <Button type="button" onClick={restart}>
              Choose another file
            </Button>
          </>
        )}
        {success && (
          <p role="status" ref={successMessage} tabIndex={-1}>
            {needsReview
              ? 'Imported with construction issues. The unit is in your library; review it before using it.'
              : 'Imported. The unit is now in your library.'}
          </p>
        )}
        {success && needsReview && (
          <section
            aria-labelledby={`${noticesId}-construction`}
            className="space-y-2"
          >
            <h3 id={`${noticesId}-construction`} className="font-semibold">
              Construction issues
            </h3>
            <ul className="list-disc space-y-1 pl-5">
              {constructionWarnings!.map((warning, index) => (
                <li key={`${index}-${warning}`} className="break-words">
                  {warning}
                </li>
              ))}
            </ul>
            <Link
              href={`/units/${encodeURIComponent(state.id)}`}
              className="text-accent inline-block underline"
            >
              Review saved unit
            </Link>
          </section>
        )}
        {warnings?.length ? (
          <section
            aria-labelledby={needsReview ? `${noticesId}-notes` : undefined}
            className="space-y-1"
          >
            {needsReview && (
              <h3 id={`${noticesId}-notes`} className="font-semibold">
                Import notes
              </h3>
            )}
            {warnings.map((warning, index) => (
              <p key={`${index}-${warning}`} className="break-words">
                {warning}
              </p>
            ))}
          </section>
        ) : null}
      </form>
    </DialogTemplate>
  );
}
