/**
 * What the local owner, acting as the player, may hold of a solo campaign
 * battle: the props for SoloBattleBoard. The game is open-information, so
 * the board, units, rules and every revealed event pass through. The
 * opponent's tactical declarations stay sealed until the match-wire reveal
 * boundary, and the state is refolded from the visible events so a pending
 * declaration cannot surface through positions, locks or turnEvents.
 * The seed, the accepted dice records, the command history and the
 * opponent's combat profiles stay on the server.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { filterSealedChoices } from '@/lib/gameplay/sealedChoices';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import type { ICampaignBattle } from './campaignBattle';

import { campaignActivation } from './campaignAction';

export interface ISoloPlayerView {
  /** The visible history and the state folded from it. */
  readonly session: IGameSession;
  /** The player's own combat profiles. Never the opponent's. */
  readonly playerAdapted: readonly IAdaptedUnit[];
  /** Pending activation in the authoritative battle, or null. */
  readonly activeUnitId: string | null;
  /** The server's event count, for the next stale-action check. */
  readonly expectedEvents: number;
}

function withoutKey<T extends object>(value: T, key: string): T {
  if (!Object.hasOwn(value, key)) return value;
  return Object.fromEntries(
    Object.entries(value).filter(([name]) => name !== key),
  ) as T;
}

/** recoverBattleDice reads every payload `rolls` except MotiveDamaged's,
 * whose two dice are that event's own damage detail. */
function withoutDiceRecord(event: IGameEvent): IGameEvent {
  if (event.type === GameEventType.MotiveDamaged) return event;
  const payload = withoutKey(event.payload, 'rolls');
  return payload === event.payload ? event : { ...event, payload };
}

export function soloPlayerView(battle: ICampaignBattle): ISoloPlayerView {
  const { session, deployment } = battle;
  const { events, currentState } = session;
  const player = new Set(
    session.units
      .filter((unit) => unit.side === GameSide.Player)
      .map((unit) => unit.id),
  );
  const visible = filterSealedChoices(session, player).map(withoutDiceRecord);
  // The event-log owner folds from the verified opening, keeps the gaps
  // and serves the opening without its seed.
  return {
    session: hydrateGameSessionFromEvents(session.id, visible, {
      display: true,
    }),
    playerAdapted: deployment.playerAdapted,
    activeUnitId:
      currentState.status === GameStatus.Active
        ? campaignActivation(session)
        : null,
    expectedEvents: events.length,
  };
}
