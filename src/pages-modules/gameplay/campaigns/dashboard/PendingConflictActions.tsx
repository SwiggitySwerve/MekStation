import React, { useState } from 'react';

import { AppIcon, Button, ConfirmDialog, Notice } from '@/components/ui';
import {
  getLocalConflictBackup,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { downloadTextFile } from '@/utils/downloadTextFile';
import { plural } from '@/utils/formatting/plural';

/** Downloading the held edits never changes either copy or submits a save. */
export function PendingConflictActions({
  kept,
  lost,
  onServerLoaded,
}: {
  kept: number;
  lost: number;
  onServerLoaded: () => void;
}): React.ReactElement {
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
      <p className="text-text-theme-primary flex items-start gap-2 text-sm">
        <AppIcon
          name="warning"
          size="inline"
          className="mt-0.5 shrink-0 text-amber-400"
        />
        <span className="text-balance">
          Use Server Version resumes saving and discards your{' '}
          {kept > 0 && 'other '}unsaved changes.
        </span>
      </p>
      <p className="text-text-theme-secondary text-sm">
        Download a copy for reference. MekStation can’t reopen this file.
      </p>
      {error && (
        <Notice>
          {error === 'download'
            ? 'Could not download the local copy. Keep this tab open and allow downloads for this site.'
            : error === 'unavailable'
              ? 'The local copy is unavailable. Check which campaign is open.'
              : 'Could not open the server save. Check the campaign and try again.'}
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          className="w-41 max-w-full"
          onClick={downloadLocalCopy}
          data-testid="campaign-conflict-download-btn"
        >
          {error === 'download' || error === 'unavailable'
            ? 'Retry Download'
            : 'Download Local Copy'}
        </Button>
        <Button
          variant="danger"
          onClick={() => setChoice({ record, editSeq })}
          data-testid="campaign-conflict-take-server-btn"
        >
          Use Server Version
        </Button>
      </div>
      <ConfirmDialog
        isOpen={
          choice !== null &&
          choice.record === record &&
          choice.editSeq === editSeq
        }
        title="Replace Local Changes?"
        confirmLabel="Replace Local Changes"
        confirmTestId="campaign-conflict-confirm-server-btn"
        onCancel={() => setChoice(null)}
        onConfirm={() => void takeServer()}
      >
        The server save will replace your unsaved changes in this browser.
        {kept > 0 &&
          ` You’ll keep ${plural(kept, 'battle result')} for review.`}
        {lost > 0 && ` You’ll lose ${plural(lost, 'battle result')}.`} This
        cannot be undone.
      </ConfirmDialog>
    </>
  );
}
