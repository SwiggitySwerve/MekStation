/**
 * Pure runtime custom loadout hot-swap & section-destruction assembler on a
 * real artist bare body. Segments bare surfaces when sections are omitted,
 * mounts non-omitted exterior weapons onto eligible `PRIMARY` seats, one
 * table-size gun per connection point, and caps empty seats that lack a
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
import type { IGunSizing } from './weaponSize';

import { segmentBodySurfaces } from '../miniatureHierarchy/bodySegmentation';
import { invertFrame } from '../miniatureHierarchy/frames';
import {
  HardpointFacing,
  hardpointOmitted,
  needsEmptyCover,
} from '../miniatureHierarchy/hardpoints';
import { effectiveSection } from '../miniatureHierarchy/sectionHierarchy';
import { weaponLayout } from '../miniatureHierarchy/weaponLayouts';
import { partsFromSurfaces } from './decode';
import { isKnownTonnage } from './knownTonnage';
import { customMountSeats, seatHardware } from './seatHardware';
import { isMeasuredBore, spaceLauncherPair } from './spaceLauncherPair';
import { groupBounds, merge } from './surfaces';
import { LEVELS, MountLevel, transformByFrame } from './weaponGeometry';
import { isLauncherStyle, launcherOpenings } from './weapons/layout';
import { pairedPodRows } from './weapons/pairedPodRows';
import { parseStyle } from './weapons/styles';
import { gunBox } from './weaponSize';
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
  /** The mech's tonnage: its weight class sets every gun's size. */
  readonly tonnage: number;
  readonly omittedSections?: readonly SectionId[];
}

export interface ICustomMountResult {
  readonly parts: readonly IAuthoredPart[];
  readonly surfaces: readonly IMiniatureSurface[];
  readonly placements: readonly ICustomWeaponPlacement[];
  /** Hardpoint IDs that received a flush cover plate because they were unoccupied. */
  readonly emptyCovers: readonly string[];
  /** Instance IDs of weapons left off: no free point is large enough. */
  readonly leftOff: readonly string[];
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
 * The request's tied pair while it sits in the smaller bore and another
 * weapon holds the larger one. Only a weapon that outranks that occupant may
 * take the larger bore.
 */
function tiedBorePair(
  request: ISeatRequest,
  requests: readonly ISeatRequest[],
) {
  const bores = tiedBores(request.ranked.map(({ seat }) => seat));
  if (!bores) return;
  const [small, large] = bores;
  if (request.seat !== small) return;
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
) {
  const pair = tiedBorePair(request, requests);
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

type Assigned = Pick<ISeatRequest, 'mount' | 'style' | 'seat'>;

/** A reviewed layout or paired bay which holds both guns at full size. */
function sharesPoint(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  sizing: IGunSizing,
): boolean {
  if (
    !weaponLayout(seat.weaponLayouts, styles) &&
    !(seat.podFace && seat.emptyCover && pairedPodRows(seat, styles))
  )
    return false;
  const local = invertFrame({ ...seat.anchor.rest, scale: 1 });
  return LEVELS.every((level) => {
    const boxes = seatHardware(seat, styles, level, sizing).weapons.map(
      (weapon) => groupBounds(transformByFrame(weapon, local), seat.group),
    );
    return boxes.every((a, i) =>
      boxes
        .slice(i + 1)
        .every((b) =>
          [0, 1, 2].some(
            (d) => a.lo[d] >= b.hi[d] - 1e-4 || b.lo[d] >= a.hi[d] - 1e-4,
          ),
        ),
    );
  });
}

function holds(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  sizing: IGunSizing,
): boolean {
  const room = seat.extraPoint!;
  const box = gunBox(style, sizing);
  return (['width', 'height', 'length'] as const).every(
    (axis) => box[axis] <= room[axis] + 1e-4,
  );
}

/** One gun per connection point. Ordinary seats fill first. Extra points,
 * nearest first, take only the guns left over that they are large enough
 * for, so their presence changes no other build. */
function assignSeats(
  present: readonly ISeatHardpoint[],
  loadout: readonly IMiniatureMount[],
  sizing: IGunSizing,
) {
  // A moved seat is chosen as it was measured before the move, so that
  // moving it never changes which gun it takes. It is drawn where it is now.
  const now = new Map<ISeatHardpoint, ISeatHardpoint>();
  const seats = present.map((seat) => {
    const chosen = (seat.moved?.was as ISeatHardpoint | undefined) ?? seat;
    now.set(chosen, seat);
    return chosen;
  });
  const leftOff: IMiniatureMount[] = [];
  const extras = new Map<ISeatRequest, readonly ISeatHardpoint[]>();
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
    const ranked = candidates
      .filter((seat) => !seat.extraPoint)
      .map((seat) => ({ seat, priority: socketPriority(seat, style) }))
      .sort((a, b) => a.priority - b.priority);
    if (!ranked.length) {
      leftOff.push(mount);
      return [];
    }
    const request = { mount, style, ranked, seat: ranked[0].seat };
    extras.set(
      request,
      candidates
        .filter((seat) => seat.extraPoint)
        .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })),
    );
    return [request];
  });
  const used = new Set<ISeatHardpoint>();
  const seated = new Set<ISeatRequest>();
  const take = (request: ISeatRequest, seat: ISeatHardpoint) => {
    request.seat = seat;
    used.add(seat);
    seated.add(request);
  };
  // Reserve each printed plate once. An extra copy of one rack must
  // not claim another rack's matching plate before it gets a turn.
  const pending: typeof requests = [];
  for (const request of requests) {
    const exact = request.ranked.find(
      ({ seat, priority }) => priority === EXACT_OPENINGS && !used.has(seat),
    );
    if (exact) take(request, exact.seat);
    else pending.push(request);
  }

  // Rank replacements against the sockets still free. A spare gun barrel
  // is a last resort for a launcher even if its original match was exact.
  const priority = ({ ranked }: (typeof requests)[number]) =>
    (ranked.find(({ seat }) => !used.has(seat)) ?? ranked[0]).priority;
  const overflow: typeof requests = [];
  for (const request of pending.sort((a, b) => priority(a) - priority(b))) {
    const free = request.ranked.find(({ seat }) => !used.has(seat));
    if (free) take(request, free.seat);
    else overflow.push(request);
  }

  // Two plain bores tie within each weapon's ranking. Neither table nor
  // loadout order may leave a weapon in the smaller one when it outranks the
  // weapon in the larger one, such as an AC/5 listed after a medium laser.
  const ordinary = requests.filter((request) => seated.has(request));
  for (const request of ordinary) takeLargerBore(request, ordinary);
  const placed: Assigned[] = ordinary.map((request) => ({
    mount: request.mount,
    style: request.style,
    seat: spaceLauncherPair(request, ordinary, sizing),
  }));

  const taken = new Set(placed.map(({ seat }) => seat));
  const shared = new Set<ISeatHardpoint>();
  for (const request of overflow) {
    const { mount, style } = request;
    const extra = extras
      .get(request)!
      .find((seat) => !taken.has(seat) && holds(seat, style, sizing));
    const seat =
      extra ??
      request.ranked.find(
        ({ seat }) =>
          !shared.has(seat) &&
          sharesPoint(
            now.get(seat)!,
            [
              ...placed.filter((p) => p.seat === seat).map((p) => p.style),
              style,
            ],
            sizing,
          ),
      )?.seat;
    if (!seat) {
      leftOff.push(mount);
      continue;
    }
    if (!extra) shared.add(seat);
    taken.add(seat);
    placed.push({ mount, style, seat });
  }

  // Emit in the caller's original order.
  placed.sort((a, b) => loadout.indexOf(a.mount) - loadout.indexOf(b.mount));
  return {
    placed: placed.map((p) => ({ ...p, seat: now.get(p.seat)! })),
    leftOff,
  };
}

/** One table may serve both levels with an origin of each. */
function atLevel(seat: ISeatHardpoint, level: MountLevel): ISeatHardpoint {
  const origin = seat.anchor.origins?.[level];
  if (!origin) return seat;
  const rest = { ...seat.anchor.rest, origin };
  return { ...seat, anchor: { ...seat.anchor, rest } };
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
  );

  // Allocate against the intact body. Removing a forearm must never move
  // its former occupants onto the surviving upper arm or reverse a barrel.
  const eligibleSeats = customMountSeats(input.table).map((seat) =>
    atLevel(seat, mountLevel),
  );

  const occupants = new Map<ISeatHardpoint, ModuleStyle[]>();
  const placements: ICustomWeaponPlacement[] = [];
  const placedSurfaces: IMiniatureSurface[] = [];

  // Assign first so each seat knows its occupant before it is drawn.
  const sizing = {
    tonnage: input.tonnage,
    chassisId: input.table.chassisId,
  };
  const { placed, leftOff } = assignSeats(eligibleSeats, input.loadout, sizing);
  for (const { mount, style, seat } of placed) {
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
    const hardware = resolveHardware(seat, styles, mountLevel, sizing);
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
    // A destroyed location takes its guns with it, placed or not.
    leftOff: leftOff
      .filter((mount) => {
        const section = effectiveSection(undefined, mount.location!);
        return !section || !omittedSet.has(section);
      })
      .map((mount) => mount.instanceId),
  };
}
