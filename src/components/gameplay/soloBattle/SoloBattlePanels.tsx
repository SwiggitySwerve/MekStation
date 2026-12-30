/** The campaign proposals and exit share a row above the recorded rules. */
import React from 'react';

import { ConfirmedOrder } from '@/components/multiplayer/NetworkedConfirmedOrder';

import { BattleAction, BattleRow } from '../compactBattle/BattleWindow';
import { CONCEDE_SIDE_WARNING } from '../concessionCopy';

export function BattleMenu({
  busy,
  matchId,
  onConcede,
  onSimulate,
  onReturn,
}: {
  readonly busy: boolean;
  readonly matchId: string;
  readonly onConcede: () => void;
  readonly onSimulate: () => void;
  readonly onReturn?: () => void;
}): React.ReactElement {
  return (
    <BattleRow role="group" aria-label="Campaign actions">
      <ConfirmedOrder
        testId="solo-simulate"
        icon="quick"
        label="Finish with AI"
        title="Finish with AI?"
        body="AI plays all remaining rounds for both sides. You cannot take control back."
        confirmLabel="Confirm Finish with AI"
        dangerConfirm
        enabled={!busy}
        authorityKey={matchId}
        describedBy={undefined}
        onConfirm={() => onSimulate()}
      />
      <ConfirmedOrder
        testId="solo-concede"
        icon="concede"
        label="Concede Battle"
        title="Concede Battle?"
        body={CONCEDE_SIDE_WARNING}
        confirmLabel="Confirm Concede"
        dangerConfirm
        enabled={!busy}
        authorityKey={matchId}
        describedBy={undefined}
        onConfirm={() => onConcede()}
      />
      {onReturn && (
        <BattleAction
          icon="campaign"
          label="Return to Campaign"
          disabled={busy}
          onClick={() => onReturn()}
        />
      )}
    </BattleRow>
  );
}
