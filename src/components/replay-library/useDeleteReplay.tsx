/** Deleting one replay from the library, asked first. */

import React, { useCallback, useState } from 'react';

import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { formatAuditTimestamp } from '@/components/audit/auditEventFormatters';
import { replayTitle } from '@/components/replay-library/ReplayLibraryList';
import { ConfirmDialog } from '@/components/ui';
import { logger } from '@/utils/logger';

/** The replay waiting for its delete to be confirmed, and how that goes. */
interface IDeleteQuestion {
  readonly entry: IReplayManifestEntry;
  readonly busy: boolean;
  readonly error: string | null;
}

/** Asks before a replay is deleted, then deletes it on the server. */
export function useDeleteReplay(drop: (entry: IReplayManifestEntry) => void): {
  readonly ask: (entry: IReplayManifestEntry) => void;
  /** The confirm dialog; render it once on the page. */
  readonly dialog: React.ReactElement;
} {
  const [question, setQuestion] = useState<IDeleteQuestion | null>(null);
  const ask = useCallback((entry: IReplayManifestEntry) => {
    setQuestion({ entry, busy: false, error: null });
  }, []);
  const cancel = useCallback(() => setQuestion(null), []);
  const confirm = useCallback(async () => {
    if (!question) return;
    const { entry } = question;
    setQuestion({ entry, busy: true, error: null });
    let status = 0;
    try {
      const res = await fetch(
        `/api/replay-library/${entry.replaySource}/${entry.id}`,
        { method: 'DELETE' },
      );
      status = res.status;
    } catch (err) {
      logger.error('[replay-library] failed to delete replay', err);
    }
    // 404: it is already gone, which is what was asked.
    if (status === 200 || status === 404) {
      drop(entry);
      setQuestion(null);
      return;
    }
    setQuestion({
      entry,
      busy: false,
      error:
        status === 429
          ? 'Too many deletes. Try again in a minute.'
          : 'The replay was not deleted. Try again.',
    });
  }, [question, drop]);
  const dialog = (
    <ConfirmDialog
      isOpen={question !== null}
      title="Delete Replay?"
      confirmLabel="Delete Replay"
      onConfirm={() => void confirm()}
      onCancel={cancel}
      busy={question?.busy}
      error={question?.error}
    >
      {question && (
        <>
          {replayTitle(question.entry)} of{' '}
          {formatAuditTimestamp(question.entry.createdAt)} is removed from this
          computer. This cannot be undone.
        </>
      )}
    </ConfirmDialog>
  );
  return { ask, dialog };
}
