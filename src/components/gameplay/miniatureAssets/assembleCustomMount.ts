/**
 * Pure runtime custom loadout hot-swap & section-destruction assembler on a
 * real artist bare body. Segments bare surfaces when sections are omitted,
 * mounts non-omitted exterior weapons onto eligible `PRIMARY` seats, one
 * table-size gun per slot, and caps empty seats that lack a
 * retained artist door and require a cover.
 * @spec docs/miniature-weapon-mounts.md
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
import { holds, refit, type ISeatRequest } from './extraPointFit';
import { type IBankAssignments, seatBanks, showsSplit } from './gunBanks';
import { isKnownTonnage } from './knownTonnage';
import { loadoutSizing } from './loadoutSizing';
import { bayPairs, customMountSeats, seatHardware } from './seatHardware';
import { isMeasuredBore, spaceLauncherPair } from './spaceLauncherPair';
import { groupBounds, merge } from './surfaces';
import { LEVELS, MountLevel, transformByFrame } from './weaponGeometry';
import { isLauncherStyle, launcherOpenings } from './weapons/layout';
import { parseStyle } from './weapons/styles';
import { gunExtents } from './weaponSize';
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
  /** Repair the cuts of the omitted sections. Only the game asks for it. */
  readonly repair?: boolean;
}

export interface ICustomMountResult {
  readonly parts: readonly IAuthoredPart[];
  readonly surfaces: readonly IMiniatureSurface[];
  readonly placements: readonly ICustomWeaponPlacement[];
  /** Hardpoint IDs that received a flush cover plate because they were unoccupied. */
  readonly emptyCovers: readonly string[];
  /** Instance IDs of weapons left off: no free point is large enough, or the
   * weapon has no location yet. */
  readonly leftOff: readonly string[];
}

const EXACT_OPENINGS = 0;
/**
 * A tied bore must be this much wider and taller to pass to the weapon that
 * outranks its occupant; artist bores that differ by measuring noise keep
 * their pairs.
 */
const CLEARLY_LARGER_BORE = 1.25;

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
 * takes the bore from a launcher that the size rule puts there: a rack is wide,
 * and in the small bore it would run into the gun. Without two such tonnages
 * the size rule decides.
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
 * Swap tied bores only if the weapon in the smaller one outranks its
 * partner and both weapons can use the other bore.
 */
function takeLargerBore(
  request: ISeatRequest,
  requests: readonly ISeatRequest[],
): void {
  const bores = tiedBores(request.ranked.map(({ seat }) => seat));
  if (!bores) return;
  const [small, large] = bores;
  if (request.seat !== small) return;
  const partner = requests.find((r) => r.seat === large);
  // A split weapon may be restricted to the larger housing.
  if (!partner?.ranked.some(({ seat }) => seat === small)) return;
  if (!outranks(request, partner)) return;
  request.seat = large;
  partner.seat = small;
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

function socketPriority(seat: ISeatHardpoint, style: ModuleStyle): number {
  if (isLauncherStyle(style)) {
    if (seat.extraPoint) return 2;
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
  const layout = weaponLayout(seat.weaponLayouts, styles);
  // Banks are reserved before pair fitting, never by a rear fallback.
  if (layout?.bank || (!layout && !bayPairs(seat, styles, sizing)))
    return false;
  return weaponsClear(seat, styles, sizing);
}

/** A reviewed layout still has to hold each table-size gun at both levels. */
function weaponsClear(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  sizing: IGunSizing,
): boolean {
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

/** Fill the banks, then ordinary seats. A gun left over
 * joins a reviewed pair or paired bay, else takes an extra point, nearest
 * first, which it is large enough for. A rear gun without a rear seat takes
 * a rear extra point before it falls back to the front. */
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
  const all = loadout.flatMap((original): ISeatRequest[] => {
    const style = weaponModuleStyle(original);
    if (!style) return [];
    // The housing is the only seat authorized to draw a split gun away
    // from its owner. Use the fitted point even when the seat has moved.
    const housing =
      original.splitSlots &&
      seats.find((seat) => showsSplit(now.get(seat)!, original));
    const mount = housing
      ? { ...original, location: housing.location }
      : original;
    if (!mount.location) {
      leftOff.push(mount);
      return [];
    }
    const facing = mount.isRearMounted
      ? HardpointFacing.REAR
      : HardpointFacing.FRONT;
    const local = housing
      ? [housing]
      : seats.filter((s) => s.location === mount.location);
    const ordinary = local.filter((s) => !s.extraPoint);
    const extraPoints = (side: HardpointFacing) =>
      local
        .filter((s) => s.extraPoint && s.facing === side)
        .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
    const own = ordinary.filter((s) => s.facing === facing);
    const fallback = !!mount.isRearMounted && !own.length;
    const aft = fallback ? extraPoints(HardpointFacing.REAR) : [];
    const extras = fallback
      ? [...aft, ...extraPoints(HardpointFacing.FRONT)]
      : extraPoints(facing);
    // A rack in front of a gun bore or a plain plate juts out by its whole
    // length. Where the armor has a point beside or on top of it, the rack
    // lies there instead.
    const beside = isLauncherStyle(style)
      ? extras.filter((s) => s.extraPoint?.side && holds(s, style, sizing))
      : [];
    const ranked = beside
      .concat(
        fallback
          ? ordinary.filter((s) => s.facing === HardpointFacing.FRONT)
          : own,
      )
      .map((seat) => ({ seat, priority: socketPriority(seat, style) }))
      .sort((a, b) => a.priority - b.priority);
    const seat = ranked[0]?.seat ?? extras[0];
    if (!seat) {
      leftOff.push(mount);
      return [];
    }
    return [{ mount, style, ranked, fallback, aft, extras, seat }];
  });
  const { inOrder, at } = seatBanks(
    all,
    seats,
    now,
    sizing,
    weaponsClear,
    (choice) => fitOrdinary(choice, now, sizing),
  );

  // The requests are in the caller's original order.
  const placed: Assigned[] = [];
  for (const request of inOrder) {
    const { mount, style } = request;
    const seat = at.get(request);
    if (seat) placed.push({ mount, style, seat: now.get(seat)! });
    else leftOff.push(mount);
  }
  return { placed, leftOff };
}

/** Apply the same ordinary fitting rules to every set of bank reservations. */
function fitOrdinary(
  { inOrder, at, fixed }: IBankAssignments,
  now: ReadonlyMap<ISeatHardpoint, ISeatHardpoint>,
  sizing: IGunSizing,
) {
  const used = new Set(at.values());
  const requests = inOrder.filter((request) => !at.has(request));
  const free = (points: readonly ISeatHardpoint[], style: ModuleStyle) =>
    points.find((seat) => !used.has(seat) && holds(seat, style, sizing));
  for (const request of requests) {
    const seat = free(request.aft, request.style);
    if (!seat) continue;
    at.set(request, seat);
    used.add(seat);
  }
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
    if (at.has(request)) continue;
    const exact = request.ranked.find(
      ({ seat, priority }) => priority === EXACT_OPENINGS && !used.has(seat),
    );
    if (exact) take(request, exact.seat);
    else pending.push(request);
  }

  // Rank replacements against the sockets still free. A spare gun barrel
  // is a last resort for a launcher even if its original match was exact.
  const priority = ({ ranked }: (typeof requests)[number]) =>
    (ranked.find(({ seat }) => !used.has(seat)) ?? ranked[0])?.priority ?? 0;
  // Of two racks on one arm the taller lies on top, where none is above it.
  // Where only one can lie on the armor it is the taller, so that the one in
  // front of the plate does not cover its tubes.
  const rise = ({ ranked, style }: (typeof requests)[number]) => {
    const places = ranked.filter(({ seat }) => seat.extraPoint).length;
    if (!places) return 0;
    const { height } = gunExtents(style, MountLevel.Studio, sizing);
    return places > 1 ? height : -height;
  };
  const overflow: typeof requests = [];
  for (const request of pending.sort(
    (a, b) => priority(a) - priority(b) || rise(a) - rise(b),
  )) {
    const open = request.ranked.find(({ seat }) => !used.has(seat));
    if (open) take(request, open.seat);
    else overflow.push(request);
  }

  // Two plain bores tie within each weapon's ranking. Neither table nor
  // loadout order may leave a weapon in the smaller one when it outranks the
  // weapon in the larger one, such as an AC/5 listed after a medium laser.
  const ordinary = requests.filter((request) => seated.has(request));
  for (const request of ordinary) takeLargerBore(request, ordinary);
  for (const request of ordinary)
    at.set(request, spaceLauncherPair(request, ordinary, sizing));

  // Drawing a pair to compare its boxes is slow: once for each set.
  const checked = new Map<string, boolean>();
  const pairs = (seat: ISeatHardpoint, styles: readonly ModuleStyle[]) => {
    const key = seat.id + ':' + styles.join();
    const known =
      checked.get(key) ?? sharesPoint(now.get(seat)!, styles, sizing);
    checked.set(key, known);
    return known;
  };
  const taken = new Set(at.values());
  const shared = new Set<ISeatHardpoint>();
  for (const request of overflow) {
    const { style } = request;
    const pair = request.ranked.find(
      ({ seat }) =>
        !shared.has(seat) &&
        pairs(seat, [
          ...[...at].filter(([, s]) => s === seat).map(([r]) => r.style),
          style,
        ]),
    )?.seat;
    const seat =
      pair ??
      request.extras.find(
        (point) => !taken.has(point) && holds(point, style, sizing),
      );
    if (!seat) continue;
    if (pair) shared.add(pair);
    taken.add(seat);
    at.set(request, seat);
  }

  // A gun without a point: choose the points of its location again, by fit.
  const short = requests.filter((request) => !at.has(request));
  for (const location of new Set(short.map((r) => r.mount.location)))
    refit(
      inOrder.filter((r) => !fixed.has(r) && r.mount.location === location),
      at,
      sizing,
      pairs,
    );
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
  segment: typeof segmentBodySurfaces = segmentBodySurfaces,
): ICustomMountResult {
  const omitted = input.omittedSections ?? [];
  const omittedSet = new Set<SectionId>(omitted);
  const mountLevel =
    input.level === 'studio' ? MountLevel.Studio : MountLevel.Board;

  // Segment bare body surfaces first when omittedSections is non-empty.
  // When empty, segmentBodySurfaces returns input.bodySurfaces by exact reference.
  const { surfaces: bodyAfterCut } = segment(
    input.bodySurfaces,
    omitted,
    input.table.sectionCuts,
    { repair: input.repair },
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
  // Every gun of the intact mech counts, so losing one never changes another.
  const intact = new Map<ISeatHardpoint, ModuleStyle[]>();
  for (const { seat, style } of placed)
    intact.set(seat, [...(intact.get(seat) ?? []), style]);
  const sizingAt = loadoutSizing(intact, sizing);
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
    const hardware = resolveHardware(seat, styles, mountLevel, sizingAt(seat));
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
        const section =
          mount.location && effectiveSection(undefined, mount.location);
        return !section || !omittedSet.has(section);
      })
      .map((mount) => mount.instanceId),
  };
}
