/** The two confirmed proposals about the whole campaign battle: concede, and
 * finish with AI. */
import React, { useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/Button';

import { InlineOrderConfirmation } from '../compactBattle/InlineOrderConfirmation';

type PendingConfirm = 'concede' | 'simulate' | null;

export function BattleMenu({
  busy,
  onConcede,
  onSimulate,
}: {
  readonly busy: boolean;
  readonly onConcede: () => void;
  readonly onSimulate: () => void;
}): React.ReactElement {
  const [pending, setPending] = useState<PendingConfirm>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const reviewId = useId();
  const close = () => {
    setPending(null);
    trigger.current = null;
  };
  useEffect(() => {
    if (busy) close();
  }, [busy]);
  const cancel = () => {
    const restore = trigger.current;
    close();
    restore?.focus();
  };
  const choose = (
    choice: NonNullable<PendingConfirm>,
    button: HTMLButtonElement,
  ) => {
    trigger.current = button;
    setPending(choice);
  };
  const confirm = () => {
    if (busy || !trigger.current) return;
    const chosen = pending;
    close();
    if (chosen === 'concede') onConcede();
    if (chosen === 'simulate') onSimulate();
  };
  const concede = pending === 'concede';
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        aria-expanded={pending === 'simulate'}
        aria-controls={pending === 'simulate' ? reviewId : undefined}
        onClick={(event) => choose('simulate', event.currentTarget)}
      >
        Finish with AI
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        aria-expanded={concede}
        aria-controls={concede ? reviewId : undefined}
        onClick={(event) => choose('concede', event.currentTarget)}
        className="text-red-600 dark:text-red-400"
      >
        Concede Battle
      </Button>
      {pending && !busy && (
        <InlineOrderConfirmation
          id={reviewId}
          title={concede ? 'Concede Battle?' : 'Finish with AI?'}
          confirmLabel={concede ? 'Confirm Concede' : 'Confirm Finish with AI'}
          onCancel={cancel}
          onDismiss={close}
          onConfirm={confirm}
        >
          {concede
            ? 'The battle ends with your side conceding. This cannot be undone.'
            : 'The AI will play every remaining activation, including yours. You cannot take control back in this battle.'}
        </InlineOrderConfirmation>
      )}
    </div>
  );
}
