import { useState } from 'react';

import { Button, Input } from '@/components/ui';

export interface IJoinMatchFormProps {
  readonly onSubmit: (roomCode: string) => void | Promise<void>;
  readonly busy?: boolean;
  readonly error?: string | null;
}

/** Joins by room code. Codes are upper case; the field takes any case. */
export function JoinMatchForm({
  onSubmit,
  busy,
  error,
}: IJoinMatchFormProps): React.ReactElement {
  const [roomCode, setRoomCode] = useState<string>('');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = roomCode.trim().toUpperCase();
        if (!trimmed) return;
        void onSubmit(trimmed);
      }}
      className="space-y-4"
    >
      <Input
        id="jm-roomCode"
        label="Room Code"
        description="For a match on this computer. A friend’s game has its own form, Join a Friend at Home."
        variant="compact"
        type="text"
        value={roomCode}
        onChange={(e) => setRoomCode(e.target.value)}
        maxLength={12}
        autoComplete="off"
        placeholder="Example: KR4P7M"
        className="uppercase placeholder:normal-case"
        error={error ?? undefined}
        required
      />
      <Button type="submit" fullWidth disabled={busy}>
        {busy ? 'Joining…' : 'Join Match'}
      </Button>
    </form>
  );
}
