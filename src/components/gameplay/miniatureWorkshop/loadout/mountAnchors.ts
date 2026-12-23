/**
 * Original presentation surfaces. A unit file identifies the section and
 * allocation order. Exact offsets within a section are art direction.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IMountStyle } from './types';

import {
  MechPartGroup,
  MechPartMaterial as Paint,
  PartList,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { ATLAS_STUDY, MARAUDER_STUDY, STUDY } from '../recipe';
import { studyBuilders } from '../voxelStudies/registry';
import { depthAt } from './surfaces/frame';

export interface IMountSite {
  readonly host: IMechPart;
  /** Horizontal and vertical centre and available area in model space. */
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  readonly length: number;
  readonly mirror?: boolean;
  readonly support?: readonly IMechPart[];
  /** Space left for other fittings when a raised seat shares their plate. */
  readonly remaining?: IMountSite;
}

function site(
  host: IMechPart,
  width = host.size[0],
  height = host.size[2],
  length = 1,
): IMountSite {
  return { host, x: host.center[0], z: host.center[2], width, height, length };
}

type Section = ReadonlyMap<string, IMechPart>;
const upper = MechPartGroup.Upper;

function dorsal(): IMountSite {
  // A stepped seat connects the raised right-torso piece to the roof. It
  // belongs to that piece, so clearing or reversing it removes the seat.
  const list = new PartList();
  list
    .add('saddle', Paint.Frame, upper, [8, -5, 37], [4, 6, 6], 0)
    .add('cowl', Paint.Armor, upper, [8, -6, 43], [6, 8, 6], 0)
    .add('band', Paint.Trim, upper, [8, -6.5, 46.5], [4, 5, 1], 0)
    .add('stripe', Paint.Helmet, upper, [8, -6, 47.5], [4, 2, 1], 0);
  return { ...site(list.parts[1]!, 6, 6, 1.9), support: list.parts };
}

function shoulderArray(): IMountSite {
  const list = new PartList();
  list
    .add('plinth', Paint.Armor, upper, [-21, 1, 41], [10, 7, 6], 0)
    .add('cap', Paint.Trim, upper, [-21, 1, 44.5], [8, 6, 1], 0);
  return { ...site(list.parts[0]!, 9, 8, 0.87), support: list.parts };
}

/** Rest the removable housing on a named armor surface. Its placement follows
 * the sculpt if that surface moves. No housing remains on an empty chassis. */
function roof(
  host: IMechPart,
  width: number,
  height: number,
  depth: number,
  length = 0.9,
  x = host.center[0],
  y = host.center[1],
): IMountSite {
  const list = new PartList();
  const top = host.center[2] + host.size[2] / 2 + height;
  list.add(
    'plinth',
    Paint.Armor,
    host.group,
    [x, y, top - height / 2],
    [width, depth, height],
    0,
  );
  if (width >= 5)
    list.add(
      'cap',
      Paint.Trim,
      host.group,
      [x, y, top + 0.5],
      [width - 1, depth - 1, 1],
      0,
    );
  return {
    ...site(list.parts[0]!, width, height, length),
    support: list.parts,
  };
}

/** One exterior fitting per location can use a dedicated face or elevated
 * socket. Other fittings share the regular surface. */
export function raisedSite(
  reference: string,
  location: L,
  style: IMountStyle,
  parts: Section,
): IMountSite | undefined {
  const missile =
    style.family === 'missile' ||
    style.family === 'streak' ||
    style.family === 'rocket';
  const left = location === L.LEFT_TORSO;
  const right = location === L.RIGHT_TORSO;
  const side = left ? 'l' : 'r';
  switch (reference) {
    case MARAUDER_STUDY:
      return right ? dorsal() : undefined;
    case ATLAS_STUDY:
      return left && missile ? shoulderArray() : undefined;
    case STUDY.hunchback:
      if (right) return site(parts.get('hump-front')!, 9, 7, 1.1);
      break;
    case STUDY.wolverine:
      if (left && missile) {
        const torso = parts.get('torso')!;
        const row = { ...site(torso, 7, torso.size[2] / 2), x: -7.5 };
        const half = row.height / 2;
        return {
          ...row,
          length: 0.83,
          z: row.z + half,
          remaining: { ...row, z: row.z - half },
        };
      }
      if (location === L.HEAD)
        return roof(parts.get('hood')!, 2, 2, 6, 0.7, 5, 5);
      break;
    case STUDY.shadowHawk:
      if (left || (right && missile))
        return roof(parts.get('pad-' + side)!, 5, 4, 6, left ? 1.7 : 0.85);
      if (location === L.HEAD && missile)
        return roof(parts.get('brow')!, 3, 2, 4, 0.6, 4, 9);
      break;
    case STUDY.jenner:
      if (location === L.CENTER_TORSO && missile)
        return roof(parts.get('brow')!, 6, 3, 5, 0.83);
      break;
    case STUDY.archer:
      if (missile && (left || right))
        return roof(parts.get('saddle-rim-' + side)!, 8, 8, 8);
      break;
    case STUDY.catapult:
      if (missile && (location === L.LEFT_ARM || location === L.RIGHT_ARM)) {
        return roof(
          parts.get(location === L.LEFT_ARM ? 'pod-rim-l' : 'pod-rim-r')!,
          7,
          7,
          11,
        );
      }
      break;
    case STUDY.griffin:
      if (missile && right)
        return roof(parts.get('pad-fin-r')!, 7, 6, 8, 0.9, 15.5, 0);
      break;
    case STUDY.thunderbolt:
      if (missile && right) return roof(parts.get('mantle-r')!, 5, 6, 6);
      break;
    case STUDY.battlemaster:
      // The roof overhangs the body. A launcher there would cut through the bridge.
      if (missile && left) return roof(parts.get('pad-l')!, 5, 6, 8);
      break;
    case STUDY.warhammer:
      if (missile && right)
        return roof(parts.get('pauldron-ridge-r')!, 5, 5, 7);
      break;
    case STUDY.kingCrab:
      if (missile && left) return roof(parts.get('shoulder-cap-l')!, 5, 4, 6);
      break;
  }
  return undefined;
}

function arm(
  parts: Section,
  suffix: 'l' | 'r',
  reference: string,
  rear: boolean,
): IMountSite {
  const front =
    !rear && (parts.get('housing-' + suffix) ?? parts.get('bracer-' + suffix));
  const host =
    front ||
    parts.get('forearm-' + suffix) ||
    parts.get('pod-' + suffix) ||
    parts.get('shoulder-' + suffix) ||
    parts.get('mantle-' + suffix);
  if (host) {
    // The pincer tips turn inwards, leaving just four units between them.
    if (!rear && reference === STUDY.kingCrab)
      return { ...site(host, 4, 5, 1.1), mirror: suffix === 'l' };
    const arm =
      reference === MARAUDER_STUDY && !rear
        ? site(host, 9.5, 6, 1.55)
        : site(host, host.size[0] * 0.92, host.size[2] * 0.88, 1.1);
    return { ...arm, mirror: suffix === 'l' };
  }
  // A few armless frames have an arm allocation. Their outboard ports sit
  // at the lateral edge of the hull, separate from the torso row.
  const torso = parts.get('torso')!;
  return {
    ...site(torso, 3.3, 4),
    x: torso.size[0] * 0.43 * (suffix === 'l' ? -1 : 1),
    z: torso.center[2] + torso.size[2] * 0.29,
  };
}

const legKeys: Partial<Record<L, string>> = {
  [L.FRONT_LEFT_LEG]: 'lf',
  [L.FRONT_RIGHT_LEG]: 'rf',
  [L.REAR_LEFT_LEG]: 'lb',
  [L.REAR_RIGHT_LEG]: 'rb',
  [L.CENTER_LEG]: 'rear',
  [L.LEFT_LEG]: 'l',
  [L.RIGHT_LEG]: 'r',
};

export function mountSite(
  reference: string,
  parts: Section,
  location: L,
  rear: boolean,
): IMountSite | undefined {
  const torso = parts.get('torso')!;
  const atlas = reference === ATLAS_STUDY;
  const marauder = reference === MARAUDER_STUDY;
  switch (location) {
    case L.LEFT_ARM:
    case L.RIGHT_ARM:
      return arm(parts, location === L.LEFT_ARM ? 'l' : 'r', reference, rear);
    case L.LEFT_TORSO:
    case L.RIGHT_TORSO: {
      const dir = location === L.LEFT_TORSO ? -1 : 1;
      // These front plates share their section with raised vents or the cockpit.
      // Keep the whole fitting between them, including its outer trim.
      if (!rear) {
        if (reference === STUDY.hunchback)
          return dir < 0
            ? { ...site(torso, 7, 4), x: -6.5, z: 28.5 }
            : site(parts.get('plate-r')!);
        if (reference === STUDY.locust)
          return { ...site(torso, 4, 4), x: dir * 6, z: 31.5 };
        if (marauder) return { ...site(torso, 3, 4.5), x: dir * 10.5, z: 28.5 };
        if (reference === STUDY.jenner)
          return { ...site(torso, 5, 3.5), x: dir * 7.5, z: 25 };
        if (reference === STUDY.shadowHawk)
          return { ...site(torso, 4, 5), x: dir * 8, z: 26.5 };
        if (reference === STUDY.catapult)
          return { ...site(torso, 4.5, 5.5, 0.9), x: dir * 6.5, z: 31.5 };
        if (reference === STUDY.awesome)
          return { ...site(torso, 5.5, 5.5), x: dir * 6.25, z: 29 };
        if (reference === STUDY.kingCrab)
          return { ...site(torso, 6, 4.5), x: dir * 11.5, z: 22.5 };
        if (reference === STUDY.warhammer)
          return site(parts.get(dir < 0 ? 'rib-l' : 'rib-r')!);
      }
      if (atlas) return { ...site(torso, 7, 7, 0.86), x: dir * 7.5, z: 33.5 };
      return {
        ...site(torso, torso.size[0] * 0.31, torso.size[2] * 0.7),
        x: dir * torso.size[0] * 0.318,
        z: torso.center[2] - 0.55,
      };
    }
    case L.CENTER_TORSO:
    case L.FUSELAGE:
      // Place the full row under the cockpit, even on multi-weapon variants.
      if (!rear && (marauder || reference === STUDY.locust))
        return site(parts.get('chin')!, 6, 2, 0.82);
      if (!rear && reference === STUDY.warhammer)
        return site(parts.get('accent-1')!, 6, 4, 0.9);
      if (!rear && reference === STUDY.catapult)
        return { ...site(torso, 7, 4.5, 0.9), z: 30.5 };
      // The paired rear lasers sit on the outer face of the upper exhaust baffles.
      if (atlas && rear)
        return {
          ...site(parts.get('hump')!, 10, 5, 0.96),
          z: parts.get('baffle-36-r')!.center[2],
        };
      return {
        ...site(torso, torso.size[0] * 0.3, torso.size[2] * 0.52, 0.9),
        z: torso.center[2] - torso.size[2] * 0.16,
      };
    case L.HEAD:
    case L.NOSE: {
      if (!rear && reference === STUDY.awesome)
        return site(parts.get('chin')!, 3, 2, 0.6);
      const head = parts.get('head')!;
      const width = head.size[0] * 0.62;
      const height = head.size[2] * 0.44;
      const z = head.center[2] - height / 2;
      if (!rear && studyBuilders.has(reference)) {
        // The strip below the glass varies in height across the sculpts.
        const eye = parts.get('eye')!;
        const sill = eye.center[2] - eye.size[2] / 2;
        const available = sill - (head.center[2] - head.size[2] / 2);
        if (available > 0 && z + height / 2 > sill) {
          const span = Math.min(height, available);
          return { ...site(head, width, span, 0.64), z: sill - span / 2 };
        }
      }
      return { ...site(head, width, height, 0.64), z };
    }
    case L.LEFT_WING:
    case L.RIGHT_WING: {
      const wing = parts.get(location === L.LEFT_WING ? 'wing-l' : 'wing-r');
      return wing ? site(wing, 7, 3.2, 0.9) : undefined;
    }
    case L.AFT:
      return site(parts.get('rudder') ?? torso, 4, 5, 0.76);
    default: {
      const key = legKeys[location];
      if (!key) return;
      const leg = parts.get('joint-' + key);
      if (!leg) return;
      return site(leg, leg.size[0] * 0.86, leg.size[2] * 0.92, 0.73);
    }
  }
}

/** Walk from the host through contiguous armour at this point. This seats
 * the item against the outer skin even on tilted housings and layered backs.
 * Ignore unrelated limbs that happen to line up at the same screen position. */
export function mountingDepth(
  site: IMountSite,
  body: readonly IMechPart[],
  x: number,
  z: number,
  dir: number,
): number {
  const { host } = site;
  const section = depthAt(host, x, z) ?? depthAt(host, site.x, site.z);
  const edge = dir > 0 ? 1 : 0;
  let y = section?.[edge] ?? host.center[1] + (dir * host.size[1]) / 2;
  if (site.support) return y;
  const surfaces = body
    .flatMap((part) => {
      if (part.group !== host.group || part === host) return [];
      const segment = depthAt(part, x, z);
      return segment ? [segment] : [];
    })
    .sort((a, b) => dir * (a[1 - edge]! - b[1 - edge]!));
  for (const interval of surfaces) {
    if (dir * (interval[1 - edge]! - y) > 0.05) break;
    if (dir * (interval[edge] - y) > 0) y = interval[edge];
  }
  return y;
}
