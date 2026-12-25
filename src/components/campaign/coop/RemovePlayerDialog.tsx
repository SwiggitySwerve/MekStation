import React, { useState } from 'react';

import { Button, Dialog, Notice } from '@/components/ui';

/** Asks before a player loses their place in the co-op session. */
export function RemovePlayerDialog({
  playerName,
  onRemove,
  onClose,
}: {
  readonly playerName: string;
  /** Resolves to whether the player is out; the dialog closes on true. */
  readonly onRemove: () => Promise<boolean>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const remove = async (): Promise<void> => {
    setBusy(true);
    setFailed(false);
    const removed = await onRemove();
    setBusy(false);
    if (removed) onClose();
    else setFailed(true);
  };

  return (
    <Dialog
      isOpen
      onClose={onClose}
      preventClose={busy}
      title="Remove Player?"
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Keep Player
          </Button>
          <Button
            variant="danger-confirm"
            onClick={() => void remove()}
            disabled={busy}
          >
            {busy ? 'Removing...' : 'Remove Player'}
          </Button>
        </div>
      }
    >
      <p className="text-text-theme-secondary text-sm">
        {playerName} stops receiving this campaign and is disconnected from any
        battle being fought. They cannot rejoin this session, even with the room
        code. To let them back in, end the session, host it again and send them
        the new room code.
      </p>
      <Notice className="mt-3">
        {failed &&
          'The player could not be removed. Check the session connection and try again.'}
      </Notice>
    </Dialog>
  );
}
