/**
 * The one line per side the Replay Library shows: "Lance Alpha (4200 BV, 4
 * units)". Kept as text, because the forces may be deleted later. A side
 * nobody can describe is an empty string.
 */
import type {
  IEncounter,
  IForceReference,
} from '@/types/encounter/EncounterInterfaces';
import type { IGameEvent, IGameUnit } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { encounterForceName } from '@/utils/encounterForceName';
import { plural } from '@/utils/formatting/plural';

type FightingUnit = Pick<IGameUnit, 'name' | 'side'>;

export interface IForceSummaries {
  readonly playerForceSummary: string;
  readonly opponentSummary: string;
}

const NAMES_SHOWN = 3;

function unitsSummary(units: readonly FightingUnit[]): string {
  if (units.length === 0) return '';
  const names = units.slice(0, NAMES_SHOWN).map((unit) => unit.name);
  const more = units.length - names.length;
  return `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''} (${plural(units.length, 'unit')})`;
}

function forceSummary(
  force: IForceReference | null | undefined,
  name: string | undefined,
  fighting: readonly FightingUnit[],
): string {
  if (!force) return unitsSummary(fighting);
  const count = plural(fighting.length || force.unitCount, 'unit');
  return `${name} (${force.totalBV} BV, ${count})`;
}

function generatedSummary({
  targetBV,
  targetBVPercent,
  faction,
  era,
}: NonNullable<IEncounter['opForConfig']>): string {
  const bv =
    targetBV != null
      ? `~${targetBV}`
      : targetBVPercent != null
        ? `~${targetBVPercent}%`
        : '?';
  return `Generated ${faction ?? era ?? 'OpFor'} (${bv} BV)`;
}

/**
 * Names the encounter's forces; a side without one is told by its units. The
 * encounter's own name is listed beside them, so theirs do not repeat it.
 */
export function encounterForceSummaries(
  encounter: Partial<
    Pick<IEncounter, 'name' | 'playerForce' | 'opponentForce' | 'opForConfig'>
  >,
  units: readonly FightingUnit[] = [],
): IForceSummaries {
  const { name = '', playerForce, opponentForce, opForConfig } = encounter;
  const nameOf = (side: 'player' | 'opponent') =>
    encounterForceName({ ...encounter, name }, side);
  const on = (side: GameSide) => units.filter((unit) => unit.side === side);
  const opponents = on(GameSide.Opponent);
  return {
    playerForceSummary: forceSummary(
      playerForce,
      nameOf('player'),
      on(GameSide.Player),
    ),
    opponentSummary:
      !opponentForce && opForConfig && opponents.length === 0
        ? generatedSummary(opForConfig)
        : forceSummary(opponentForce, nameOf('opponent'), opponents),
  };
}

/** Until December 2026 a side without a stored force was listed this way. */
export function isPlaceholderSummary(summary: unknown): boolean {
  return (
    typeof summary === 'string' &&
    /\(missing force\)$|^\(no opponent\)$/.test(summary)
  );
}

/** Fills a side that was never described from the units the opening records. */
export function recordedForceSummaries(
  opening: IGameEvent | null | undefined,
  stored: Partial<IForceSummaries> = {},
): IForceSummaries {
  const units = (opening?.payload as { units?: unknown } | undefined)?.units;
  const known = encounterForceSummaries(
    {},
    Array.isArray(units) ? (units as FightingUnit[]) : [],
  );
  const { playerForceSummary: player, opponentSummary: opponent } = stored;
  return {
    playerForceSummary:
      player && !isPlaceholderSummary(player)
        ? player
        : known.playerForceSummary,
    opponentSummary:
      opponent && !isPlaceholderSummary(opponent)
        ? opponent
        : known.opponentSummary,
  };
}
