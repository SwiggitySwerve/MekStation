/**
 * How many units one solo deployment can field. The check gives both sides the
 * same count; a drawn opponent is held to a count that passes it. Client-safe: the deployment form and the server's
 * review share these checks, so the form never proposes a review that the
 * formation or the launch placement must refuse.
 */
import { ForceType, getDefaultSlotCount } from '@/types/force';
import { GameSide } from '@/types/gameplay';
import { battleRadiusSchema } from '@/types/gameplay/BattleLimits';
import { type SizeLike, sizeFrom } from '@/utils/gameplay/boardShape';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';
import { itemAt } from '@/utils/indexed';

/** Formations whose slots can hold the whole selection, smallest first. */
const SOLO_FORMATIONS = [
  ForceType.Lance,
  ForceType.Company,
  ForceType.Battalion,
] as const;

/** The largest solo formation's slot count. */
export const SOLO_DEPLOYMENT_MAX_UNITS = getDefaultSlotCount(
  itemAt(SOLO_FORMATIONS, SOLO_FORMATIONS.length - 1),
);

/** Only a message derived from the numeric deployment limits may reach a player. */
export class SoloDeploymentCapacityError extends Error {
  private constructor(message: string) {
    super(message);
  }

  static check(count: number, size: SizeLike): void {
    const reason = soloDeploymentCapacityError(count, size);
    if (reason) throw new SoloDeploymentCapacityError(reason);
  }
}

/** The smallest formation that holds `count` units, if any does. */
export function soloFormationFor(count: number): ForceType | undefined {
  return SOLO_FORMATIONS.find((type) => getDefaultSlotCount(type) >= count);
}

/** Whether `count` units per side fit their deployment halves at launch. */
function sidesFit(count: number, size: SizeLike): boolean {
  const units = [GameSide.Player, GameSide.Opponent].flatMap((side) =>
    Array.from({ length: count }, () => ({ side })),
  );
  try {
    deployPlacementsFor(units, sizeFrom(size));
    return true;
  } catch {
    return false;
  }
}

/** How many units a side can place on a map of this size, up to `most`. */
export function sideRoom(size: SizeLike, most: number): number {
  let count = most;
  while (count > 1 && !sidesFit(count, size)) count -= 1;
  return count;
}

/**
 * Why `count` selected units cannot deploy on a map of this size, with
 * the change that fixes it, or undefined when the selection fits. Only a hexagon
 * is made larger by a number.
 */
export function soloDeploymentCapacityError(
  count: number,
  size: SizeLike,
): string | undefined {
  const { radius, halfWidth } = sizeFrom(size);
  if (count > SOLO_DEPLOYMENT_MAX_UNITS)
    return `Too many units for one formation. Choose at most ${SOLO_DEPLOYMENT_MAX_UNITS} units.`;
  if (count < 1 || !battleRadiusSchema.safeParse(radius).success) return;
  if (sidesFit(count, size)) return;
  let fewer = count - 1;
  while (fewer > 0 && !sidesFit(fewer, size)) fewer -= 1;
  const maxRadius = battleRadiusSchema.maxValue ?? radius;
  let larger = radius + 1;
  while (larger <= maxRadius && !sidesFit(count, larger)) larger += 1;
  const fixes = [
    fewer > 0 && `choose at most ${fewer} ${fewer === 1 ? 'unit' : 'units'}`,
    halfWidth === undefined &&
      larger <= maxRadius &&
      `set the map radius to at least ${larger} hexes`,
  ].filter(Boolean);
  const advice = fixes.join(' or ');
  return `Force does not fit its deployment zone.${advice && ` To deploy, ${advice}.`}`;
}
