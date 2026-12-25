/**
 * Present the controls of the acting side.
 * The parent supplies the current player's pending orders.
 */
import React, { useId } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';

import { GamePhase, type IGameSession } from '@/types/gameplay';

import type { SoloActivationOwner } from './soloBattleBoard.model';

import { panelClass } from '../soloUnitDisplay';
import { AdvanceControls, OpponentControls } from './SoloBattleControls';
import { advanceDetail } from './SoloBattlePanels';

const CONTROL_TITLE: Partial<Record<GamePhase, string>> = {
  [GamePhase.Movement]: 'Movement Orders',
  [GamePhase.WeaponAttack]: 'Weapon Attack',
  [GamePhase.PhysicalAttack]: 'Physical Attack',
};

interface ISoloTurnPanelProps {
  readonly session: IGameSession;
  readonly owner: SoloActivationOwner;
  readonly onOpponent: () => void;
  readonly busy: boolean;
  readonly onAction: (action: CampaignAction) => void;
  readonly children: React.ReactNode;
}

export function SoloTurnPanel({
  session,
  owner,
  onOpponent,
  busy,
  onAction,
  children,
}: ISoloTurnPanelProps): React.ReactElement {
  const controlsHeadingId = useId();
  const { phase } = session.currentState;
  const controls = (() => {
    if (owner === 'opponent')
      return <OpponentControls busy={busy} onOpponent={onOpponent} />;
    if (owner === 'none')
      return (
        <AdvanceControls
          busy={busy}
          detail={advanceDetail(phase)}
          onAction={onAction}
        />
      );
    return children;
  })();
  const controlsTitle =
    owner === 'opponent'
      ? 'Enemy Turn'
      : owner === 'player'
        ? (CONTROL_TITLE[phase] ?? 'Orders')
        : 'Phase Complete';

  return (
    <section aria-labelledby={controlsHeadingId} className={panelClass}>
      <h3
        id={controlsHeadingId}
        className="text-text-theme-primary mb-3 text-sm font-semibold"
      >
        {controlsTitle}
      </h3>
      {controls}
    </section>
  );
}
