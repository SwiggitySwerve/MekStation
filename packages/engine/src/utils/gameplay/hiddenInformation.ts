/**
 * The Hidden Information setting of a match: whether the sides see everything,
 * and if not, the most either learns about an enemy unit.
 */
import type { IGameConfig } from '@/types/gameplay/GameSessionUnitTypes';

import { FOG_DETAILS, type FogDetail } from '@/types/gameplay/FogView';

import { DEFAULT_SENSOR_RANGE } from './visibility';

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
  "Enemy units stay hidden until one of your side's units sees them. A unit first shows as a contact, and you learn more each phase it stays in sight. The sides start at opposite map edges. The host chooses all 'Mechs, so the host knows what the enemy brings.";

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

/**
 * How far from the middle row the sides start when they may not see each
 * other: one row in from the map edge, or on the edge where one in would leave
 * them in sensor range. A map of radius 5 or less cannot keep them apart.
 */
export function hiddenDeployRow(mapRadius: number): number {
  const apart = 2 * (mapRadius - 1) > DEFAULT_SENSOR_RANGE;
  return apart ? mapRadius - 1 : Math.max(1, mapRadius);
}
