import { useState } from 'react';

import { Button, Input } from '@/components/ui';

export interface IJoinMatchFormProps {
  readonly onSubmit: (roomCode: string) => void | Promise<void>;
  /** Whether a code is typed, for a page with other next steps. */
  readonly onTypedChange?: (typed: boolean) => void;
  readonly busy?: boolean;
  readonly secondary?: boolean;
  readonly error?: string | null;
}

/** Joins by room code. Codes are upper case; the field takes any case. */
export function JoinMatchForm({
  onSubmit,
  onTypedChange,
  busy,
  secondary,
  error,
}: IJoinMatchFormProps): React.ReactElement {
  const [roomCode, setRoomCode] = useState<string>('');
  const typed = !!roomCode.trim();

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
      <p id="jm-source" className="text-text-theme-secondary text-sm">
        Open Room Code in the lobby on this computer.
      </p>
      <Input
        id="jm-roomCode"
        label="Room Code"
        aria-describedby="jm-source"
        variant="compact"
        type="text"
        value={roomCode}
        onChange={(e) => {
          setRoomCode(e.target.value);
          onTypedChange?.(!!e.target.value.trim());
        }}
        maxLength={12}
        autoComplete="off"
        placeholder="Example: KR4P7M"
        className="uppercase placeholder:normal-case"
        error={error ?? undefined}
        required
      />
      <Button
        type="submit"
        variant={secondary ? 'secondary' : 'primary'}
        fullWidth
        disabled={busy || !typed}
        aria-describedby={typed ? undefined : 'jm-needs-code'}
      >
        {busy ? 'Joining…' : 'Join Match'}
      </Button>
      {!typed && (
        <p id="jm-needs-code" className="text-text-theme-secondary text-sm">
          Enter a room code
        </p>
      )}
    </form>
  );
}
