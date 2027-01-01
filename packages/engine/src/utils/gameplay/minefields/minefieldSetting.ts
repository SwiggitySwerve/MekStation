/**
 * The optional minefield setting of an encounter, a campaign battle and a
 * hosted match. Absent means no mines.
 */
import { z } from 'zod';

import type {
  IHexCoordinate,
  IHexGrid,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import { sizeOfGrid } from '@/utils/gameplay/boardShape';
import { rowWithin, startRowOf } from '@/utils/gameplay/deployRows';

import { hexDistance } from '../hexMath';
import { randomMinefields } from './randomMinefields';

export interface IMinefieldSetting {
  /** Hexes that hold a field. */
  readonly count: number;
  /** Damage a field does to whoever sets it off. */
  readonly density: number;
}

/** Everything a player can choose besides None. Few is Quick Game's modifier. */
export const MINEFIELD_CHOICES = [
  { id: 'few', label: 'Few', setting: { count: 8, density: 10 } },
  { id: 'many', label: 'Many', setting: { count: 16, density: 10 } },
] as const;

/** The options of a Minefields select; `''` is None. */
export const MINEFIELD_OPTIONS: readonly {
  readonly value: string;
  readonly label: string;
}[] = [
  { value: '', label: 'None' },
  ...MINEFIELD_CHOICES.map(({ id, label, setting }) => ({
    value: id,
    label: `${label} (${setting.count})`,
  })),
];

export const MINEFIELD_HELP =
  'Hidden fields between the sides. A unit that enters one can set it off and take damage.';

function findChoice(setting: IMinefieldSetting | null | undefined) {
  return MINEFIELD_CHOICES.find(
    (choice) =>
      choice.setting.count === setting?.count &&
      choice.setting.density === setting.density,
  );
}

/** The select value that shows this setting. */
export function minefieldChoiceId(
  setting: IMinefieldSetting | null | undefined,
): string {
  return findChoice(setting)?.id ?? '';
}

/** The setting a select value stands for; undefined for None. */
export function minefieldSettingOf(id: string): IMinefieldSetting | undefined {
  return MINEFIELD_CHOICES.find((choice) => choice.id === id)?.setting;
}

/** "Few Minefields", for a list of what was set up; undefined for None. */
export function minefieldSummary(
  setting: IMinefieldSetting | null | undefined,
): string | undefined {
  const choice = findChoice(setting);
  return choice && `${choice.label} Minefields`;
}

/** Only an offered choice is accepted, which also bounds the count. */
export const minefieldSettingSchema = z
  .strictObject({ count: z.number(), density: z.number() })
  .refine((setting) => findChoice(setting) !== undefined, {
    error: 'Unsupported minefield setting',
  });

/**
 * The fields a battle opens with: random hexes drawn from the battle's seed,
 * on their own random stream, clear of both deployment rows and the row in
 * front of each. A free-for-all has no rows: its fields keep clear of the
 * `starts` and the hexes around them. Undefined, with nothing drawn, without
 * a setting.
 */
export function layMinefields(
  grid: IHexGrid,
  seed: number,
  setting: IMinefieldSetting | null | undefined,
  deployRow = startRowOf('player', sizeOfGrid(grid)),
  starts?: readonly IHexCoordinate[],
): Record<string, IRepresentedMinefieldState> | undefined {
  if (!setting) return undefined;
  const { radius } = grid.config;
  // A small board deploys on its edge rows.
  const playerRow = rowWithin(deployRow, radius);
  const nearDeployment = Array.from(
    grid.hexes.values(),
    ({ coord }) => coord,
  ).filter((hex) =>
    starts
      ? starts.some((start) => hexDistance(hex, start) <= 1)
      : hex.r >= playerRow - 1 || hex.r <= 1 - playerRow,
  );
  return randomMinefields(
    grid,
    seed,
    setting.density,
    { count: setting.count },
    nearDeployment,
  );
}
