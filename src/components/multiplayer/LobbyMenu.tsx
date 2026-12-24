/** The host's rare lobby actions, away from the seats and the next step. */
import { useState } from 'react';

import { ActionMenu, ConfirmDialog } from '@/components/ui';

export function LobbyMenu({
  onEndLobby,
}: {
  /** Ends the lobby for everybody. Rejects with the reason. */
  readonly onEndLobby: () => Promise<void>;
}): React.ReactElement {
  const [asking, setAsking] = useState(false);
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
          {
            label: 'End Lobby',
            danger: true,
            onSelect: () => setAsking(true),
          },
        ]}
      />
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
