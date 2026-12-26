/**
 * The Hidden Information setting of a match: whether the sides see everything,
 * and if not, the most any of them learns about an enemy unit.
 */
import type { IGameConfig } from '@/types/gameplay/GameSessionUnitTypes';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { FOG_DETAILS, type FogDetail } from '@/types/gameplay/FogView';

import { hiddenDeployRow } from './hiddenDeployRow';

/** The most a side learns about an enemy unit it finds. */
const LABELS: Readonly<Record<FogDetail, string>> = {
  exact: 'On: Everything',
  identified: 'On: Rough Condition',
  contact: 'On: Position Only',
};

/** Select options, from everything open to the least known. */
export const HIDDEN_INFORMATION_OPTIONS: readonly {
  readonly value: FogDetail | '';
  readonly label: string;
}[] = [
  { value: '', label: 'Off: Everyone Sees Everything' },
  ...[...FOG_DETAILS]
    .reverse()
    .map((value) => ({ value, label: LABELS[value] })),
];

export const HIDDEN_INFORMATION_HELP =
  "Enemy units stay hidden until one of your side's units sees them. A unit first shows as a contact, and you learn more each phase it stays in sight, up to the level chosen here. The sides start far apart at the map edge; on a small map they may still see each other at once. Each player chooses their own units in the lobby, and nobody else sees them.";

/** For a battle against the computer that the player fights. */
export const HIDDEN_INFORMATION_SOLO_HELP =
  'An enemy shows once one of your units sees it, and you learn more each phase, up to the level chosen here. The setup still lists the enemy units. An order cannot be taken back. Battles you only watch or auto-resolve hide nothing.';

/**
 * Why these seats cannot stand, or null when they can. With hidden information
 * a player on two sides would see what each of them knows, so there everyone
 * holds seats of one side at most.
 */
export function oneSideEachRefusal(
  seats: readonly Pick<IMatchSeat, 'side' | 'occupant'>[],
  { fogOfWar }: Pick<IGameConfig, 'fogOfWar'>,
): string | null {
  if (!fogOfWar) return null;
  const sideOf = new Map<string, string>();
  for (const { side, occupant } of seats) {
    if (!occupant) continue;
    if ((sideOf.get(occupant.playerId) ?? side) !== side)
      return 'With hidden information each player holds one side.';
    sideOf.set(occupant.playerId, side);
  }
  return null;
}

/** Whether a match set up like this hides anything. */
export const hidesInformation = ({
  hiddenInformation = '',
}: {
  readonly hiddenInformation?: string;
}): boolean => hiddenInformationOf(hiddenInformation).fogOfWar === true;

/** The setting as a match and its battle store it. */
export type HiddenInformation = Pick<IGameConfig, 'fogOfWar' | 'fogDetail'>;

export function hiddenInformationOf(value: string): HiddenInformation {
  const detail = FOG_DETAILS.find((each) => each === value);
  return detail ? { fogOfWar: true, fogDetail: detail } : { fogOfWar: false };
}

/**
 * What a battle against the computer that the player fights opens with;
 * undefined when nothing is hidden. Who only watches a battle sees both sides.
 */
export function soloHiddenOpening(
  detail: FogDetail | null | undefined,
  mapRadius: number,
): Pick<IGameConfig, 'fogOfWar' | 'fogDetail' | 'deployRow'> | undefined {
  return detail
    ? {
        ...hiddenInformationOf(detail),
        deployRow: hiddenDeployRow(mapRadius),
      }
    : undefined;
}

/** One line for the lobby and the setup page, or nothing when it is off. */
export function hiddenInformationSummary({
  fogOfWar,
  fogDetail = 'exact',
}: Pick<IGameConfig, 'fogOfWar' | 'fogDetail'>): string | undefined {
  return fogOfWar
    ? `Hidden Information, ${LABELS[fogDetail].replace('On: ', '')}`
    : undefined;
}
