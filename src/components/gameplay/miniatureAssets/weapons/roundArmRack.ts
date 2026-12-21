/**
 * A circular arm socket can carry a rack wider than half the square
 * backing. Keep the heel and muzzle planes measured along the bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '../../miniatureHierarchy/hardpoints';
import type { ModuleStyle } from './styles';

import { HardpointFacing } from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';

interface IModule {
  readonly style: ModuleStyle;
  readonly span?: number;
  readonly height?: number;
}

interface IRoundArmFit {
  readonly rack: number;
  readonly gain: number;
  readonly shift: number;
}

export function roundArmRack(
  seat: ISeatHardpoint,
  modules: readonly IModule[],
  fits: readonly number[],
  width: number,
  gap: number,
): IRoundArmFit | undefined {
  const fit = seat.barrelFit;
  if (
    !fit?.socketRadius ||
    !seat.customOnly ||
    seat.facing !== HardpointFacing.FRONT ||
    (seat.section !== SectionId.LEFT_FOREARM &&
      seat.section !== SectionId.RIGHT_FOREARM) ||
    seat.allowed ||
    seat.weaponLayouts ||
    seat.collarFront === undefined ||
    fit.estimated ||
    fit.sleeveWells ||
    fit.housingScale !== undefined ||
    fit.rim ||
    modules.length !== 2 ||
    width * 2 !== fit.width
  )
    return;
  const rack = modules.findIndex(
    ({ style }) =>
      style === 'missile.lrm.s3.r20' || style === 'missile.srm.s1.r4',
  );
  if (rack === -1) return;
  const other = modules[1 - rack].style;
  if (
    other !== 'laser.s2' &&
    !(other === 'pulse.s2' && modules[rack].style === 'missile.lrm.s3.r20')
  )
    return;

  // Keep the original inter-weapon gap and reserve one such gap from
  // the radius. Move only the laser outward, by half the width gained.
  const target = fit.socketRadius - gap;
  const original = width - gap;
  const shift = (target - original) / 2;
  if (shift <= 0 || shift >= width / 2) return;
  const gain = target / original;
  for (const [i, { span, height }] of modules.entries()) {
    if (!span || !height || Math.abs(span * fits[i] - original) > 1e-6) return;
    const scale = fits[i] * (i === rack ? gain : 1);
    // Both heels must stay centered on the original plate. Bound every
    // housing corner in the circle, including raised sights and ribs.
    const center = width / 2 + (i === rack ? 0 : shift);
    if (
      scale > 1 ||
      Math.hypot(center + (span * scale) / 2, (height * scale) / 2) >=
        fit.socketRadius
    )
      return;
  }
  return { rack, gain, shift };
}
