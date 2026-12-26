/** The host's rare lobby actions, away from the seats and the next step. */
import { useState } from 'react';

import { ActionMenu, Button, ConfirmDialog, Dialog } from '@/components/ui';

import { RoomCode } from './RoomCode';

export function LobbyMenu({
  roomCode,
  onEndLobby,
}: {
  /** Of use only at this computer, so the lobby itself does not show it. */
  readonly roomCode: string;
  /** Ends the lobby for everybody. Rejects with the reason. */
  readonly onEndLobby: () => Promise<void>;
}): React.ReactElement {
  const [asking, setAsking] = useState(false);
  const [showsCode, setShowsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const end = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onEndLobby();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not end the lobby');
      setBusy(false);
    }
  };

  return (
    <>
      <ActionMenu
        label="Lobby Actions"
        items={[
          { label: 'Room Code', onSelect: () => setShowsCode(true) },
          {
            label: 'End Lobby',
            danger: true,
            onSelect: () => setAsking(true),
          },
        ]}
      />
      <Dialog
        isOpen={showsCode}
        onClose={() => setShowsCode(false)}
        title="Room Code"
        className="max-w-md"
        footer={<Button onClick={() => setShowsCode(false)}>Close</Button>}
      >
        <RoomCode
          code={roomCode}
          note="It works only on this computer. A friend on another device joins with the code under Home Network."
        />
      </Dialog>
      <ConfirmDialog
        isOpen={asking}
        title="End Lobby?"
        confirmLabel="End Lobby"
        onConfirm={() => void end()}
        onCancel={() => setAsking(false)}
        busy={busy}
        error={error}
      >
        Everybody leaves and the room code stops working. No battle is recorded.
      </ConfirmDialog>
    </>
  );
}
