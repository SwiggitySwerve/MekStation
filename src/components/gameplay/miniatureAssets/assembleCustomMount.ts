/**
 * Pure runtime custom loadout hot-swap & section-destruction assembler on a
 * real artist bare body. Segments bare surfaces when sections are omitted,
 * mounts non-omitted exterior weapons onto eligible `PRIMARY` seats with
 * spacing fitted to each mount, and caps empty seats that lack a
 * retained artist door and require a cover.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IBarrelFit,
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../miniatureHierarchy/hardpoints';
import type { SectionId } from '../miniatureHierarchy/sectionHierarchy';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { IMiniatureSurface, MiniatureLevel } from './format';
import type { ModuleStyle } from './weapons';

import { segmentBodySurfaces } from '../miniatureHierarchy/bodySegmentation';
import {
  HardpointFacing,
  hardpointOmitted,
  needsEmptyCover,
} from '../miniatureHierarchy/hardpoints';
import { effectiveSection } from '../miniatureHierarchy/sectionHierarchy';
import { partsFromSurfaces } from './decode';
import { isKnownTonnage } from './knownTonnage';
import { customMountSeats, seatHardware } from './seatHardware';
import { isMeasuredBore, spaceLauncherPair } from './spaceLauncherPair';
import { merge } from './surfaces';
import { MountLevel } from './weaponGeometry';
import { isLauncherStyle, launcherOpenings } from './weapons/layout';
import { parseStyle } from './weapons/styles';
import { weaponModuleStyle } from './weaponStyle';

export interface ICustomWeaponPlacement {
  readonly instanceId: string;
  readonly hardpointId: string;
  readonly section: SectionId;
  readonly style: ModuleStyle;
}

export interface ICustomMountInput {
  readonly assetId: string;
  readonly level: MiniatureLevel;
  readonly bodySurfaces: readonly IMiniatureSurface[];
  readonly table: IChassisHardpointTable;
  readonly loadout: readonly IMiniatureMount[];
  readonly omittedSections?: readonly SectionId[];
  /** Repair the cuts of the omitted sections. Only the game asks for it. */
  readonly repair?: boolean;
}

export interface ICustomMountResult {
  readonly parts: readonly IAuthoredPart[];
  readonly surfaces: readonly IMiniatureSurface[];
  readonly placements: readonly ICustomWeaponPlacement[];
  /** Hardpoint IDs that received a flush cover plate because they were unoccupied. */
  readonly emptyCovers: readonly string[];
}

const EXACT_OPENINGS = 0;
/**
 * A tied bore must be this much wider and taller to pass to the weapon that
 * outranks its occupant; artist bores that differ by measuring noise keep
 * their pairs.
 */
const CLEARLY_LARGER_BORE = 1.25;

interface ISeatRequest {
  readonly mount: IMiniatureMount;
  readonly style: ModuleStyle;
  readonly ranked: readonly {
    readonly seat: ISeatHardpoint;
    readonly priority: number;
  }[];
  seat: ISeatHardpoint;
}

type MeasuredBore = ISeatHardpoint & { readonly barrelFit: IBarrelFit };

/** The size rule: a larger size class wins, but displaces no launcher. */
function winsBySize(request: ISeatRequest, partner: ISeatRequest): boolean {
  return (
    !isLauncherStyle(partner.style) &&
    parseStyle(request.style).size > parseStyle(partner.style).size
  );
}

/**
 * Whether the request should have the larger bore instead of its partner.
 * The heavier of two known, different tonnages wins, except that a gun never
 * takes the bore from a launcher that the size rule puts there: in the small
 * bore a large rack shrinks to a box that can run into the gun. Without two
 * such tonnages the size rule decides.
 */
function outranks(request: ISeatRequest, partner: ISeatRequest): boolean {
  const own = request.mount.weight;
  const other = partner.mount.weight;
  if (!isKnownTonnage(own) || !isKnownTonnage(other) || own === other)
    return winsBySize(request, partner);
  if (isLauncherStyle(request.style) && winsBySize(request, partner))
    return true;
  if (isLauncherStyle(partner.style) && winsBySize(partner, request))
    return false;
  return own > other;
}

/**
 * The smaller and the larger bore of a tied pair: the only two seats that
 * can take a weapon of one location and facing, both plain measured bores on
 * one section and motion group, of which one is clearly larger.
 */
export function tiedBores(
  seats: readonly ISeatHardpoint[],
): readonly [small: ISeatHardpoint, large: ISeatHardpoint] | undefined {
  if (seats.length !== 2) return;
  const [first, second] = seats;
  if (
    first.section !== second.section ||
    first.group !== second.group ||
    first.customOnly !== second.customOnly ||
    !isMeasuredBore(first) ||
    !isMeasuredBore(second) ||
    first.barrelFit.sleeveWells ||
    second.barrelFit.sleeveWells
  )
    return;
  if (clearlyLargerBore(first, second)) return [first, second];
  if (clearlyLargerBore(second, first)) return [second, first];
}

/**
 * The request's tied pair while it sits in the smaller bore and each bore has
 * a single occupant. Only a weapon that outranks the occupant of the larger
 * bore may take it.
 */
function tiedBorePair(
  request: ISeatRequest,
  requests: readonly ISeatRequest[],
  used: ReadonlyMap<ISeatHardpoint, number>,
) {
  const bores = tiedBores(request.ranked.map(({ seat }) => seat));
  if (!bores) return;
  const [small, large] = bores;
  if (request.seat !== small || used.get(small) !== 1 || used.get(large) !== 1)
    return;
  const partner = requests.find((r) => r.seat === large);
  if (!partner || !outranks(request, partner)) return;
  return { small, large, partner };
}

/** The barrel envelope is local to each seat, so compare in body units. */
function clearlyLargerBore(small: MeasuredBore, large: MeasuredBore) {
  const ratio = large.anchor.rest.scale / small.anchor.rest.scale;
  return (
    large.barrelFit.width * ratio >=
      small.barrelFit.width * CLEARLY_LARGER_BORE &&
    large.barrelFit.height * ratio >=
      small.barrelFit.height * CLEARLY_LARGER_BORE
  );
}

/** Move the request into the clearly larger bore of its tied pair. */
function takeLargerBore(
  request: ISeatRequest,
  requests: readonly ISeatRequest[],
  used: ReadonlyMap<ISeatHardpoint, number>,
) {
  const pair = tiedBorePair(request, requests, used);
  if (!pair) return;
  request.seat = pair.large;
  pair.partner.seat = pair.small;
}

function socketPriority(seat: ISeatHardpoint, style: ModuleStyle): number {
  if (isLauncherStyle(style)) {
    if (seat.podFace?.profile?.wells?.length === launcherOpenings(style))
      return EXACT_OPENINGS;
    if (seat.podFace) return 1;
    return seat.barrelFit ? 3 : 2;
  }
  if (seat.barrelFit) return 1;
  return seat.podFace ? 3 : 2;
}

function assignSeats(
  seats: readonly ISeatHardpoint[],
  loadout: readonly IMiniatureMount[],
) {
  const requests = loadout.flatMap((mount): ISeatRequest[] => {
    if (!mount.location) return [];
    const style = weaponModuleStyle(mount);
    if (!style) return [];
    const facing = mount.isRearMounted
      ? HardpointFacing.REAR
      : HardpointFacing.FRONT;
    const local = seats.filter((s) => s.location === mount.location);
    const matched = local.filter((s) => s.facing === facing);
    const candidates =
      matched.length || !mount.isRearMounted
        ? matched
        : local.filter((s) => s.facing === HardpointFacing.FRONT);
    if (!candidates.length) return [];
    const ranked = candidates
      .map((seat) => ({ seat, priority: socketPriority(seat, style) }))
      .sort((a, b) => a.priority - b.priority);
    return [{ mount, style, ranked, seat: ranked[0].seat }];
  });
  const used = new Map<ISeatHardpoint, number>();
  // Reserve each printed plate once. An extra copy of one rack must
  // not claim another rack's matching plate before it gets a turn.
  const pending: typeof requests = [];
  for (const request of requests) {
    const exact = request.ranked.find(
      ({ seat, priority }) => priority === EXACT_OPENINGS && !used.has(seat),
    );
    if (exact) {
      request.seat = exact.seat;
      used.set(exact.seat, 1);
    } else pending.push(request);
  }

  // Rank replacements against the sockets still free. A spare gun barrel
  // is a last resort for a launcher even if its original match was exact.
  const priority = ({ ranked }: (typeof requests)[number]) =>
    (ranked.find(({ seat }) => !used.has(seat)) ?? ranked[0]).priority;
  for (const request of pending.sort((a, b) => priority(a) - priority(b))) {
    // Preserve table order on tied fits and share only after every
    // eligible socket has an occupant. Emit in the caller's original order.
    for (const { seat } of request.ranked) {
      if ((used.get(seat) ?? 0) < (used.get(request.seat) ?? 0))
        request.seat = seat;
    }
    used.set(request.seat, (used.get(request.seat) ?? 0) + 1);
  }

  // Two plain bores tie within each weapon's ranking. Neither table nor
  // loadout order may leave a weapon in the smaller one when it outranks the
  // weapon in the larger one, such as an AC/5 listed after a medium laser.
  for (const request of requests) takeLargerBore(request, requests, used);
  return requests.map((request) => ({
    mount: request.mount,
    style: request.style,
    seat: spaceLauncherPair(request, requests),
  }));
}

export function assembleCustomMount(
  input: ICustomMountInput,
  resolveHardware: typeof seatHardware = seatHardware,
): ICustomMountResult {
  const omitted = input.omittedSections ?? [];
  const omittedSet = new Set<SectionId>(omitted);
  const mountLevel =
    input.level === 'studio' ? MountLevel.Studio : MountLevel.Board;

  // Segment bare body surfaces first when omittedSections is non-empty.
  // When empty, segmentBodySurfaces returns input.bodySurfaces by exact reference.
  const { surfaces: bodyAfterCut } = segmentBodySurfaces(
    input.bodySurfaces,
    omitted,
    input.table.sectionCuts,
    { repair: input.repair },
  );

  // Allocate against the intact body. Removing a forearm must never move
  // its former occupants onto the surviving upper arm or reverse a barrel.
  const eligibleSeats = customMountSeats(input.table);

  const occupants = new Map<ISeatHardpoint, ModuleStyle[]>();
  const placements: ICustomWeaponPlacement[] = [];
  const placedSurfaces: IMiniatureSurface[] = [];

  // Assign first so each pod knows how much space its occupants can use.
  for (const { mount, style, seat } of assignSeats(
    eligibleSeats,
    input.loadout,
  )) {
    if (!mount.location) continue;

    const locSection = effectiveSection(undefined, mount.location);
    if (locSection && omittedSet.has(locSection)) continue;

    const styles = occupants.get(seat) ?? [];
    styles.push(style);
    occupants.set(seat, styles);
    if (hardpointOmitted(seat, omitted)) continue;
    placements.push({
      instanceId: mount.instanceId,
      hardpointId: seat.id,
      section: effectiveSection(seat.section, mount.location) ?? seat.section,
      style,
    });
  }

  const emptyCovers: string[] = [];
  for (const seat of eligibleSeats) {
    if (hardpointOmitted(seat, omitted)) continue;
    const styles = occupants.get(seat) ?? [];
    if (!styles.length && !needsEmptyCover(seat)) continue;
    if (!styles.length) emptyCovers.push(seat.id);
    const hardware = resolveHardware(seat, styles, mountLevel);
    placedSurfaces.push(...hardware.supports, ...hardware.weapons.flat());
  }

  // Merge body + weapon/cover surfaces and build authored parts.
  const mergedSurfaces =
    placedSurfaces.length === 0
      ? bodyAfterCut
      : merge([...bodyAfterCut, ...placedSurfaces]);
  const parts = partsFromSurfaces(input.assetId, mergedSurfaces);

  return {
    parts,
    surfaces: mergedSurfaces,
    placements,
    emptyCovers,
  };
}
