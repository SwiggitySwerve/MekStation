/**
 * Compose an original miniature from an already authorized design snapshot.
 * Each instance contributes one group of solids, irrespective of the number
 * of cells or locations it occupies. Never infer a missing primary location.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IMechPart } from '../../tabletop/mechKitParts';
import type { IMiniatureRecipe } from '../recipe';
import type {
  IMiniatureLoadout,
  IMiniatureMount,
  IMountStyle,
  VoxelDetail,
} from './types';

import { buildWorkshopModel } from '../buildModel';
import { studyBuilders } from '../voxelStudies/registry';
import { detailBody } from './bodyDetail';
import { moduleGeometry } from './moduleGeometry';
import {
  mountSite,
  mountingDepth,
  raisedSite,
  type IMountSite,
} from './mountAnchors';
import { mountStyle } from './mountStyle';
import { fittingClearance } from './surfaces/frame';

export interface IEquippedPart extends IMechPart {
  readonly mount?: IMiniatureMount;
  readonly style?: IMountStyle;
}
interface IFitting {
  readonly mount: IMiniatureMount;
  readonly style: IMountStyle;
}
type Side = 'inside' | 'front' | 'back';
interface ISection {
  readonly location: MechLocation;
  readonly side: Side;
  readonly items: IFitting[];
}

function sections({ equipment, showInternals }: IMiniatureLoadout): ISection[] {
  const groups = new Map<string, ISection>();
  for (const mount of equipment) {
    const { location } = mount;
    if (!location) continue;
    const style = mountStyle(mount);
    if (style.internal && !showInternals) continue;
    const side: Side = style.internal
      ? 'inside'
      : mount.isRearMounted ||
          style.family === 'jump' ||
          location === MechLocation.AFT
        ? 'back'
        : 'front';
    const key = location + '/' + side;
    const group = groups.get(key) ?? { location, side, items: [] };
    group.items.push({ mount, style });
    groups.set(key, group);
  }
  return [...groups.keys()].sort().map((key) => groups.get(key)!);
}

/** Critical cells decide which bay is used. Unslotted equipment is
 * ordered by its stable instance ID. */
export function compareMounts(a: IMiniatureMount, b: IMiniatureMount): number {
  const bySlot = (a.slots?.[0] ?? Infinity) - (b.slots?.[0] ?? Infinity);
  if (bySlot) return bySlot;
  return a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0;
}

/** Fit the largest equal cells. Centre a short last row, and mirror arm
 * order so corresponding slots form a symmetric pair. */
function cell(site: IMountSite, count: number, index: number) {
  const { width, height } = site;
  const fit = (cols: number) =>
    Math.min(width / cols, height / Math.ceil(count / cols));
  let columns = 1;
  for (let c = 2; c <= count; c++) if (fit(c) >= fit(columns)) columns = c;
  const rows = Math.ceil(count / columns);
  const row = Math.floor(index / columns);
  const occupied = Math.min(columns, count - row * columns);
  const x =
    site.x +
    ((site.mirror ? -1 : 1) *
      ((index % columns) - (occupied - 1) / 2) *
      width) /
      columns;
  const z = site.z + (((rows - 1) / 2 - row) * height) / rows;
  return { x, z, pitch: fit(columns) };
}

function attach(
  output: IEquippedPart[],
  body: readonly IMechPart[],
  site: IMountSite,
  items: readonly IFitting[],
  side: Side,
  detail: VoxelDetail,
  orthogonal: boolean,
): void {
  const dir = side === 'back' ? -1 : 1;
  items.forEach(({ mount, style }, index) => {
    const { x, z, pitch } = cell(site, items.length, index);
    // Local parts live in a four-unit square. A small gutter prevents
    // coincident faces even with many identical items in the same section.
    const scale = Math.min(
      pitch * 0.235,
      style.internal ? 0.72 : site.support ? 2.1 : 0.95 + style.size * 0.28,
    );
    const length = style.internal
      ? Math.min(0.45, scale)
      : Math.min(site.length, scale * 1.5);
    const y = style.internal
      ? site.host.center[1] - length * 2
      : mountingDepth(site, body, x, z, dir) -
        dir * Math.min(length * 0.24, site.host.bevel * 0.5);
    const add = (part: IMechPart) =>
      output.push({
        ...part,
        group: site.host.group,
        id: 'fit/' + mount.instanceId + '/' + part.id,
        mount,
        style,
      });
    site.support?.forEach(add);
    const solids = moduleGeometry(style, detail).map((part): IMechPart => {
      const [u, v, w] = part.center;
      const [a, b, c] = part.size;
      return {
        ...part,
        center: [x + dir * u * scale, y + dir * v * length, z + w * scale],
        size: [a * scale, b * length, c * scale],
      };
    });
    // The centre ray seats the join. Clear the rest of the fitting against
    // stepped armor without moving the housing or the interior layer.
    const shift =
      orthogonal && !style.internal
        ? dir * fittingClearance(solids, body, dir)
        : 0;
    for (const solid of solids) {
      const [sx, sy, sz] = solid.center;
      add(shift ? { ...solid, center: [sx, sy + shift, sz] } : solid);
    }
  });
}

/** Shared mounting planes for the inspected frame and its smooth exterior. */
export function buildFittings(
  recipe: IMiniatureRecipe,
  loadout: IMiniatureLoadout,
  frame: readonly IMechPart[] = buildWorkshopModel(recipe, 'frame'),
): readonly IEquippedPart[] {
  const parts = new Map(frame.map((part) => [part.id, part]));
  const out: IEquippedPart[] = [];
  const orthogonal = studyBuilders.has(recipe.referenceId);
  for (const { location, side, items } of sections(loadout)) {
    items.sort((a, b) => compareMounts(a.mount, b.mount));
    // A raised seat carries a single fitting. Prefer the largest matching
    // silhouette, then the earliest occupied slot, with stable identity ties.
    let seat: IMountSite | undefined;
    if (side === 'front') {
      let chosen = -1;
      for (const [index, { style }] of items.entries()) {
        if (chosen >= 0 && items[chosen]!.style.size >= style.size) continue;
        const option = raisedSite(recipe.referenceId, location, style, parts);
        if (option) {
          seat = option;
          chosen = index;
        }
      }
      if (seat)
        attach(
          out,
          frame,
          seat,
          items.splice(chosen, 1),
          side,
          loadout.detail,
          orthogonal,
        );
    }
    if (!items.length) continue;
    const site =
      seat?.remaining ??
      mountSite(recipe.referenceId, parts, location, side === 'back');
    if (site) attach(out, frame, site, items, side, loadout.detail, orthogonal);
  }
  return out;
}

export function buildEquippedModel(
  recipe: IMiniatureRecipe,
  loadout: IMiniatureLoadout,
): readonly IEquippedPart[] {
  const frame = buildWorkshopModel(recipe, 'frame');
  const out: IEquippedPart[] = [
    ...frame,
    ...buildFittings(recipe, loadout, frame),
  ];
  // Reserve the equipment surfaces first. Interior inspection is a separate
  // layer, so toggling it never displaces a permanent plate or a fitting.
  const external = out.filter((p) => !p.style?.internal);
  const detailed = detailBody(external, recipe.referenceId, loadout.detail);
  return [...out, ...detailed.slice(external.length)];
}
