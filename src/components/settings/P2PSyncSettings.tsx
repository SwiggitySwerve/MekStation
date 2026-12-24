import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import {
  SyncStatusIndicator,
  PeerList,
  RoomCodeDialog,
} from '@/components/sync';
import { Button, EmptyState, IconButton, Input, Notice } from '@/components/ui';
import {
  getModeNotice,
  isModeDisabled,
} from '@/lib/multiplayer/modeAvailability';
import { ConnectionState } from '@/lib/p2p/types';
import {
  useSyncRoomSelector,
  useConnectionState,
  usePeers,
  useRoomCode,
} from '@/lib/p2p/useSyncRoomStore';

export function P2PSyncSettings(): React.ReactElement {
  const reasonId = React.useId();
  const sharingDisabled = isModeDisabled('p2p');
  const connectionState = useConnectionState();
  const peers = usePeers();
  const roomCode = useRoomCode();
  const localPeerName = useSyncRoomSelector((state) => state.localPeerName);
  const localPeerId = useSyncRoomSelector((state) => state.localPeerId);
  const setLocalPeerName = useSyncRoomSelector(
    (state) => state.setLocalPeerName,
  );
  const createRoom = useSyncRoomSelector((state) => state.createRoom);
  const joinRoom = useSyncRoomSelector((state) => state.joinRoom);
  const leaveRoom = useSyncRoomSelector((state) => state.leaveRoom);
  const error = useSyncRoomSelector((state) => state.error);
  const clearError = useSyncRoomSelector((state) => state.clearError);

  const [showRoomDialog, setShowRoomDialog] = React.useState(false);
  const [peerNameInput, setPeerNameInput] = React.useState(localPeerName);

  const isConnected = connectionState === ConnectionState.Connected;
  const isConnecting = connectionState === ConnectionState.Connecting;

  const handleSavePeerName = () => {
    if (peerNameInput.trim()) {
      setLocalPeerName(peerNameInput.trim());
    }
  };

  return (
    <>
      <p className="text-text-theme-secondary text-sm">
        Share vault items with peers
      </p>
      <ModeAvailabilityNotice
        mode="p2p"
        purpose="vault-sharing"
        sentenceId={reasonId}
      />
      <div className="bg-surface-raised/50 border-border-theme-subtle flex items-center justify-between rounded-lg border p-4">
        <div className="flex items-center gap-4">
          <SyncStatusIndicator
            connectionState={connectionState}
            peerCount={peers.length}
          />
          {roomCode && (
            <div className="text-sm">
              <span className="text-text-theme-muted">Room: </span>
              <code className="text-accent font-mono font-bold">
                {roomCode}
              </code>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isConnected ? (
            <Button variant="danger" onClick={leaveRoom}>
              Disconnect
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => {
                if (!isModeDisabled('p2p')) setShowRoomDialog(true);
              }}
              aria-describedby={sharingDisabled ? reasonId : undefined}
              disabled={sharingDisabled}
              isLoading={isConnecting}
            >
              {isConnecting ? 'Connecting...' : 'Connect'}
            </Button>
          )}
        </div>
      </div>

      <Notice
        action={
          <IconButton icon="close" label="Dismiss Error" onClick={clearError} />
        }
      >
        {error}
      </Notice>

      <div className="flex items-end gap-2">
        <Input
          label="Your Display Name"
          description="How you appear to other peers in sync rooms"
          value={peerNameInput}
          onChange={(e) => setPeerNameInput(e.target.value)}
          placeholder="Enter your name"
        />
        {peerNameInput.trim() && peerNameInput !== localPeerName && (
          <Button onClick={handleSavePeerName}>Save</Button>
        )}
      </div>

      {isConnected && (
        <div>
          <div className="text-text-theme-primary mb-2 text-sm font-medium">
            Connected Peers
          </div>
          {peers.length > 0 ? (
            <PeerList
              peers={peers}
              localPeerId={localPeerId}
              localPeerName={localPeerName}
            />
          ) : (
            <EmptyState title="Waiting for peers to join..." />
          )}
        </div>
      )}

      <div className="border-border-theme-subtle text-text-theme-secondary border-t pt-4 text-sm">
        <h2 className="text-text-theme-primary mb-2 text-sm font-medium">
          How Vault Sharing Works
        </h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Create a room or join with a room code</li>
          <li>Share the room code with your gaming group</li>
          <li>Enable sync on vault items you want to share</li>
          <li>Changes sync automatically in real-time</li>
        </ol>
        <p className="mt-3">
          P2P sync uses WebRTC for direct peer connections. All data stays
          between you and your peers - no server storage.
        </p>
      </div>

      {getModeNotice('p2p') && (
        <div>
          <h2 className="text-text-theme-primary text-sm font-medium">
            Peer-to-Peer Matches
          </h2>
          <ModeAvailabilityNotice mode="p2p" />
        </div>
      )}

      <RoomCodeDialog
        isOpen={showRoomDialog && !sharingDisabled}
        onClose={() => setShowRoomDialog(false)}
        onCreateRoom={async (password) => {
          if (isModeDisabled('p2p')) return '';
          const code = await createRoom(password ? { password } : undefined);
          return code;
        }}
        onJoinRoom={async (code, password) => {
          if (isModeDisabled('p2p')) return;
          await joinRoom(code, password);
        }}
        onLeaveRoom={leaveRoom}
        isConnected={isConnected}
        isConnecting={isConnecting}
        currentRoomCode={roomCode}
        peers={peers}
        localPeerId={localPeerId}
        localPeerName={localPeerName}
        error={error}
        onClearError={clearError}
      />
    </>
  );
}
