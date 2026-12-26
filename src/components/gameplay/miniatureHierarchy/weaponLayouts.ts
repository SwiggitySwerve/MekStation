/**
 * One approved set of weapon slots relative to a primary attachment.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '../miniatureAssets/weapons/styles';
import type { MechPartMaterial } from '../tabletop/mechKitParts';
import type { FrameVec3, IFrame } from './frames';

export interface IWeaponSlot {
  readonly style: ModuleStyle;
  readonly frame: IFrame;
  /** A split launcher housing can share the bracket with a gun. */
  readonly plate?: {
    readonly width: number;
    readonly height: number;
    readonly front: number;
    readonly columns: number;
  };
}

export interface IWeaponLayout {
  readonly slots: readonly IWeaponSlot[];
  /** These guns fill one opening together: they take it before any single gun
   * does, in whatever order the loadout lists them. The first bank of a seat
   * for which all guns are there wins. Its `support` replaces the saddle. */
  readonly bank?: true;
  /** Local bearing block for a bracket whose weapons sit proud of the armor. */
  readonly support?: {
    readonly center: FrameVec3;
    readonly size: FrameVec3;
    readonly material: MechPartMaterial;
    readonly edge: number;
    readonly round: number;
  };
}

/** A free rack can pivot about the armor without changing its plug depth. */
export function launcherPivot(grade: number, heel: number): IFrame {
  const run = 1 / Math.hypot(1, grade);
  const rise = grade * run;
  return {
    origin: [0, heel * (1 - run), -heel * rise],
    forward: [0, run, rise],
    up: [0, -rise, run],
    scale: 1,
  };
}

/** Limit a raised-arm clearance correction to three degrees down. */
export const MAX_LAUNCHER_DIP = 3;

/** Style keys contain no separators. Count repetitions and ignore order
 * when identifying the bracket, then return each gun in loadout order. */
export function layoutKey(styles: readonly ModuleStyle[]): string {
  return styles.slice().sort().join('/');
}

export function weaponLayout(
  layouts: readonly IWeaponLayout[] | undefined,
  styles: readonly ModuleStyle[],
): IWeaponLayout | undefined {
  if (!layouts?.length || !styles.length) return;
  const key = layoutKey(styles);
  const layout = layouts.find(
    (l) => layoutKey(l.slots.map((s) => s.style)) === key,
  );
  if (!layout) return;
  const remaining = layout.slots.slice();
  return {
    ...layout,
    slots: styles.map(
      (style) =>
        remaining.splice(
          remaining.findIndex((s) => s.style === style),
          1,
        )[0],
    ),
  };
}

/** The first bank whose guns are all among these, by their places in the list. */
export function bankOf(
  layouts: readonly IWeaponLayout[] | undefined,
  styles: readonly ModuleStyle[],
): readonly number[] | undefined {
  for (const { bank, slots } of layouts ?? []) {
    if (!bank) continue;
    const taken = new Set<number>();
    for (const slot of slots) {
      const at = styles.findIndex((s, i) => s === slot.style && !taken.has(i));
      if (at < 0) break;
      taken.add(at);
    }
    if (taken.size === slots.length)
      return Array.from(taken).sort((a, b) => a - b);
  }
}
