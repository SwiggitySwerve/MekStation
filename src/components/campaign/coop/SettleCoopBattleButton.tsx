import { useState } from 'react';

import { Button, ConfirmDialog } from '@/components/ui';

/** "Settle Without Playing" for the host of a co-op mission, with its question. */
export function SettleCoopBattleButton({
  disabled = false,
  reasonId,
  onSettle,
}: {
  readonly disabled?: boolean;
  /** The element that says why it is disabled. */
  readonly reasonId?: string;
  /** Rejects with the reason, which the question then shows. */
  readonly onSettle: () => Promise<void>;
}): React.ReactElement {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settle = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onSettle();
      setAsking(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        disabled={disabled}
        aria-describedby={reasonId}
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
        data-testid="coop-settle"
      >
        Settle Without Playing
      </Button>
      <ConfirmDialog
        isOpen={asking}
        title="Settle This Battle Without Playing?"
        confirmLabel="Settle Battle"
        confirmTestId="coop-settle-confirm"
        tone="primary"
        busy={busy}
        error={error}
        onCancel={() => setAsking(false)}
        onConfirm={() => void settle()}
      >
        <p>
          The computer fights both sides, with the units every player sent. The
          result is final.
        </p>
      </ConfirmDialog>
    </>
  );
}
