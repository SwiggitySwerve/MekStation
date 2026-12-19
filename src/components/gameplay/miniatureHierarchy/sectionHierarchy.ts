import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';

/**
 * Canonical biped BattleMech anatomical section hierarchy, cascade omission
 * resolver, and effective-section mapping for hardpoints and fitted parts.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { isBipedLocation } from '@/types/construction/MechConfigTypes';
import { combatLocationToMechLocation } from '@/types/gameplay/CombatAttackTypes';

export enum SectionId {
  PELVIS = 'pelvis',
  CENTER_TORSO = 'center-torso',
  HEAD = 'head',
  LEFT_TORSO = 'left-torso',
  RIGHT_TORSO = 'right-torso',
  LEFT_SHOULDER = 'left-shoulder',
  LEFT_UPPER_ARM = 'left-upper-arm',
  LEFT_FOREARM = 'left-forearm',
  LEFT_HAND = 'left-hand',
  RIGHT_SHOULDER = 'right-shoulder',
  RIGHT_UPPER_ARM = 'right-upper-arm',
  RIGHT_FOREARM = 'right-forearm',
  RIGHT_HAND = 'right-hand',
  LEFT_HIP = 'left-hip',
  LEFT_THIGH = 'left-thigh',
  LEFT_SHIN = 'left-shin',
  LEFT_FOOT = 'left-foot',
  RIGHT_HIP = 'right-hip',
  RIGHT_THIGH = 'right-thigh',
  RIGHT_SHIN = 'right-shin',
  RIGHT_FOOT = 'right-foot',
}

export interface ISectionNode {
  readonly id: SectionId;
  readonly parent: SectionId | null;
  /** Location whose loss removes this section's own parts. */
  readonly location: MechLocation;
}

/** Canonical order = enum order; every parent precedes its children. */
export const SECTION_TREE: readonly ISectionNode[] = [
  { id: SectionId.PELVIS, parent: null, location: MechLocation.CENTER_TORSO },
  {
    id: SectionId.CENTER_TORSO,
    parent: SectionId.PELVIS,
    location: MechLocation.CENTER_TORSO,
  },
  {
    id: SectionId.HEAD,
    parent: SectionId.CENTER_TORSO,
    location: MechLocation.HEAD,
  },
  {
    id: SectionId.LEFT_TORSO,
    parent: SectionId.CENTER_TORSO,
    location: MechLocation.LEFT_TORSO,
  },
  {
    id: SectionId.RIGHT_TORSO,
    parent: SectionId.CENTER_TORSO,
    location: MechLocation.RIGHT_TORSO,
  },
  {
    id: SectionId.LEFT_SHOULDER,
    parent: SectionId.LEFT_TORSO,
    location: MechLocation.LEFT_TORSO,
  },
  {
    id: SectionId.LEFT_UPPER_ARM,
    parent: SectionId.LEFT_SHOULDER,
    location: MechLocation.LEFT_ARM,
  },
  {
    id: SectionId.LEFT_FOREARM,
    parent: SectionId.LEFT_UPPER_ARM,
    location: MechLocation.LEFT_ARM,
  },
  {
    id: SectionId.LEFT_HAND,
    parent: SectionId.LEFT_FOREARM,
    location: MechLocation.LEFT_ARM,
  },
  {
    id: SectionId.RIGHT_SHOULDER,
    parent: SectionId.RIGHT_TORSO,
    location: MechLocation.RIGHT_TORSO,
  },
  {
    id: SectionId.RIGHT_UPPER_ARM,
    parent: SectionId.RIGHT_SHOULDER,
    location: MechLocation.RIGHT_ARM,
  },
  {
    id: SectionId.RIGHT_FOREARM,
    parent: SectionId.RIGHT_UPPER_ARM,
    location: MechLocation.RIGHT_ARM,
  },
  {
    id: SectionId.RIGHT_HAND,
    parent: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
  },
  {
    id: SectionId.LEFT_HIP,
    parent: SectionId.PELVIS,
    location: MechLocation.CENTER_TORSO,
  },
  {
    id: SectionId.LEFT_THIGH,
    parent: SectionId.LEFT_HIP,
    location: MechLocation.LEFT_LEG,
  },
  {
    id: SectionId.LEFT_SHIN,
    parent: SectionId.LEFT_THIGH,
    location: MechLocation.LEFT_LEG,
  },
  {
    id: SectionId.LEFT_FOOT,
    parent: SectionId.LEFT_SHIN,
    location: MechLocation.LEFT_LEG,
  },
  {
    id: SectionId.RIGHT_HIP,
    parent: SectionId.PELVIS,
    location: MechLocation.CENTER_TORSO,
  },
  {
    id: SectionId.RIGHT_THIGH,
    parent: SectionId.RIGHT_HIP,
    location: MechLocation.RIGHT_LEG,
  },
  {
    id: SectionId.RIGHT_SHIN,
    parent: SectionId.RIGHT_THIGH,
    location: MechLocation.RIGHT_LEG,
  },
  {
    id: SectionId.RIGHT_FOOT,
    parent: SectionId.RIGHT_SHIN,
    location: MechLocation.RIGHT_LEG,
  },
];

export const BIPED_LOCATION_SECTION: Readonly<
  Partial<Record<MechLocation, SectionId>>
> = {
  [MechLocation.HEAD]: SectionId.HEAD,
  [MechLocation.CENTER_TORSO]: SectionId.CENTER_TORSO,
  [MechLocation.LEFT_TORSO]: SectionId.LEFT_TORSO,
  [MechLocation.RIGHT_TORSO]: SectionId.RIGHT_TORSO,
  [MechLocation.LEFT_ARM]: SectionId.LEFT_UPPER_ARM,
  [MechLocation.RIGHT_ARM]: SectionId.RIGHT_UPPER_ARM,
  [MechLocation.LEFT_LEG]: SectionId.LEFT_THIGH,
  [MechLocation.RIGHT_LEG]: SectionId.RIGHT_THIGH,
};

const NODE_BY_ID: ReadonlyMap<SectionId, ISectionNode> = new Map(
  SECTION_TREE.map((node) => [node.id, node]),
);

const MECH_LOCATION_VALUES: ReadonlySet<string> = new Set(
  Object.values(MechLocation),
);

function parseDestroyedBipedLocation(raw: string): MechLocation | undefined {
  const mapped: unknown = MECH_LOCATION_VALUES.has(raw)
    ? raw
    : combatLocationToMechLocation(raw as CombatLocation);
  if (typeof mapped !== 'string') return undefined;
  if (!isBipedLocation(mapped as MechLocation)) return undefined;
  return mapped as MechLocation;
}

export function sectionParent(id: SectionId): SectionId | null {
  return NODE_BY_ID.get(id)?.parent ?? null;
}

/** `id` followed by every descendant, in canonical order. */
export function sectionSubtree(id: SectionId): readonly SectionId[] {
  const included = new Set<SectionId>([id]);
  const out: SectionId[] = [];
  for (const node of SECTION_TREE) {
    if (
      included.has(node.id) ||
      (node.parent !== null && included.has(node.parent))
    ) {
      included.add(node.id);
      out.push(node.id);
    }
  }
  return out;
}

/** Union of the subtrees of `roots`, deduplicated, in canonical order. */
export function resolveOmittedSections(
  roots: Iterable<SectionId>,
): readonly SectionId[] {
  const included = new Set<SectionId>(roots);
  if (included.size === 0) return [];
  const out: SectionId[] = [];
  for (const node of SECTION_TREE) {
    if (
      included.has(node.id) ||
      (node.parent !== null && included.has(node.parent))
    ) {
      included.add(node.id);
      out.push(node.id);
    }
  }
  return out;
}

/** Accepts CombatLocation strings ('left_arm', 'left_torso_rear', …) through
 * combatLocationToMechLocation, and MechLocation values. Ignores unknown
 * strings, 'center_torso*', 'center_leg' and non-biped locations. */
export function omittedSectionsForLocations(
  destroyed: readonly string[],
): readonly SectionId[] {
  if (destroyed.length === 0) return [];
  const roots: SectionId[] = [];
  for (const raw of destroyed) {
    const loc = parseDestroyedBipedLocation(raw);
    if (!loc || loc === MechLocation.CENTER_TORSO) continue;
    const root = BIPED_LOCATION_SECTION[loc];
    if (root) roots.push(root);
  }
  return resolveOmittedSections(roots);
}

/** Returns `section` when defined and its owning location equals `location`;
 * otherwise returns `BIPED_LOCATION_SECTION[location]`. */
export function effectiveSection(
  section: SectionId | undefined,
  location: MechLocation,
): SectionId | undefined {
  if (section !== undefined && NODE_BY_ID.get(section)?.location === location) {
    return section;
  }
  return BIPED_LOCATION_SECTION[location];
}

/** Returns `parts` itself, the same reference, when nothing is removed. */
export function omitSectionParts<T extends { readonly section?: SectionId }>(
  parts: readonly T[],
  omitted: readonly SectionId[],
): readonly T[] {
  if (omitted.length === 0 || parts.length === 0) return parts;
  const omittedSet = new Set(omitted);
  const filtered = parts.filter(
    (part) => part.section === undefined || !omittedSet.has(part.section),
  );
  return filtered.length === parts.length ? parts : filtered;
}
