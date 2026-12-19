/**
 * Single owner of the mapping from procedural sculpture/workshop part IDs (and
 * Atlas path prefixes) to canonical anatomical `SectionId` values.
 *
 * Spanning-part rules (design.md §E):
 * - Within one location, a part takes its most proximal section.
 * - Across locations, a part takes `BIPED_LOCATION_SECTION` of its most distal
 *   location so that location's loss removes it (e.g. pod arms -> FOREARM,
 *   CT+RT saddle -> RIGHT_TORSO).
 * - Core exception: full-width torso core boxes (`torso`, `torso-base`,
 *   `torso-top`) stay `CENTER_TORSO` so non-fatal side-torso loss keeps the core.
 *
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import type { IMechPart } from '../tabletop/mechKitParts';
import type { Accent } from './recipe';

import {
  SectionId as S,
  effectiveSection,
} from '../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '../tabletop/mechKitParts';
import { STUDY } from './recipe';
import { studyBuilders } from './voxelStudies/registry';

type Side = 'l' | 'r';

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '));
const mapIds = (
  entries: readonly (readonly [string, S])[],
): Readonly<Record<string, S>> => {
  const out: Record<string, S> = {};
  for (const [ids, section] of entries) {
    for (const id of ids.split(' ')) out[id] = section;
  }
  return out;
};

const CORE_EXCEPTION_IDS = words('torso torso-base torso-top');
const sideOf = (side: Side, left: S, right: S): S =>
  side === 'l' ? left : right;

/** Single owner of accent anchor -> SectionId for `buildModel.ts`. */
export function accentSection(anchor: Accent[0], side?: Side): S {
  switch (anchor) {
    case 'crown':
      return S.HEAD;
    case 'hips':
      return S.PELVIS;
    case 'left':
      return S.LEFT_TORSO;
    case 'right':
      return S.RIGHT_TORSO;
    case 'chest':
    case 'top':
    case 'back':
      return side ? sideOf(side, S.LEFT_TORSO, S.RIGHT_TORSO) : S.CENTER_TORSO;
  }
}

/** Cast Atlas (`sculpture/atlas/*`) uses hierarchical `Sculpt.frame` path IDs. */
function atlasPathSection(id: string): S | undefined {
  if (id.startsWith('pelvis/left/')) return S.LEFT_HIP;
  if (id.startsWith('pelvis/right/')) return S.RIGHT_HIP;
  if (id.startsWith('pelvis/')) return S.PELVIS;
  if (id.startsWith('skull/')) return S.HEAD;
  if (id.startsWith('left-leg/') || id.startsWith('right-leg/')) {
    const side: Side = id.startsWith('left-') ? 'l' : 'r';
    if (id.includes('/foot/')) return sideOf(side, S.LEFT_FOOT, S.RIGHT_FOOT);
    if (id.includes('/greave/')) return sideOf(side, S.LEFT_SHIN, S.RIGHT_SHIN);
    return sideOf(side, S.LEFT_THIGH, S.RIGHT_THIGH);
  }
  if (id.startsWith('torso/left/shoulder-')) return S.LEFT_SHOULDER;
  if (id.startsWith('torso/right/shoulder-')) return S.RIGHT_SHOULDER;
  if (id.startsWith('torso/left/')) return S.LEFT_TORSO;
  if (id.startsWith('torso/right/')) return S.RIGHT_TORSO;
  if (id.startsWith('torso/')) return S.CENTER_TORSO;
  if (id.startsWith('left-arm/') || id.startsWith('right-arm/')) {
    const side: Side = id.startsWith('left-') ? 'l' : 'r';
    if (id.includes('/pauldron/'))
      return sideOf(side, S.LEFT_SHOULDER, S.RIGHT_SHOULDER);
    if (id.includes('/forearm/hand/'))
      return sideOf(side, S.LEFT_HAND, S.RIGHT_HAND);
    if (id.includes('/forearm/'))
      return sideOf(side, S.LEFT_FOREARM, S.RIGHT_FOREARM);
    return sideOf(side, S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM);
  }
  return undefined;
}

/** Per-study overrides for asymmetric unsuffixed boxes and study `accent-N` IDs. */
const STUDY_OVERRIDES: Readonly<Record<string, Readonly<Record<string, S>>>> = {
  [STUDY.archer]: mapIds([
    ['accent-0 accent-1 gorget', S.CENTER_TORSO],
    ['accent-2 brim', S.HEAD],
    ['array-l array-cap-l array-hinge-l', S.LEFT_SHOULDER],
    ['array-r array-cap-r array-hinge-r', S.RIGHT_SHOULDER],
  ]),
  [STUDY.atlas]: mapIds([
    ['accent-0 trapezius-r', S.RIGHT_TORSO],
    ['accent-1 eye-r', S.HEAD],
    ['accent-2', S.CENTER_TORSO],
    ['grille trapezius-l', S.LEFT_TORSO],
    ['rack', S.LEFT_SHOULDER],
    [
      'pad pad-cheek pad-skirt pad-rim pad-dome pad-crown-in pad-stripe pad-crown-out',
      S.RIGHT_SHOULDER,
    ],
  ]),
  [STUDY.awesome]: mapIds([
    ['accent-0 accent-1', S.CENTER_TORSO],
    [
      'accent-2 gorget guard-l guard-r guard-cap-l guard-cap-r guard-lip-l guard-lip-r',
      S.HEAD,
    ],
    ['tube-band-l tube-tip-l', S.LEFT_FOREARM],
    ['muzzle tube-band-r tube-tip-r', S.RIGHT_FOREARM],
  ]),
  [STUDY.battlemaster]: mapIds([
    ['accent-0 accent-1 accent-2', S.CENTER_TORSO],
    ['grip', S.RIGHT_HAND],
    ['cannon shroud cannon-tip', S.RIGHT_FOREARM],
    ['rack rack-cap', S.LEFT_SHOULDER],
  ]),
  [STUDY.catapult]: mapIds([
    ['accent-0 accent-1 accent-2', S.CENTER_TORSO],
    ['snout', S.HEAD],
    ['array-l array-cap-l', S.LEFT_FOREARM],
    ['array-r array-cap-r', S.RIGHT_FOREARM],
  ]),
  [STUDY.griffin]: mapIds([
    ['accent-0 ring muzzle', S.RIGHT_FOREARM],
    ['accent-1', S.CENTER_TORSO],
    ['accent-2', S.HEAD],
    ['rack rack-cap', S.RIGHT_SHOULDER],
  ]),
  [STUDY.hunchback]: mapIds([
    ['accent-2 frame-l frame-r', S.HEAD],
    ['grille back-l back-sill back-lintel exhaust-well exhaust', S.LEFT_TORSO],
    [
      'accent-0 accent-1 back plate-r hump-seat hump-front hump-cap hump-stripe hump-flank',
      S.RIGHT_TORSO,
    ],
  ]),
  [STUDY.jenner]: mapIds([['accent-0 accent-1', S.CENTER_TORSO]]),
  [STUDY.kingCrab]: mapIds([
    ['accent-0 accent-2', S.CENTER_TORSO],
    ['accent-1', S.HEAD],
    ['rack-port', S.LEFT_SHOULDER],
  ]),
  [STUDY.locust]: mapIds([
    ['accent-0 accent-1 accent-2', S.CENTER_TORSO],
    ['flash-l', S.LEFT_FOREARM],
    ['flash-r', S.RIGHT_FOREARM],
  ]),
  [STUDY.marauder]: mapIds([
    ['accent-0 accent-2 panel panel-stripe', S.CENTER_TORSO],
    ['accent-1', S.HEAD],
    ['deck', S.LEFT_TORSO],
    ['mantle ridge saddle housing crest-stripe rise band tip', S.RIGHT_TORSO],
  ]),
  [STUDY.phoenixHawk]: mapIds([
    ['accent-0', S.HEAD],
    ['accent-1 accent-2 gorget', S.CENTER_TORSO],
    ['laser-l', S.LEFT_FOREARM],
  ]),
  [STUDY.rifleman]: mapIds([
    ['accent-0 accent-1 accent-2 gorget', S.CENTER_TORSO],
  ]),
  [STUDY.shadowHawk]: mapIds([
    ['accent-0 cannon-mount cannon-muzzle', S.LEFT_SHOULDER],
    ['accent-1 bore-3 bore-5', S.HEAD],
    ['accent-2', S.CENTER_TORSO],
    ['rack rack-face port-13 port-15', S.RIGHT_SHOULDER],
    ['emitter', S.RIGHT_FOREARM],
  ]),
  [STUDY.thunderbolt]: mapIds([
    [
      'accent-0 cowl-l cowl-r cowl-cap-l cowl-cap-r cowl-lip-l cowl-lip-r',
      S.HEAD,
    ],
    ['accent-1 mg', S.LEFT_FOREARM],
    ['accent-2', S.CENTER_TORSO],
    ['mantle-r cradle-r cradle-back-r rack rack-port', S.RIGHT_SHOULDER],
    ['cooling-r brace-r barrel-band barrel-tip', S.RIGHT_FOREARM],
    ['srm', S.RIGHT_TORSO],
    ['lens-9 lens-6 lens-low', S.LEFT_TORSO],
  ]),
  [STUDY.urbanmech]: mapIds([
    ['accent-0', S.HEAD],
    ['accent-1 breech-r rail-r bore-r', S.RIGHT_FOREARM],
    ['accent-2', S.CENTER_TORSO],
    ['cowl-r ring-r', S.RIGHT_SHOULDER],
    ['stub-barrel-l stub-tip-l', S.LEFT_FOREARM],
  ]),
  [STUDY.warhammer]: mapIds([
    ['accent-0', S.HEAD],
    ['accent-1 accent-2', S.CENTER_TORSO],
    ['lamp lamp-lens', S.LEFT_SHOULDER],
    ['bore-l coil-l', S.LEFT_FOREARM],
    ['bore-r coil-r', S.RIGHT_FOREARM],
  ]),
  [STUDY.wolverine]: mapIds([
    ['accent-0', S.HEAD],
    ['accent-1 tube-10 tube-7', S.LEFT_TORSO],
    ['accent-2 band', S.CENTER_TORSO],
    ['barrel muzzle', S.RIGHT_FOREARM],
  ]),
};

function studyOverride(recipeId: string, id: string): S | undefined {
  const exact = STUDY_OVERRIDES[recipeId]?.[id];
  if (exact) return exact;
  if (recipeId === STUDY.atlas) {
    if (id.startsWith('louvre-')) return S.LEFT_TORSO;
    if (id.startsWith('port-')) return S.LEFT_SHOULDER;
    if (id.startsWith('lip-')) return S.RIGHT_TORSO;
  }
  if (recipeId === STUDY.hunchback) {
    if (id.startsWith('exhaust-')) return S.LEFT_TORSO;
    if (id.startsWith('hump-') || id.startsWith('lip-')) return S.RIGHT_TORSO;
  }
  if (recipeId === STUDY.jenner && id.startsWith('port-'))
    return S.CENTER_TORSO;
  if (recipeId === STUDY.griffin && id.startsWith('port-'))
    return S.RIGHT_SHOULDER;
  if (recipeId === STUDY.battlemaster && id.startsWith('port-'))
    return S.LEFT_SHOULDER;
  if (
    recipeId === STUDY.marauder &&
    /^(inner|outer)(-band|-tip)?-[lr]$/.test(id)
  ) {
    return sideOf(id.slice(-1) as Side, S.LEFT_FOREARM, S.RIGHT_FOREARM);
  }
  if (recipeId === STUDY.rifleman && id.startsWith('bore-')) {
    const m = /-([lr])$/.exec(id);
    if (m) return sideOf(m[1] as Side, S.LEFT_FOREARM, S.RIGHT_FOREARM);
  }
  return undefined;
}

const LOWER_PELVIS = words(
  'pelvis belt buckle fauld groin skirt tail tasset tasset-rim',
);
const LOWER_THIGH = words('thigh hamstring joint knee pivot-cap');
const LOWER_SHIN = words(
  'shin greave calf splint tendon brace piston achilles fin-calf',
);
const LOWER_FOOT = words('foot toe claw talon spur heel counter instep ankle');

function lowerSection(id: string): S | undefined {
  if (LOWER_PELVIS.has(id)) return S.PELVIS;
  const sideMatch = /-([lr])$/.exec(id);
  if (!sideMatch) return undefined;
  const side = sideMatch[1] as Side;
  const base = id.slice(0, -2);
  if (base === 'hip' || base.startsWith('hip-'))
    return sideOf(side, S.LEFT_HIP, S.RIGHT_HIP);
  if (
    LOWER_THIGH.has(base) ||
    base.startsWith('thigh-') ||
    base.startsWith('knee-') ||
    base.startsWith('hock-')
  ) {
    return sideOf(side, S.LEFT_THIGH, S.RIGHT_THIGH);
  }
  if (
    LOWER_SHIN.has(base) ||
    base.startsWith('shin-') ||
    base.startsWith('tendon-')
  ) {
    return sideOf(side, S.LEFT_SHIN, S.RIGHT_SHIN);
  }
  if (
    LOWER_FOOT.has(base) ||
    base.startsWith('foot-') ||
    base.startsWith('toe-') ||
    base.startsWith('claw-') ||
    base.startsWith('heel-') ||
    base.startsWith('ankle-')
  ) {
    return sideOf(side, S.LEFT_FOOT, S.RIGHT_FOOT);
  }
  return undefined;
}

const UPPER_HEAD = words(
  'head visor eye glint hood mask jaw chin nose brow cheek cheek-low cheek-high neck nape cranium skull-back incisor beak beak-tip canopy skylight sill cap hatch crown lens mast-tip detail detail--1 detail-1 fin-crest',
);
const UPPER_HEAD_PAIRED = words(
  'sensors brow-edge brow-wing hood-side cheek jaw tooth temple jowl mullion ear lens-pod optic detail',
);
const UPPER_HAND_PAIRED = words(
  'hand palm wrist wrist-plate knuckles knuckle fingers thumb grip blade hammer',
);
const UPPER_FOREARM_PAIRED = words(
  'forearm bracer housing cuff shroud-deck pod box-rim buckler stripe nacelle-shroud muzzle',
);
const UPPER_ARM_PAIRED = words(
  'bicep bicep-band upper-arm elbow elbow-cap elbow-guard elbow-pin edge',
);
const UPPER_SHOULDER_PAIRED = words(
  'shoulder pauldron mantle pad slope rack rack-rim drum hub tower mouth spike fin fin-out turret tube sleeve post dish lens guard vent pivot deltoid yoke door hatch saddle saddle-rim hinge hinge-ring',
);
const UPPER_SIDE_TORSO_PAIRED = words(
  'rake sill breastplate breast pec flare intake buttress collar slab-cheek wing tip jet jet-bell jet-cap jet-nozzle baffle nozzle tank cap split flank flank-low flank-high side-plate side-skirt fender sweep rib skirt socket hull-jamb hoop bow roof-plate rear-plate exhaust nacelle bell vane vane-tip thruster antenna belly deck fin-back gun rack-tubes rack-trim trapezius gorget back',
);
const UPPER_CENTER_TORSO = words(
  'waist abdomen torso torso-base torso-top sternum belly bib chest chest-cap girdle keel kidney prow prow-cap mantle ridge deck aft-deck aft-cowl roof spine back-spine backpack pack pack-cap pack-plate exhaust hump shell shell-2 shell-3 crest flare grille intake-bar hull-rear hull-rear-top tail tail-skirt array array-rim array-boss mast-collar collar vent back barrel-band lid breastbone rim underbody bridge chin-rail rudder fin mast radar dorsal-cannon dorsal-mount reactor-glow wing-tail gorget',
);

function upperSection(id: string, isStudy: boolean): S | undefined {
  if (UPPER_HEAD.has(id)) return S.HEAD;
  if (UPPER_CENTER_TORSO.has(id)) return S.CENTER_TORSO;
  if (
    id.startsWith('vent') ||
    id.startsWith('exhaust-') ||
    id.startsWith('louvre-')
  ) {
    const m = /-([lr])$/.exec(id);
    return m
      ? sideOf(m[1] as Side, S.LEFT_TORSO, S.RIGHT_TORSO)
      : S.CENTER_TORSO;
  }
  const sideMatch = /-([lr])$/.exec(id);
  if (!sideMatch) {
    return id.startsWith('baffle-') || id.startsWith('barrel')
      ? S.CENTER_TORSO
      : undefined;
  }
  const side = sideMatch[1] as Side;
  const base = id.slice(0, -2);
  if (
    UPPER_HAND_PAIRED.has(base) ||
    base.startsWith('jaw-in') ||
    base.startsWith('jaw-out') ||
    base.startsWith('talon') ||
    base.startsWith('tine')
  ) {
    return sideOf(side, S.LEFT_HAND, S.RIGHT_HAND);
  }
  if (UPPER_HEAD_PAIRED.has(base) || (isStudy && base === 'rim')) return S.HEAD;
  if (
    UPPER_FOREARM_PAIRED.has(base) ||
    base.startsWith('forearm-') ||
    base.startsWith('pod-') ||
    base.startsWith('port') ||
    base.startsWith('barrel') ||
    /^sleeve-?\d/.test(base) ||
    (!isStudy && base === 'rim') ||
    (isStudy && base === 'rail')
  ) {
    return sideOf(side, S.LEFT_FOREARM, S.RIGHT_FOREARM);
  }
  if (UPPER_ARM_PAIRED.has(base))
    return sideOf(side, S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM);
  if (
    UPPER_SHOULDER_PAIRED.has(base) ||
    base.startsWith('shoulder-') ||
    base.startsWith('pauldron-') ||
    base.startsWith('pad-') ||
    base.startsWith('rack-port') ||
    base.startsWith('slat')
  ) {
    return sideOf(side, S.LEFT_SHOULDER, S.RIGHT_SHOULDER);
  }
  if (
    UPPER_SIDE_TORSO_PAIRED.has(base) ||
    base.startsWith('baffle-') ||
    base.startsWith('exhaust-') ||
    base.startsWith('louvre-') ||
    (!isStudy && base === 'rail')
  ) {
    return sideOf(side, S.LEFT_TORSO, S.RIGHT_TORSO);
  }
  return undefined;
}

/** Resolve the section of a single part (preserving an already-stamped section). */
export function resolvePartSection(
  recipeId: string,
  part: IMechPart & { readonly mount?: { readonly location?: unknown } },
): S | undefined {
  if (part.section !== undefined) return part.section;
  const mountLoc = part.mount?.location;
  if (typeof mountLoc === 'string') {
    const resolved = effectiveSection(
      undefined,
      mountLoc as Parameters<typeof effectiveSection>[1],
    );
    if (resolved) return resolved;
  }
  const { id } = part;
  if (id.includes('/')) {
    const pathSection = atlasPathSection(id);
    if (pathSection) return pathSection;
  }
  if (id.startsWith('fine-')) {
    const colon = id.indexOf(':');
    if (colon > 5) {
      return resolvePartSection(recipeId, { ...part, id: id.slice(5, colon) });
    }
  }
  const override = studyOverride(recipeId, id);
  if (override) return override;
  if (part.group === MechPartGroup.Lower) return lowerSection(id);
  return upperSection(id, studyBuilders.has(recipeId));
}

/** Tag every part in `parts` with its canonical `SectionId` without mutating
 * geometry fields, order, or IDs. Single owner of procedural part section tags. */
export function tagSections<T extends IMechPart>(
  recipeId: string,
  parts: readonly T[],
): T[] {
  return parts.map((part) => {
    const section = resolvePartSection(recipeId, part);
    if (section === undefined || part.section === section) return part;
    return { ...part, section };
  });
}

/** Lists part IDs tagged under the core exception (full-width CT/pelvis hulls
 * that stay `CENTER_TORSO` so non-fatal side-torso loss keeps the core). */
export function coreExceptionPartIds(
  _recipeId: string,
  parts: readonly IMechPart[],
): readonly string[] {
  return parts
    .filter(
      (part) =>
        part.section === S.CENTER_TORSO && CORE_EXCEPTION_IDS.has(part.id),
    )
    .map((part) => part.id);
}
