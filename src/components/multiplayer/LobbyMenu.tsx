/** The host's rare lobby actions, away from the seats and the next step. */
import { useState } from 'react';

import { ActionMenu, Button, ConfirmDialog, Dialog } from '@/components/ui';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';

import { RoomCode } from './RoomCode';

const LOBBY_NETWORK_ID = 'lobby-home-network';

/** Destination of the room code dialog's link, when sharing is available. */
export function LobbyNetwork({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div id={LOBBY_NETWORK_ID} tabIndex={-1} className="empty:hidden">
      {children}
    </div>
  );
}

export function LobbyMenu({
  roomCode,
  onEndLobby,
}: {
  /** A resumed match can have only its internal id. */
  readonly roomCode?: string;
  /** Ends the lobby for everybody. Rejects with the reason. */
  readonly onEndLobby: () => Promise<void>;
}): React.ReactElement {
  const [asking, setAsking] = useState(false);
  const [showsCode, setShowsCode] = useState(false);
  const [hasNetwork, setHasNetwork] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function showCode(): void {
    // The control is absent while loading or where sharing is unavailable.
    setHasNetwork(
      !!document.getElementById(LOBBY_NETWORK_ID)?.firstElementChild,
    );
    setShowsCode(true);
  }

  function showNetwork(event: React.MouseEvent<HTMLAnchorElement>): void {
    event.preventDefault();
    setShowsCode(false);
    // The dialog returns focus to its opener as it closes.
    requestAnimationFrame(() => {
      const target = document.getElementById(LOBBY_NETWORK_ID);
      if (!target?.firstElementChild) return;
      const disclosure = target.querySelector('details');
      if (disclosure) disclosure.open = true;
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: 'center' });
    });
  }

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
      <div className="flex items-center gap-2">
        {roomCode && (
          <Button aria-haspopup="dialog" onClick={showCode}>
            Room Code
          </Button>
        )}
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
      </div>
      {roomCode && (
        <Dialog
          isOpen={showsCode}
          onClose={() => setShowsCode(false)}
          title="Join on This Computer"
          className="max-w-md"
          footer={
            <Button variant="ghost" onClick={() => setShowsCode(false)}>
              Close
            </Button>
          }
        >
          <RoomCode
            code={roomCode}
            primary
            note={
              <>
                For another device, use{' '}
                {hasNetwork ? (
                  <a
                    className={`text-text-theme-primary inline-flex items-center underline underline-offset-4 focus-visible:ring-2 ${CONTROL_HEIGHT}`}
                    href={`#${LOBBY_NETWORK_ID}`}
                    onClick={showNetwork}
                  >
                    Home Network
                  </a>
                ) : (
                  'Home Network'
                )}
                .
              </>
            }
          />
        </Dialog>
      )}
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
