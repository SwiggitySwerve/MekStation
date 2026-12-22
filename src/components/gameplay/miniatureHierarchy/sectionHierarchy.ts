import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';

/**
 * Canonical BattleMech anatomical section hierarchy, cascade omission
 * resolver, and effective-section mapping for hardpoints and fitted parts.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { combatLocationToMechLocation } from '@/types/gameplay/CombatAttackTypes';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { quadLegAtLocation } from '../quadLegLocation';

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
  FRONT_LEFT_THIGH = 'front-left-thigh',
  FRONT_LEFT_SHIN = 'front-left-shin',
  FRONT_LEFT_FOOT = 'front-left-foot',
  FRONT_RIGHT_THIGH = 'front-right-thigh',
  FRONT_RIGHT_SHIN = 'front-right-shin',
  FRONT_RIGHT_FOOT = 'front-right-foot',
  REAR_LEFT_THIGH = 'rear-left-thigh',
  REAR_LEFT_SHIN = 'rear-left-shin',
  REAR_LEFT_FOOT = 'rear-left-foot',
  REAR_RIGHT_THIGH = 'rear-right-thigh',
  REAR_RIGHT_SHIN = 'rear-right-shin',
  REAR_RIGHT_FOOT = 'rear-right-foot',
  CENTER_THIGH = 'center-thigh',
  CENTER_SHIN = 'center-shin',
  CENTER_FOOT = 'center-foot',
}

export interface ISectionNode {
  readonly id: SectionId;
  readonly parent: SectionId | null;
  /** Location whose loss removes this section's own parts. */
  readonly location: MechLocation;
}

export interface ILegChain {
  readonly location: MechLocation;
  readonly thigh: SectionId;
  readonly shin: SectionId;
  readonly foot: SectionId;
}

const BIPED_LEGS: readonly ILegChain[] = [
  {
    location: MechLocation.LEFT_LEG,
    thigh: SectionId.LEFT_THIGH,
    shin: SectionId.LEFT_SHIN,
    foot: SectionId.LEFT_FOOT,
  },
  {
    location: MechLocation.RIGHT_LEG,
    thigh: SectionId.RIGHT_THIGH,
    shin: SectionId.RIGHT_SHIN,
    foot: SectionId.RIGHT_FOOT,
  },
];
const QUAD_LEGS: readonly ILegChain[] = [
  {
    location: MechLocation.FRONT_LEFT_LEG,
    thigh: SectionId.FRONT_LEFT_THIGH,
    shin: SectionId.FRONT_LEFT_SHIN,
    foot: SectionId.FRONT_LEFT_FOOT,
  },
  {
    location: MechLocation.FRONT_RIGHT_LEG,
    thigh: SectionId.FRONT_RIGHT_THIGH,
    shin: SectionId.FRONT_RIGHT_SHIN,
    foot: SectionId.FRONT_RIGHT_FOOT,
  },
  {
    location: MechLocation.REAR_LEFT_LEG,
    thigh: SectionId.REAR_LEFT_THIGH,
    shin: SectionId.REAR_LEFT_SHIN,
    foot: SectionId.REAR_LEFT_FOOT,
  },
  {
    location: MechLocation.REAR_RIGHT_LEG,
    thigh: SectionId.REAR_RIGHT_THIGH,
    shin: SectionId.REAR_RIGHT_SHIN,
    foot: SectionId.REAR_RIGHT_FOOT,
  },
];
const CENTER_LEG: ILegChain = {
  location: MechLocation.CENTER_LEG,
  thigh: SectionId.CENTER_THIGH,
  shin: SectionId.CENTER_SHIN,
  foot: SectionId.CENTER_FOOT,
};
const TRIPOD_LEGS: readonly ILegChain[] = [...BIPED_LEGS, CENTER_LEG];

function legNodes(
  { location, thigh, shin, foot }: ILegChain,
  parent = SectionId.PELVIS,
): ISectionNode[] {
  return [
    { id: thigh, parent, location },
    { id: shin, parent: thigh, location },
    { id: foot, parent: shin, location },
  ];
}

const CORE: readonly ISectionNode[] = [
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
];

/** The original biped order, with every parent before its children. */
export const SECTION_TREE: readonly ISectionNode[] = [
  ...CORE,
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
  ...legNodes(BIPED_LEGS[0], SectionId.LEFT_HIP),
  {
    id: SectionId.RIGHT_HIP,
    parent: SectionId.PELVIS,
    location: MechLocation.CENTER_TORSO,
  },
  ...legNodes(BIPED_LEGS[1], SectionId.RIGHT_HIP),
];

const QUAD_LIMBS = QUAD_LEGS.flatMap((leg) => legNodes(leg));
const CENTER_LIMB = legNodes(CENTER_LEG);
const QUAD_TREE = [...CORE, ...QUAD_LIMBS];
const TRIPOD_TREE = [...SECTION_TREE, ...CENTER_LIMB];

function quadruped(configuration: MechConfiguration): boolean {
  return (
    configuration === MechConfiguration.QUAD ||
    configuration === MechConfiguration.QUADVEE
  );
}

export function sectionTreeForConfiguration(
  configuration: MechConfiguration,
): readonly ISectionNode[] {
  if (quadruped(configuration)) return QUAD_TREE;
  return configuration === MechConfiguration.TRIPOD
    ? TRIPOD_TREE
    : SECTION_TREE;
}

export function legChainsForConfiguration(
  configuration: MechConfiguration,
): readonly ILegChain[] {
  if (quadruped(configuration)) return QUAD_LEGS;
  return configuration === MechConfiguration.TRIPOD ? TRIPOD_LEGS : BIPED_LEGS;
}

export const BIPED_LOCATION_SECTION: Readonly<
  Partial<Record<MechLocation, SectionId>>
> = {
  [MechLocation.HEAD]: SectionId.HEAD,
  [MechLocation.CENTER_TORSO]: SectionId.CENTER_TORSO,
  [MechLocation.LEFT_TORSO]: SectionId.LEFT_TORSO,
  [MechLocation.RIGHT_TORSO]: SectionId.RIGHT_TORSO,
  [MechLocation.LEFT_ARM]: SectionId.LEFT_UPPER_ARM,
  [MechLocation.RIGHT_ARM]: SectionId.RIGHT_UPPER_ARM,
  ...Object.fromEntries(BIPED_LEGS.map((leg) => [leg.location, leg.thigh])),
};

const NODE_BY_ID: ReadonlyMap<SectionId, ISectionNode> = new Map(
  [...SECTION_TREE, ...QUAD_LIMBS, ...CENTER_LIMB].map((node) => [
    node.id,
    node,
  ]),
);

const LEG_ROOTS = new Map(
  [...QUAD_LEGS, CENTER_LEG].map((leg) => [leg.location, leg.thigh]),
);

// The presentation owner resolves both canonical labels and combat slots.
// MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, QuadMek.java:66-70,88-96,570-578.
const QUAD_LOCATION = new Map(
  QUAD_LEGS.map((leg) => [quadLegAtLocation(leg.location), leg.location]),
);

const MECH_LOCATION_VALUES: ReadonlySet<string> = new Set(
  Object.values(MechLocation),
);

function parseDestroyedLocation(
  raw: string,
  configuration: MechConfiguration,
): MechLocation | undefined {
  if (quadruped(configuration)) {
    const leg = quadLegAtLocation(raw);
    if (leg) return QUAD_LOCATION.get(leg);
  }
  const mapped: unknown = MECH_LOCATION_VALUES.has(raw)
    ? raw
    : combatLocationToMechLocation(raw as CombatLocation);
  return typeof mapped === 'string' ? (mapped as MechLocation) : undefined;
}

export function isSideTorso(section: unknown): boolean {
  return section === SectionId.LEFT_TORSO || section === SectionId.RIGHT_TORSO;
}

export function sectionParent(id: SectionId): SectionId | null {
  return NODE_BY_ID.get(id)?.parent ?? null;
}

/** `id` followed by every descendant, in canonical order. */
export function sectionSubtree(
  id: SectionId,
  configuration?: MechConfiguration,
): readonly SectionId[] {
  return resolveOmittedSections([id], configuration);
}

/** Union of the subtrees of `roots`, deduplicated, in canonical order. */
export function resolveOmittedSections(
  roots: Iterable<SectionId>,
  configuration?: MechConfiguration,
): readonly SectionId[] {
  const included = new Set<SectionId>(roots);
  if (included.size === 0) return [];
  // Direct section callers may identify a special leg without a body.
  const tree =
    configuration !== undefined
      ? sectionTreeForConfiguration(configuration)
      : QUAD_LIMBS.some((n) => included.has(n.id))
        ? QUAD_TREE
        : CENTER_LIMB.some((n) => included.has(n.id))
          ? TRIPOD_TREE
          : SECTION_TREE;
  const out: SectionId[] = [];
  for (const node of tree) {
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

/** Resolve disclosed combat slots and physical locations in this particular
 * body. Center torso destruction still represents a wreck. */
export function omittedSectionsForLocations(
  destroyed: readonly string[],
  configuration: MechConfiguration = MechConfiguration.BIPED,
): readonly SectionId[] {
  if (destroyed.length === 0) return [];
  const roots: SectionId[] = [];
  for (const raw of destroyed) {
    const loc = parseDestroyedLocation(raw, configuration);
    if (!loc || loc === MechLocation.CENTER_TORSO) continue;
    const root = effectiveSection(undefined, loc);
    if (root) roots.push(root);
  }
  return resolveOmittedSections(roots, configuration);
}

/** Returns `section` when defined and its owning location equals `location`;
 * otherwise returns the root of the named location's physical chain. */
export function effectiveSection(
  section: SectionId | undefined,
  location: MechLocation,
): SectionId | undefined {
  if (section !== undefined && NODE_BY_ID.get(section)?.location === location) {
    return section;
  }
  return LEG_ROOTS.get(location) ?? BIPED_LOCATION_SECTION[location];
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
