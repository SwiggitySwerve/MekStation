/**
 * Chooses how the solo review replays a battle. A log that folds on its own
 * replays as recorded. The player's copy of a finished battle has no seed,
 * so its opening cannot be folded here; for that copy only, the server's
 * fold of the seeded opening is accepted when it matches this session's
 * opening (game, units, sides, deploy hexes and facings, recorded rules and
 * map records) and folding
 * the visible events from it reproduces the session's final state exactly.
 * Nothing is filled in: anything else is reported as not replayable.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import type {
  IGameCreatedPayload,
  IGameSession,
  IGameState,
} from '@/types/gameplay';

import { deriveReplayState } from '@/hooks/replay/useSharedReplayPlayer.helpers';
import { GameEventType, GameStatus } from '@/types/gameplay';
import { battleRuleEnabled } from '@/utils/gameplay/battleOpening';
import {
  deployOccupancyFor,
  deployPlacementsFor,
} from '@/utils/gameplay/deployPlacement';
import { deriveState } from '@/utils/gameplay/gameState';

export type SoloReplaySource =
  | { readonly kind: 'recorded' }
  | { readonly kind: 'verified-opening'; readonly openingState: IGameState }
  | { readonly kind: 'unavailable' };

/** Deep equality over JSON-shaped values; an undefined property counts as
 * absent, so a state that crossed a JSON transport still compares equal. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = (value: Record<string, unknown>) =>
    Object.keys(value).filter((key) => value[key] !== undefined);
  const leftKeys = keys(left);
  if (leftKeys.length !== keys(right).length) return false;
  return leftKeys.every(
    (key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]),
  );
}

function foldsWhole(session: IGameSession): boolean {
  try {
    deriveState(session.id, session.events);
    return true;
  } catch {
    return false;
  }
}

function hasSeed(config: object | undefined): boolean {
  return Object.hasOwn(config ?? {}, 'seed');
}

/** The deploy hex and facing GameCreated gives each unit; the shared
 * placement reader needs no seed. */
function placedAsRecorded(
  payload: IGameCreatedPayload,
  openingState: IGameState,
): boolean {
  let campaignDeployment: boolean;
  let occupancy: ReturnType<typeof deployOccupancyFor>;
  try {
    campaignDeployment = battleRuleEnabled(payload, 'campaignDeployment');
    occupancy = deployOccupancyFor(payload);
  } catch {
    return false;
  }
  const placements = deployPlacementsFor(
    payload.units,
    campaignDeployment ? payload.config.mapRadius : undefined,
    occupancy,
  );
  return payload.units.every(({ id }, index) => {
    const unit = openingState.units[id];
    return (
      unit !== undefined &&
      sameValue(unit.position, placements[index].position) &&
      unit.facing === placements[index].facing
    );
  });
}

function matchesOpening(
  session: IGameSession,
  openingState: IGameState,
): boolean {
  const [first] = session.events;
  if (first?.type !== GameEventType.GameCreated) return false;
  if (first.gameId !== session.id) return false;
  const payload = first.payload as IGameCreatedPayload;
  // Only the player's seedless copy needs a server fold; a seeded opening
  // replays through the ordinary reader or not at all.
  if (hasSeed(payload.config) || hasSeed(session.config)) return false;
  if (openingState.gameId !== session.id) return false;
  if (openingState.status !== GameStatus.Setup || openingState.turn !== 0)
    return false;

  const unitIds = Object.keys(openingState.units).sort();
  const sameIds = (ids: readonly string[]) =>
    sameValue([...ids].sort(), unitIds);
  if (!sameIds(payload.units.map(({ id }) => id))) return false;
  if (!sameIds(session.units.map(({ id }) => id))) return false;
  const sidesMatch = [...payload.units, ...session.units].every(
    ({ id, side }) => openingState.units[id]?.side === side,
  );
  if (!sidesMatch || !placedAsRecorded(payload, openingState)) return false;

  if (!sameValue(openingState.rangedRules, payload.config?.houseRules?.values))
    return false;
  const recorded = [
    [openingState.objectives, payload.objectives],
    [openingState.groundObjects, payload.groundObjects],
    [openingState.minefields, payload.minefields],
    [openingState.c3Network, payload.c3Network],
  ] as const;
  return recorded.every(
    ([held, written]) => written === undefined || sameValue(held, written),
  );
}

function reproducesFinalState(
  session: IGameSession,
  openingState: IGameState,
): boolean {
  try {
    const final = deriveReplayState(
      session.id,
      session.events,
      session.events.length - 1,
      openingState,
    );
    return sameValue(final, session.currentState);
  } catch {
    return false;
  }
}

/** Accepted only for a finished battle; the server supplies it then. */
function acceptsOpeningState(
  session: IGameSession,
  openingState: IGameState,
): boolean {
  return (
    session.currentState.status === GameStatus.Completed &&
    matchesOpening(session, openingState) &&
    reproducesFinalState(session, openingState)
  );
}

export function soloReplaySource(
  session: IGameSession,
  openingState?: IGameState,
): SoloReplaySource {
  if (foldsWhole(session)) return { kind: 'recorded' };
  if (openingState && acceptsOpeningState(session, openingState))
    return { kind: 'verified-opening', openingState };
  return { kind: 'unavailable' };
}
