import type { IGameSession } from '@/types/gameplay';
import type {
  IQuickGameInstance,
  IQuickGameUnit,
} from '@/types/quickgame/QuickGameInterfaces';

import { matchesQuickGameSession } from '@/stores/useQuickGameStore.helpers';
import { GameSide } from '@/types/gameplay';

/**
 * Display-only miniature mass for a live interactive Quick Game. Some
 * sessions omit unit tonnage; the Quick Game roster that launched the match
 * still carries it. A roster entry fills a gap only when the match, the
 * roster instance (`instanceId` = session unit `id`), the design
 * (`sourceUnitId` = `unitRef`) and the side all agree, and only for a session
 * unit with no tonnage of its own. The result feeds the map token adapter and
 * nothing else; it is never written into the session or any rule input.
 */
export function buildQuickGameTonnageFallback(
  game: IQuickGameInstance | null,
  session: IGameSession | null,
): Readonly<Record<string, number>> {
  if (
    !game ||
    game.activeTacticalSession?.mode !== 'interactive' ||
    !matchesQuickGameSession(game, session)
  ) {
    return {};
  }

  const roster = rosterByInstance([
    ...forceUnits(game.playerForce?.units, GameSide.Player),
    ...forceUnits(game.opponentForce?.units, GameSide.Opponent),
  ]);

  const fallback: Record<string, number> = {};
  for (const unit of session.units) {
    if (unit.tonnage !== undefined) continue;
    const entry = roster.get(unit.id);
    if (
      entry &&
      entry.side === unit.side &&
      entry.unit.sourceUnitId === unit.unitRef &&
      isDisplayableTonnage(entry.unit.tonnage)
    ) {
      fallback[unit.id] = entry.unit.tonnage;
    }
  }
  return fallback;
}

interface IRosterEntry {
  readonly unit: IQuickGameUnit;
  readonly side: GameSide;
}

function forceUnits(
  units: readonly IQuickGameUnit[] | undefined,
  side: GameSide,
): IRosterEntry[] {
  return (units ?? []).map((unit) => ({ unit, side }));
}

/** An instance id listed more than once is ambiguous and is dropped. */
function rosterByInstance(
  entries: readonly IRosterEntry[],
): ReadonlyMap<string, IRosterEntry> {
  const byInstance = new Map<string, IRosterEntry>();
  const duplicated = new Set<string>();
  for (const entry of entries) {
    const id = entry.unit.instanceId;
    if (byInstance.has(id)) duplicated.add(id);
    byInstance.set(id, entry);
  }
  for (const id of duplicated) byInstance.delete(id);
  return byInstance;
}

/** The token adapter validates mech tonnage; this only rejects non-masses. */
function isDisplayableTonnage(tonnage: unknown): tonnage is number {
  return typeof tonnage === 'number' && Number.isFinite(tonnage) && tonnage > 0;
}
