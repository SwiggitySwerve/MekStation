import { useState } from 'react';
/**
 * JoinMatchForm — render the join-by-room-code form on the multiplayer hub.
 *
 * Wave 5 of Phase 4 (capstone integration). Pure controlled-form
 * component. Caller owns the resolve + navigate side-effect.
 *
 * Room codes are 6 ASCII chars (per Wave 3b's `generateRoomCode`); we
 * upper-case on submit so case-sensitive backends still match. The
 * input itself is case-tolerant for paste convenience.
 */

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { Button, Input, Notice } from '@/components/ui';

// =============================================================================
// Props
// =============================================================================

export interface IJoinMatchFormProps {
  readonly onSubmit: (roomCode: string) => void | Promise<void>;
  readonly busy?: boolean;
  readonly compactAvailability?: boolean;
  readonly error?: string | null;
}

// =============================================================================
// Component
// =============================================================================

export function JoinMatchForm(props: IJoinMatchFormProps): React.ReactElement {
  const [roomCode, setRoomCode] = useState<string>('');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = roomCode.trim().toUpperCase();
        if (!trimmed) return;
        void props.onSubmit(trimmed);
      }}
      className="space-y-4"
    >
      <ModeAvailabilityNotice
        mode="hosted"
        compact={props.compactAvailability}
      />
      <Input
        id="jm-roomCode"
        label="Room code"
        variant="compact"
        type="text"
        value={roomCode}
        onChange={(e) => setRoomCode(e.target.value)}
        maxLength={12}
        autoComplete="off"
        placeholder="e.g. KR4P7M"
        className="uppercase"
        required
      />
      <Notice>{props.error}</Notice>
      <Button type="submit" variant="primary" fullWidth disabled={props.busy}>
        {props.busy ? 'Joining…' : 'Join match'}
      </Button>
    </form>
  );
}
