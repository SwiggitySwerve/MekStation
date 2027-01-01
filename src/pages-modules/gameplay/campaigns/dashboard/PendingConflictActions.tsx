import React, { useId, useState } from 'react';

import { Button, ConfirmDialog, Notice } from '@/components/ui';
import {
  getLocalConflictBackup,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { downloadTextFile } from '@/utils/downloadTextFile';
import { plural } from '@/utils/formatting/plural';

/**
 * The optional copy on the left, the way back to saving on the right. A
 * download never changes either campaign or submits a save.
 */
export function PendingConflictActions({
  kept,
  lost,
  onServerLoaded,
  comparison,
  notesDiffer,
}: {
  kept: number;
  lost: number;
  onServerLoaded: () => void;
  comparison?: React.ReactNode;
  notesDiffer: boolean;
}): React.ReactElement {
  const downloadNote = useId();
  const replaceNote = useId();
  const dialogNote = useId();
  const record = useCampaignPersistenceStore((s) => s.conflictServerRecord);
  const editSeq = useCampaignPersistenceStore((s) => s.editSeq);
  const [error, setError] = useState<
    'download' | 'unavailable' | 'server' | null
  >(null);
  const [choice, setChoice] = useState<{
    record: typeof record;
    editSeq: number;
  } | null>(null);

  function downloadLocalCopy(): void {
    try {
      const copy = getLocalConflictBackup();
      if (!copy) {
        setError('unavailable');
        return;
      }
      downloadTextFile({
        filename: 'campaign-local-copy.json',
        mimeType: 'application/json',
        content: JSON.stringify(copy, null, 2) + '\n',
      });
      // Only the browser knows whether the player actually kept the file.
      setError(null);
    } catch {
      setError('download');
    }
  }

  const asking =
    choice !== null && choice.record === record && choice.editSeq === editSeq;
  const downloadFailed = error === 'download' || error === 'unavailable';
  const downloadLabel = downloadFailed ? 'Retry Download' : 'Download Copy';
  // Nothing is lost by a failed download, so red is not for it.
  const problem = error && (
    <Notice
      className="col-span-full"
      tone={downloadFailed ? 'warning' : 'error'}
    >
      {error === 'download'
        ? 'Download failed. Keep this tab open and allow downloads for this site.'
        : error === 'unavailable'
          ? 'The local copy is unavailable. Check which campaign is open.'
          : 'Could not open the server save. Check the campaign and try again.'}
    </Notice>
  );

  async function takeServer(): Promise<void> {
    const current = useCampaignPersistenceStore.getState();
    setChoice(null);
    if (
      !choice ||
      choice.record !== current.conflictServerRecord ||
      choice.editSeq !== current.editSeq
    )
      return;
    const adopted = await current
      .resolveConflictTakeServer()
      .catch(() => false);
    if (adopted) onServerLoaded();
    else setError('server');
  }

  return (
    <>
      <div
        className={`grid min-w-0 grid-cols-2 items-start gap-x-2 gap-y-3 min-[1200px]:col-span-1 min-[1200px]:col-start-3 min-[1200px]:row-start-1 ${comparison ? 'min-[640px]:col-start-2 min-[640px]:row-start-2' : 'max-w-[560px] min-[640px]:col-span-full'}`}
      >
        <div>
          <Button
            fullWidth
            type="button"
            aria-describedby={downloadNote}
            onClick={downloadLocalCopy}
            data-testid="campaign-conflict-download-btn"
          >
            {downloadLabel}
          </Button>
          <p
            className="text-text-theme-secondary mt-2 text-pretty"
            id={downloadNote}
          >
            <span className="block">Optional, for reference.</span>{' '}
            <span className="block">Can’t be imported.</span>
          </p>
        </div>
        <div>
          <Button
            fullWidth
            type="button"
            variant="danger"
            aria-describedby={replaceNote}
            onClick={() => setChoice({ record, editSeq })}
            data-testid="campaign-conflict-take-server-btn"
          >
            Use Server Version
          </Button>
          <p
            className="text-text-theme-secondary mt-2 text-pretty"
            id={replaceNote}
          >
            <span className="block">Only way to resume saving.</span>{' '}
            <span className="block">
              Discards {kept > 0 && 'other '}local edits.
            </span>
          </p>
        </div>
        {/* Below both notes: neither button moves when a message comes. */}
        {!asking && problem}
      </div>
      <ConfirmDialog
        isOpen={asking}
        title="Discard My Edits?"
        confirmLabel="Discard My Edits"
        confirmTestId="campaign-conflict-confirm-server-btn"
        onCancel={() => setChoice(null)}
        onConfirm={() => void takeServer()}
      >
        <p>
          The server save will replace your unsaved changes in this browser
          {notesDiffer && ', including the notes'}.
          {kept > 0 &&
            ` You’ll keep ${plural(kept, 'battle result')} for review.`}
          {lost > 0 && ` You’ll lose ${plural(lost, 'battle result')}.`} This
          cannot be undone.
        </p>
        {comparison && (
          <div className="text-text-theme-primary mt-3">{comparison}</div>
        )}
        <div className="mt-3 flex items-center gap-3">
          <Button
            type="button"
            className="shrink-0"
            aria-describedby={dialogNote}
            onClick={downloadLocalCopy}
            data-testid="campaign-conflict-dialog-download-btn"
          >
            {downloadLabel}
          </Button>
          <p id={dialogNote}>For reference only, can’t be imported.</p>
        </div>
        {problem && <div className="mt-3">{problem}</div>}
      </ConfirmDialog>
    </>
  );
}
