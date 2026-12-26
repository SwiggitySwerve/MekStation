/** Cover evidence shared by the firing forecast and the recorded shot.
 */
import type { IToHitModifier } from '@/types/gameplay';

import { getProbability } from '@/utils/gameplay/toHit/aggregation';
import {
  canonicalModifierKey,
  parseModifierBreakdown,
} from '@/utils/gameplay/toHit/calculationAudit.modifiers';

export enum ShotCoverKind {
  PartialCover = 'partial-cover',
  HullDown = 'hull-down',
  LightWoods = 'light-woods',
  HeavyWoods = 'heavy-woods',
  Smoke = 'smoke',
  WoodsAndSmoke = 'woods-and-smoke',
  Terrain = 'terrain',
}

export interface IShotCover {
  readonly kind: ShotCoverKind;
  readonly label: string;
  readonly value: number;
}

const ABSORBING = new Set([ShotCoverKind.PartialCover, ShotCoverKind.HullDown]);

const TERRAIN_DESCRIPTIONS: readonly [string, ShotCoverKind, string][] = [
  ['woods and smoke', ShotCoverKind.WoodsAndSmoke, 'Woods and smoke'],
  ['light woods', ShotCoverKind.LightWoods, 'Light woods'],
  ['heavy woods', ShotCoverKind.HeavyWoods, 'Heavy woods'],
  ['jungle and smoke', ShotCoverKind.WoodsAndSmoke, 'Jungle and smoke'],
  ['light jungle', ShotCoverKind.LightWoods, 'Light jungle'],
  ['heavy jungle', ShotCoverKind.HeavyWoods, 'Heavy jungle'],
  ['ultra heavy jungle', ShotCoverKind.HeavyWoods, 'Ultra heavy jungle'],
  ['light smoke', ShotCoverKind.Smoke, 'Light smoke'],
  ['heavy smoke', ShotCoverKind.Smoke, 'Heavy smoke'],
];

function coverFromModifier(modifier: IToHitModifier): IShotCover | null {
  const { value } = modifier;
  if (
    modifier.source !== 'terrain' ||
    !Number.isSafeInteger(value) ||
    value <= 0
  )
    return null;
  const key = canonicalModifierKey(modifier);
  if (key === 'partial_cover')
    return { kind: ShotCoverKind.PartialCover, label: 'Partial cover', value };
  if (key === 'hull_down')
    return { kind: ShotCoverKind.HullDown, label: 'Hull down', value };
  if (key !== 'target_terrain') return null;
  const text = modifier.description?.toLowerCase() ?? '';
  // Terrain named together with other terrain has no kind of its own.
  const known = TERRAIN_DESCRIPTIONS.find(([phrase]) =>
    text.startsWith(`target in ${phrase}:`),
  );
  return known
    ? { kind: known[1], label: known[2], value }
    : { kind: ShotCoverKind.Terrain, label: 'Target terrain', value };
}

interface IShotCoverReadings {
  readonly entries: readonly IShotCover[];
  readonly absorbing: readonly IShotCover[];
  readonly penalty: number;
  readonly terrain: readonly IShotCover[];
  readonly terrainPenalty: number;
  readonly openTargetNumber?: number;
}

/** Target terrain can change a roll. Only true cover can stop a hit.
 * A projected or recorded number must be backed by the complete, uncapped
 * modifier stack to explain which penalties made the difference. */
export function readShotCover(
  targetNumber: number | undefined,
  modifiers?: readonly IToHitModifier[],
): IShotCoverReadings {
  const entries = (modifiers ?? [])
    .map(coverFromModifier)
    .filter((entry): entry is IShotCover => entry !== null);
  const absorbing = entries.filter((c) => ABSORBING.has(c.kind));
  const terrain = entries.filter((c) => !ABSORBING.has(c.kind));
  const sum = (terms: readonly IShotCover[]) =>
    terms.reduce((total, c) => total + c.value, 0);
  const penalty = sum(absorbing);
  const terrainPenalty = sum(terrain);
  const openTargetNumber =
    entries.length &&
    targetNumber !== undefined &&
    getProbability(targetNumber) > 0 &&
    parseModifierBreakdown(modifiers).totalSum === targetNumber
      ? targetNumber - penalty - terrainPenalty
      : undefined;
  return {
    entries,
    absorbing,
    penalty,
    terrain,
    terrainPenalty,
    openTargetNumber,
  };
}
