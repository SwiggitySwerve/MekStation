import type { Ref } from 'react';

import type { ICampaignLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';

import { Button, Notice } from '@/components/ui';

interface LifecycleRecoveryNoticeProps {
  readonly recovery: NonNullable<ICampaignLifecyclePosture['recovery']>;
  /** Whose surface it is on; starts every test id. */
  readonly side: 'gm' | 'guest';
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly onClear: () => void;
}

/**
 * The recovery a refusal names. The button commits nothing: it clears the
 * local hint so the server answers again, which makes it safe to offer to
 * somebody whose last command was refused. A rebuild has nothing to press;
 * its stream reopens by itself, so only the wait is stated.
 */
export function LifecycleRecoveryNotice({
  recovery,
  side,
  buttonRef,
  onClear,
}: LifecycleRecoveryNoticeProps): React.ReactElement {
  const testId = `${side}-lifecycle-recovery`;
  return (
    <Notice
      tone="info"
      className="mb-3"
      action={
        recovery.actionable && (
          <Button
            ref={buttonRef}
            type="button"
            variant="primary"
            data-testid={testId}
            data-recovery-code={recovery.code}
            onClick={onClear}
          >
            {recovery.label}
          </Button>
        )
      }
    >
      <p data-testid={`${testId}-description`}>{recovery.description}</p>
      {/*
        What the SERVER said to do, verbatim - as information, never as the
        button's label. The authority's actions are strings like
        `resync-to-active-head`, and the control only clears a local hint, so
        labelling the button with the instruction would promise a movement
        pressing it cannot perform (finding #93).
      */}
      {recovery.serverAction && (
        <p
          data-testid={`${testId}-server-action`}
          data-server-action={recovery.serverAction}
          className="text-text-theme-secondary mt-1"
        >
          Server instruction: {recovery.serverAction}
        </p>
      )}
      {!recovery.actionable && (
        <p
          data-testid={`${testId}-wait`}
          data-recovery-code={recovery.code}
          className="mt-2 font-medium"
        >
          {recovery.label}
        </p>
      )}
    </Notice>
  );
}
