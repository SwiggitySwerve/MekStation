/**
 * The Hidden Information setting of a match: whether the sides see everything,
 * and if not, the most either learns about an enemy unit.
 */
import type { IGameConfig } from '@/types/gameplay/GameSessionUnitTypes';
import type { IMatchSeat, TeamLayout } from '@/types/multiplayer/Lobby';

import { FOG_DETAILS, type FogDetail } from '@/types/gameplay/FogView';
import { hasTwoSides } from '@/types/multiplayer/Lobby';

const LABELS: Readonly<Record<FogDetail, string>> = {
  exact: 'On: Everything About Units You Find',
  identified: 'On: Rough Condition of Units You Find',
  contact: 'On: Only the Position of Units You Find',
};

/** Select options, from everything open to the least known. */
export const HIDDEN_INFORMATION_OPTIONS: readonly {
  readonly value: FogDetail | '';
  readonly label: string;
}[] = [
  { value: '', label: 'Off: Both Sides See Everything' },
  ...[...FOG_DETAILS]
    .reverse()
    .map((value) => ({ value, label: LABELS[value] })),
];

export const HIDDEN_INFORMATION_HELP =
  "Enemy units stay hidden until one of your side's units sees them. A unit first shows as a contact, and you learn more each phase it stays in sight. The sides start at opposite map edges. Each player chooses their own unit in the lobby, and nobody else sees it.";

/** What each side knows is worked out for two sides, never for more. */
export function canHideInformation(layout: TeamLayout): boolean {
  return hasTwoSides(layout);
}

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
  layout,
  hiddenInformation = '',
}: {
  readonly layout: TeamLayout;
  readonly hiddenInformation?: string;
}): boolean =>
  canHideInformation(layout) &&
  hiddenInformationOf(hiddenInformation).fogOfWar === true;

export const HIDDEN_INFORMATION_NEEDS_TWO_SIDES =
  'Not available in a free-for-all: everyone sees every unit.';

/** The setting as a match and its battle store it. */
export function hiddenInformationOf(
  value: string,
): Pick<IGameConfig, 'fogOfWar' | 'fogDetail'> {
  const detail = FOG_DETAILS.find((each) => each === value);
  return detail ? { fogOfWar: true, fogDetail: detail } : { fogOfWar: false };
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
