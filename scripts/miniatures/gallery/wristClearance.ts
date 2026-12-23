/**
 * Place an intact replacement below an overhanging palm. A clear muzzle
 * alone cannot rule out a collision with the side of a launcher box.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type { IWeaponLayout } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  MODULE_STYLES,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons/styles';
import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { wristRadius } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IStripMesh } from './stripMesh';

import { crosses, meshTree } from '../mounts/checks';
import { frontFace } from './stripCandidates';
import { createClearanceCheck } from './verifyClearance';

interface IWrist {
  readonly mesh: IStripMesh;
  readonly surfaces: readonly IMiniatureSurface[];
  readonly level: MountLevel;
  readonly sizing: IGunSizing;
  readonly hand: ReturnType<typeof meshTree>;
  readonly support: ReturnType<typeof meshTree>;
  readonly plate: number;
  readonly stock: ModuleStyle;
  readonly warnings: string[];
}

/** Try the closest positions first. A corner touching the plate is
 * insufficient. The heel center must still enter the measured shell. */
export function supportedDrop(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  {
    mesh,
    plate,
    level,
    sizing,
  }: Pick<IWrist, 'mesh' | 'plate' | 'level' | 'sizing'>,
  verifier: ReturnType<typeof createClearanceCheck>,
  clear: (rest: IFrame, gun: ReturnType<typeof meshTree>) => boolean,
  target?: number,
): IWeaponLayout | undefined {
  const fit = seat.barrelFit;
  if (!fit) return;
  const radius = wristRadius(fit.width, fit.height);
  for (let i = 1; i <= 16; i++) {
    const drop = (-radius * i) / 16;
    if (target !== undefined && target !== drop) continue;
    const frame = { ...IDENTITY_FRAME, origin: [0, 0, drop] as const };
    const layout = { slots: [{ style, frame }] };
    const candidate = { ...seat, weaponLayouts: [layout] };
    const hardware = seatHardware(candidate, [style], level, sizing);
    const rest = hardware.slotFrames?.[0];
    if (!rest || !clear(rest, meshTree(hardware.weapons[0]))) continue;
    const [x, , z] = applyFrame(rest, [0, HEEL_INSET, 0]);
    const hit = frontFace(mesh, undefined, x, z, 1);
    if (hit.shell !== plate || hit.depth <= rest.origin[1]) continue;
    if (!verifier.inspect({ seat: candidate, styles: [style] }).issues.length)
      return layout;
  }
}

export function clearWrist(
  seat: ISeatHardpoint,
  wrist: IWrist,
): ISeatHardpoint {
  const { mesh, surfaces, level, sizing, hand, support, plate } = wrist;
  const { stock, warnings } = wrist;
  const fit = seat.barrelFit;
  if (
    !fit ||
    fit.estimated ||
    fit.sleeveWells ||
    seat.weaponLayouts ||
    seat.allowed ||
    !seat.customOnly
  )
    return seat;
  const verifier = createClearanceCheck(surfaces, level, sizing);
  const layouts: IWeaponLayout[] = [];
  function replacement(style: ModuleStyle): IWeaponLayout | undefined {
    return supportedDrop(
      seat,
      style,
      { mesh, plate, level, sizing },
      verifier,
      (_, gun) => !crosses(hand, gun) && crosses(support, gun),
    );
  }
  for (const style of MODULE_STYLES) {
    const original = meshTree(
      seatHardware(seat, [style], level, sizing).weapons[0],
    );
    if (!crosses(hand, original) && crosses(support, original)) continue;
    const layout = style === stock ? undefined : replacement(style);
    if (layout) layouts.push(layout);
    else warnings.push('wrist-clearance:' + seat.id + '@' + style);
  }
  return layouts.length ? { ...seat, weaponLayouts: layouts } : seat;
}
