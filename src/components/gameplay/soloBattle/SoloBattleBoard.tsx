/**
 * SoloBattleBoard — the human side of an active solo campaign battle, of any
 * age: a battle from before the turns by unit opens on the same screen.
 *
 * The board is presentational: it shows the server's session, collects the
 * player's choices and proposes CampaignActions through props. It never
 * resolves an action, drives an engine, fetches or navigates. The parent owns
 * transport, feedback, rules, outcomes and resume.
 */
import React, { useEffect, useMemo, useRef } from 'react';

import type { ISoloCombatProfile } from '@/lib/battle-session/soloRoster';
import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { IGameSession } from '@/types/gameplay';

import { soloPlayerEvents } from '@/lib/battle-session/sealedChoices';
import { projectSoloRoster } from '@/lib/battle-session/soloRoster';
import { GameSide, GameStatus } from '@/types/gameplay';
import { scrollArrivalToTop } from '@/utils/scrollParent';

import {
  BattleAction,
  BattleMessage,
  BattleWindow,
} from '../compactBattle/BattleWindow';
import { DeclareResultControl } from '../DeclareResultControl';
import { ServerBattle } from '../serverBattle/ServerBattle';
import { unitNames } from '../soloUnitDisplay';
import { BattleMenu } from './SoloBattlePanels';

const CONCEDE_ACTION: CampaignAction = { kind: 'Concede', side: 'player' };

export interface ISoloBattleBoardProps {
  readonly frozenRules?: React.ReactNode;
  readonly onReturn?: () => void;
  readonly error?: string;
  readonly onReload?: () => void;
  /** Server-authoritative session. Only an active battle renders. */
  readonly session: IGameSession;
  /** The player's adapted units: weapons and movement for the planners. */
  readonly playerAdapted: readonly ISoloCombatProfile[];
  /** Unit whose activation is pending, or null between activations. */
  readonly activeUnitId: string | null;
  /** True while the parent waits for the server. Disables proposals. */
  readonly busy: boolean;
  /** Propose one player action to the server. */
  readonly onAction: (action: CampaignAction) => void;
  /** Ask the server to resolve the pending enemy activation. */
  readonly onOpponent: () => void;
  /** Ask the server to finish the battle automatically. */
  readonly onSimulate: () => void;
}

/**
 * Launch and resume replace the desk inside Layout's scrolling <main>, so
 * the battle would open at the desk's scroll offset with its title and map
 * above the fold. Align the scroller once, when the board first appears;
 * actions, server replies and re-renders never move it, and focus stays
 * where it was.
 */
function useArrivalScroll() {
  const board = useRef<HTMLElement>(null);
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !board.current) return;
    arrived.current = true;
    scrollArrivalToTop(board.current);
  });
  return board;
}

/** Presentational: it proposes CampaignActions through props and never
 * resolves an action, drives an engine, fetches or navigates. */
export function SoloBattleBoard(
  props: ISoloBattleBoardProps,
): React.ReactElement | null {
  if (props.session.currentState.status !== GameStatus.Active) return null;
  return <LiveCampaignBattle {...props} />;
}

function LiveCampaignBattle({
  session,
  activeUnitId,
  playerAdapted,
  busy,
  onAction,
  onOpponent,
  onSimulate,
  frozenRules,
  onReturn,
  error,
  onReload,
}: ISoloBattleBoardProps) {
  const board = useArrivalScroll();
  const visible = useMemo(() => {
    // The server already folded the visible log. Removing an order here
    // would leave its effects in currentState, so refuse a mismatched view.
    if (soloPlayerEvents(session).length !== session.events.length) return null;
    const { tonnageByUnit } = projectSoloRoster(playerAdapted);
    const names = unitNames(session, tonnageByUnit);
    return {
      ...session,
      units: session.units.map((unit) => ({
        ...unit,
        name: names[unit.id] ?? unit.name,
      })),
    };
  }, [session, playerAdapted]);
  const problem = visible
    ? error
    : 'This battle view is out of sync. Reload to get the latest orders.';
  const notice = problem ? (
    <BattleMessage priority="blocked">
      <span>{problem}</span>
      {onReload && (
        <BattleAction
          icon="refresh"
          label="Reload Saved State"
          disabled={busy}
          onClick={onReload}
        />
      )}
    </BattleMessage>
  ) : undefined;
  if (!visible) return <BattleWindow at="round">{notice}</BattleWindow>;
  return (
    <section
      ref={board}
      aria-label="Solo Battle"
      aria-busy={busy}
      data-testid="solo-battle-board"
      className="relative h-full min-h-0 w-full"
    >
      <ServerBattle
        session={visible}
        playerSide={GameSide.Player}
        playerAdapted={playerAdapted}
        activeUnitId={activeUnitId}
        gate={
          busy
            ? { available: false, reason: 'Waiting for the campaign.' }
            : { available: true }
        }
        onOrder={onAction}
        onOpponent={onOpponent}
        notice={notice}
        mode="campaign"
        details={
          <>
            <BattleMenu
              matchId={session.id}
              busy={busy}
              onReturn={onReturn}
              onConcede={() => onAction(CONCEDE_ACTION)}
              onSimulate={onSimulate}
            />
            <DeclareResultControl
              session={session}
              side={GameSide.Player}
              authority="alone"
              enabled={!busy}
              onDeclare={(winner) =>
                onAction({ kind: 'DeclareResult', winner })
              }
            />
            {frozenRules}
          </>
        }
      />
    </section>
  );
}
