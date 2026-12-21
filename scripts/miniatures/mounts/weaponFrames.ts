/**
 * Recover calibrated child slots from approved brackets. Alternate poses
 * share a contact with the primary and never become extra custom seats.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SeatRole } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  layoutKey,
  type IWeaponSlot,
  type IWeaponLayout,
} from '@/components/gameplay/miniatureHierarchy/weaponLayouts';

import {
  CarrierKind,
  PrimitiveKind,
  composeFrames,
  invertFrame,
  resolvePlacements,
  type IMountRecipe,
  type ISeat,
  type IPlacement,
} from './contract';
import { isModuleStyle } from './weapons';

/** When a plate shares a bracket, only the occupied half belongs to the
 * launcher. Complete one-piece housings already use the seat's pod face. */
function bracketLayout(
  recipe: IMountRecipe,
  primary: ISeat,
  mounts: readonly IPlacement[],
  carrierId: string,
): IWeaponLayout | undefined {
  const bracket = recipe.carriers.find((c) => c.id === carrierId);
  if (bracket?.kind !== CarrierKind.Bracket) return;
  const toPrimary = invertFrame(primary.rest);
  const slots: IWeaponSlot[] = [];
  for (const gun of mounts) {
    const style = gun.module;
    const count = gun.mountIds.length;
    if (!isModuleStyle(style) || (!gun.carrier && count !== 1)) return;
    const frame = composeFrames(toPrimary, gun.frame);
    if (!gun.carrier) slots.push({ style, frame });
    else {
      const carrier = recipe.carriers.find((c) => c.id === gun.carrier);
      const plate = carrier?.primitives.find(
        (p) => p.kind === PrimitiveKind.Face,
      );
      if (
        !plate ||
        plate.kind !== PrimitiveKind.Face ||
        count !== (plate.split ? 2 : 1) ||
        !isLauncherStyle(style) ||
        plate.openings !== launcherOpenings(style) * count ||
        plate.columns % count !== 0
      )
        return;
      const { width, height, front, columns } = plate;
      // Split housings share a plane. Each launcher retains its own
      // occupied half, even when the whole plate sits below a seeker.
      for (let i = 0; i < count; i++) {
        const origin = applyFrame(frame, [
          ((i - (count - 1) / 2) * width) / count,
          0,
          0,
        ]);
        slots.push({
          style,
          frame: { ...frame, origin },
          plate: {
            width: width / count,
            height,
            front,
            columns: columns / count,
          },
        });
      }
    }
  }
  // A direct plug with no offset, rotation or rescaling is already exact.
  if (slots.length === 1) {
    const { origin, up, scale } = slots[0].frame;
    if (
      Math.hypot(...origin) < 1e-9 &&
      Math.abs(scale - 1) < 1e-9 &&
      Math.abs(up[2] - 1) < 1e-9
    )
      return;
  }
  // A bearing block is required for paired barrels projecting beyond
  // the armor and for a covered launcher opening occupied by a gun.
  if (slots.length > 1 || primary.profile.id === 'pod-face') {
    const block = bracket.primitives.find(
      (p) => p.kind === PrimitiveKind.Block && !p.studioOnly,
    );
    if (block?.kind !== PrimitiveKind.Block) return;
    const { center, size, material, edge, round } = block;
    const [x, y, z] = center,
      [w, d, h] = size;
    const front = y + d / 2;
    // A flush end cap can carry the plug beyond the main bearing. Extend
    // the bearing only through that contiguous, full-width contact.
    const cap = bracket.primitives.find(
      (p) =>
        p.kind === PrimitiveKind.Block &&
        !p.studioOnly &&
        p.material === material &&
        p.center[0] === x &&
        p.center[2] === z &&
        p.size[0] >= w &&
        p.size[2] >= h &&
        Math.abs(p.center[1] - p.size[1] / 2 - front) < 1e-8 &&
        slots.some(
          (s) =>
            s.frame.origin[1] >= front && s.frame.origin[1] < front + p.size[1],
        ),
    );
    const add = cap?.kind === PrimitiveKind.Block ? cap.size[1] : 0;
    return {
      slots,
      support: {
        center: [x, y + add / 2, z],
        size: [w, d + add, h],
        material,
        edge,
        round,
      },
    };
  }
  return { slots };
}

export function reviewedWeaponLayouts(
  recipe: IMountRecipe,
  primary: ISeat,
  sections: Readonly<Record<string, string>>,
  roles: Readonly<Record<string, SeatRole>>,
): IWeaponLayout[] | undefined {
  const alternates = new Set(
    recipe.seats
      .filter(
        (s) =>
          roles[s.id] === SeatRole.ALTERNATE &&
          s.location === primary.location &&
          sections[s.id] === sections[primary.id] &&
          s.parent === primary.parent &&
          s.facing === primary.facing &&
          s.support === primary.support &&
          s.rest.origin.every((n, i) => n === primary.rest.origin[i]),
      )
      .map((s) => s.id),
  );

  const approved = new Set(recipe.approvals.map((a) => a.assembly));
  const poses = new Map<string, IWeaponLayout | null>();
  for (const assembly of recipe.assemblies) {
    if (!approved.has(assembly.id)) continue;
    const placements = resolvePlacements(recipe, assembly).filter((p) => {
      const id = p.path.split('/')[0];
      return id === primary.id || alternates.has(id);
    });
    const mounted = placements.filter((p) => p.mountIds.length);
    if (!mounted.length) continue;
    const styles = mounted.flatMap((p) => p.mountIds.map(() => p.module));
    if (!styles.every(isModuleStyle)) continue;
    const key = layoutKey(styles);
    const root = placements.find(
      (p) => p.carrier && mounted.every((g) => g.path.startsWith(p.path + '/')),
    );
    const fit = root?.carrier
      ? bracketLayout(recipe, primary, mounted, root.carrier)
      : undefined;
    // Two approved assemblies can depict the same style at different
    // offsets. A conflicting or incomplete match stays on the generic fit.
    const previous = poses.get(key);
    poses.set(
      key,
      fit && (previous === undefined || isDeepStrictEqual(previous, fit))
        ? fit
        : null,
    );
  }
  const layouts = [...poses.values()].filter(
    (p): p is IWeaponLayout => p !== null,
  );
  return layouts.length ? layouts : undefined;
}
