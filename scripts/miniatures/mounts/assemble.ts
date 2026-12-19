/**
 * Prepare a body from its recipe, place every occupant at its seat and
 * encode complete board and studio models. Generic: every body-specific
 * decision comes from the recipe.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  IPartTilt,
  MechPartGroup,
} from '@/components/gameplay/tabletop/mechKitParts';
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';

import type { ILoadedSource } from './source';

import { prepareSculpture, type IModelTreatment } from '../convert';
import { encodeMiniature } from '../encode';
import { hash } from '../preview';
import { sculptPrimitives } from './carriers';
import {
  bodyPreparation,
  CarrierKind,
  EmptyTreatment,
  PivotRule,
  seatTilt,
  type ICarrier,
  type IMountRecipe,
  type IOccupant,
  type IPreparation,
  type ISeat,
  type Vec3,
} from './contract';
import {
  merge,
  MountLevel,
  sculpt,
  surfaceDigest,
  surfaces,
  transform,
} from './geometry';
import { isModuleStyle, MODULE_REVISION, sculptModule } from './weapons';

/** Lowest and highest Z of a vertex array. */
function ends(v: ArrayLike<number>): [number, number] {
  let low = Infinity,
    high = -Infinity;
  for (let k = 2; k < v.length; k += 3) {
    low = Math.min(low, v[k]);
    high = Math.max(high, v[k]);
  }
  return [low, high];
}

/** Check the source identity and every removal selector, seat-level ones
 * included, then drop the shells of one preparation (by default the body's
 * own). Vertices stay in place; only triangles are removed. */
export function stripSource(
  recipe: IMountRecipe,
  source: ILoadedSource,
  preparation: IPreparation = bodyPreparation(recipe),
): Uint32Array {
  const { body } = recipe;
  const total = source.indices.length / 3;
  if (source.sha256 !== body.source.sha256)
    throw Error('Changed source hash for ' + body.id);
  if (source.shells.length !== body.source.shells)
    throw Error('Source shell layout changed for ' + body.id);
  if (total !== body.source.triangles)
    throw Error('Source triangle count changed for ' + body.id);
  const shell = (ordinal: number, triangles: number) => {
    const s = source.shells[ordinal];
    if (s?.id !== ordinal) throw Error('Shell order changed at ' + ordinal);
    if (s.triangles.length !== triangles)
      throw Error(
        'Shell ' + ordinal + ' triangles changed: ' + s.triangles.length,
      );
    return s;
  };
  for (const s of body.supports) shell(s.shell, s.triangles);
  // A changed print fails here even for a seat no assembly occupies.
  for (const seat of recipe.seats)
    for (const s of seat.remove ?? []) shell(s.shell, s.triangles);
  for (const b of body.baked ?? [])
    if ('shells' in b) for (const s of b.shells) shell(s.shell, s.triangles);
    else if (source.shells[b.fused.shell]?.id !== b.fused.shell)
      throw Error(
        'Baked weapon ' +
          b.id +
          ' is fused into missing shell ' +
          b.fused.shell,
      );
  const removed = new Set<number>();
  for (const selector of preparation.remove) {
    const s = shell(selector.shell, selector.triangles);
    let first = Infinity;
    for (const t of s.triangles) {
      if (removed.has(t)) throw Error('Overlapping removal selectors');
      removed.add(t);
      first = Math.min(first, t);
    }
    if (selector.last && first !== total - s.triangles.length)
      throw Error(
        'Shell ' + selector.shell + ' is not the final part of the print',
      );
  }
  // An assembled print splits the moving group by triangle order.
  const split = source.treatment.baseTriangles;
  if (split !== undefined)
    for (const t of removed)
      if (t < split)
        throw Error('Removal would change the fixed lower part of ' + body.id);
  const indices = new Uint32Array(source.indices.length - removed.size * 3);
  for (let t = 0, k = 0; t < total; t++)
    if (!removed.has(t))
      for (let i = 0; i < 3; i++) indices[k++] = source.indices[t * 3 + i];
  return indices;
}

export interface IPreparedLevel {
  readonly level: MountLevel;
  readonly base: readonly IMiniatureSurface[];
  readonly unit: number;
  readonly height: number;
  readonly treatment: IModelTreatment;
  /** Map a source point to prepared body units. */
  readonly toBody: (p: Vec3) => V3;
}

/** Keep the original torso bearing independent of the removed hardware. */
function bearing(
  recipe: IMountRecipe,
  source: ILoadedSource,
  range: number,
): IModelTreatment {
  const profile = source.treatment;
  const rule = recipe.body.pivot;
  let center: readonly [number, number] | undefined;
  if (rule?.rule === PivotRule.Fixed) center = rule.center;
  else if (rule?.rule === PivotRule.SourceBounds) {
    const pivot = profile.pivot;
    if (!pivot || source.treatment.forward !== '-y')
      throw Error(
        'The source-bounds rule needs a -y print with a gallery pivot',
      );
    const axis = (k: 0 | 1) =>
      (Math.min(...source.shells.map((s) => s.lo[k])) +
        Math.max(...source.shells.map((s) => s.hi[k]))) /
        2 -
      (pivot[k] * range) / 100;
    center = [axis(0), axis(1)];
  }
  if (!center) {
    if (!profile.useSourceOrigin)
      throw Error('Body needs a pivot rule or a source-origin treatment');
    return profile;
  }
  return {
    ...profile,
    useSourceOrigin: true,
    pivot: [(-center[0] * 100) / range, (-center[1] * 100) / range],
  };
}

export async function prepareLevel(
  recipe: IMountRecipe,
  source: ILoadedSource,
  indices: Uint32Array,
  level: MountLevel,
): Promise<IPreparedLevel> {
  const [lo, hi] = ends(source.positions);
  const range = hi - lo;
  const treatment = bearing(recipe, source, range);
  const { forward, pivot, yaw } = treatment;
  if (yaw || !pivot) throw Error('Mount seats need a pivot and no extra yaw');
  const base = await prepareSculpture(
    { positions: source.positions, indices },
    treatment,
    recipe.body.targetTriangles[level],
  );
  const height = Math.max(...base.map((t) => ends(t.positions)[1]));
  const unit = height / range;
  const planar = {
    '-y': (x: number, y: number) => [-x, -y],
    '+y': (x: number, y: number) => [x, y],
    '+x': (x: number, y: number) => [-y, x],
    '-x': (x: number, y: number) => [y, -x],
  }[forward];
  const toBody = ([x, y, z]: Vec3): V3 => {
    const [u, v] = planar(x, y);
    return [
      u * unit - (height * pivot[0]) / 100,
      v * unit - (height * pivot[1]) / 100,
      (z - lo) * unit,
    ];
  };
  return { level, base, unit, height, treatment, toBody };
}

export interface ISeatPlacement {
  readonly origin: V3;
  readonly scale: number;
  readonly tilt: IPartTilt;
}

/** The seat's frame on this prepared body. It must equal the reviewed rest
 * frame exactly; a difference means the preparation moved the joint. */
export function placeSeat(
  prepared: IPreparedLevel,
  seat: ISeat,
): ISeatPlacement {
  const origin = prepared.toBody(seat.source.point);
  const scale = seat.source.scale * prepared.unit;
  if (
    !origin.every((v, i) => v === seat.rest.origin[i]) ||
    scale !== seat.rest.scale
  )
    throw Error(
      'Seat ' +
        seat.id +
        ' moved on ' +
        prepared.level +
        ': ' +
        JSON.stringify({ origin, scale }),
    );
  return { origin, scale, tilt: seatTilt(seat) };
}

function carrierSurfaces(
  carrier: ICarrier,
  level: MountLevel,
  group: MechPartGroup,
) {
  return surfaces(
    sculpt(level, (f) => sculptPrimitives(f, carrier.primitives)),
    group,
  );
}

/** One separately sculpted piece of a seat's hardware: a module, a carrier
 * or a fixture. `parent` is the path of the piece it is declared to sit on.
 * A piece without one sits on the body seat itself: the seat's occupant and
 * every fixture. Paths match `resolvePlacements`; a fixture's path is
 * `<seat>#<carrier>`. */
export interface IPlacedPiece {
  readonly path: string;
  readonly parent?: string;
  readonly module?: string;
  readonly carrier?: string;
  readonly kind?: CarrierKind;
  readonly fixture?: true;
  readonly mountIds: readonly string[];
  readonly mesh: readonly IMiniatureSurface[];
}

/** Occupant pieces in seat coordinates, as separately sculpted elements:
 * children in child-seat order, then the module or carrier itself. All of
 * it belongs to the pose group of the body seat that carries it. */
function occupantPieces(
  recipe: IMountRecipe,
  occupant: IOccupant,
  level: MountLevel,
  group: MechPartGroup,
  path: string,
  parent?: string,
): IPlacedPiece[] {
  const carrier = occupant.carrier
    ? recipe.carriers.find((c) => c.id === occupant.carrier)
    : undefined;
  const own = {
    path,
    ...(parent ? { parent } : {}),
    ...(occupant.module ? { module: occupant.module } : {}),
    ...(carrier ? { carrier: carrier.id, kind: carrier.kind } : {}),
    mountIds: occupant.mountIds ?? [],
  };
  if (!carrier) {
    const style = occupant.module;
    if (!isModuleStyle(style)) throw Error('Unknown module ' + style);
    return [
      {
        ...own,
        mesh: surfaces(
          sculpt(level, (f) => sculptModule(f, style)),
          group,
        ),
      },
    ];
  }
  const pieces: IPlacedPiece[] = [];
  if (carrier.kind === CarrierKind.Bracket)
    for (const child of carrier.seats ?? []) {
      const filled =
        occupant.children?.find((c) => c.seat === child.id) ??
        (child.empty.treatment === EmptyTreatment.Cover
          ? { seat: child.id, carrier: child.empty.carrier }
          : undefined);
      if (!filled) throw Error('Undeclared empty port ' + child.id);
      for (const p of occupantPieces(
        recipe,
        filled,
        level,
        group,
        path + '/' + child.id,
        path,
      ))
        pieces.push({
          ...p,
          mesh: transform(p.mesh, child.offset, child.factor, {}),
        });
    }
  pieces.push({ ...own, mesh: carrierSurfaces(carrier, level, group) });
  return pieces;
}

export interface IPlacedPiecesSeat {
  readonly seat: ISeat;
  /** In placement order; their meshes concatenate to `IPlacedSeat.mesh`. */
  readonly pieces: readonly IPlacedPiece[];
}

export interface IKeyedPiece {
  readonly key: string;
  readonly surfaces: readonly IMiniatureSurface[];
}

/** Frozen piece key: `<seatPath>|<moduleOrCarrier>@<revision>` for an
 * occupant piece, and `<seatId>#<carrier>@<revision>` for a fixture. The
 * seat ID is the prefix up to the first `/`, `|` or `#`. */
export function pieceKey(recipe: IMountRecipe, piece: IPlacedPiece): string {
  if (piece.fixture) {
    const carrier = recipe.carriers.find((c) => c.id === piece.carrier);
    if (!carrier) throw Error('Unknown fixture carrier ' + piece.carrier);
    return piece.path + '@' + carrier.revision;
  }
  if (piece.carrier) {
    const carrier = recipe.carriers.find((c) => c.id === piece.carrier);
    if (!carrier) throw Error('Unknown carrier ' + piece.carrier);
    return piece.path + '|' + carrier.id + '@' + carrier.revision;
  }
  if (piece.module) {
    return piece.path + '|' + piece.module + '@' + MODULE_REVISION;
  }
  throw Error('Placed piece ' + piece.path + ' has neither module nor carrier');
}

/** Placed seats flattened into keyed pieces in exact placement order. */
export function keyedSeatPieces(
  recipe: IMountRecipe,
  seats: readonly IPlacedPiecesSeat[],
): IKeyedPiece[] {
  return seats.flatMap((seat) =>
    seat.pieces.map((piece) => ({
      key: pieceKey(recipe, piece),
      surfaces: piece.mesh,
    })),
  );
}

function placeSeatsWith(
  recipe: IMountRecipe,
  level: MountLevel,
  occupants: readonly IOccupant[],
  cleared: readonly string[],
  placementOf: (seat: ISeat) => ISeatPlacement,
): IPlacedPiecesSeat[] {
  const placed: IPlacedPiecesSeat[] = [];
  for (const seat of recipe.seats) {
    const empty = !occupants.some((o) => o.seat === seat.id);
    if (
      empty &&
      (cleared.includes(seat.id) ||
        seat.empty.treatment === EmptyTreatment.Original)
    )
      continue;
    const occupant =
      occupants.find((o) => o.seat === seat.id) ??
      (seat.empty.treatment === EmptyTreatment.Cover
        ? { seat: seat.id, carrier: seat.empty.carrier }
        : undefined);
    if (!occupant) throw Error('Undeclared empty port ' + seat.id);
    const { origin, scale, tilt } = placementOf(seat);
    const pieces: IPlacedPiece[] = [
      ...occupantPieces(recipe, occupant, level, seat.parent, seat.id),
      ...seat.fixtures.map((id) => {
        const carrier = recipe.carriers.find((c) => c.id === id)!;
        return {
          path: seat.id + '#' + id,
          carrier: id,
          kind: carrier.kind,
          fixture: true as const,
          mountIds: [],
          mesh: carrierSurfaces(carrier, level, seat.parent),
        };
      }),
    ];
    placed.push({
      seat,
      pieces: pieces.map((p) => ({
        ...p,
        mesh: transform(p.mesh, origin, scale, tilt),
      })),
    });
  }
  return placed;
}

/** Every seat of the assembly placed on the prepared body, piece by piece,
 * in seat order. Fixtures follow the occupant. An unoccupied seat takes its
 * cover, or places nothing when cleared or left `original`. Each seat's
 * hardware joins its `parent` pose group, so a leg seat stays with the
 * legs. */
export function placeSeatPieces(
  recipe: IMountRecipe,
  prepared: IPreparedLevel,
  occupants: readonly IOccupant[],
  cleared: readonly string[] = [],
): IPlacedPiecesSeat[] {
  return placeSeatsWith(recipe, prepared.level, occupants, cleared, (seat) =>
    placeSeat(prepared, seat),
  );
}

/** Place every seat of an assembly directly at its reviewed rest frame,
 * without needing a prepared print. Produces the exact same placed pieces as
 * `placeSeatPieces` because `placeSeat` enforces exact equality with
 * `seat.rest`. */
export function placeSeatPiecesAtRest(
  recipe: IMountRecipe,
  level: MountLevel,
  occupants: readonly IOccupant[],
  cleared: readonly string[] = [],
): IPlacedPiecesSeat[] {
  return placeSeatsWith(recipe, level, occupants, cleared, (seat) => ({
    origin: seat.rest.origin,
    scale: seat.rest.scale,
    tilt: seatTilt(seat),
  }));
}

export interface IPlacedSeat {
  readonly seat: ISeat;
  readonly mesh: readonly IMiniatureSurface[];
}

/** One seat's pieces joined into the single mesh the build encodes, in
 * placement order. */
export function joinSeatPieces({
  seat,
  pieces,
}: IPlacedPiecesSeat): IPlacedSeat {
  return { seat, mesh: pieces.flatMap((p) => p.mesh) };
}

/** Every seat of the assembly placed on the prepared body, in seat order:
 * `placeSeatPieces` with each seat's pieces joined into one mesh. */
export function placeAssembly(
  recipe: IMountRecipe,
  prepared: IPreparedLevel,
  occupants: readonly IOccupant[],
  cleared: readonly string[] = [],
): IPlacedSeat[] {
  return placeSeatPieces(recipe, prepared, occupants, cleared).map(
    joinSeatPieces,
  );
}

export interface IEncodedLevel {
  readonly bytes: Buffer;
  readonly parts: ReturnType<typeof decodeMiniature>;
  readonly sourceHash: string;
  readonly info: {
    readonly sha256: string;
    readonly bytes: number;
    readonly triangles: number;
  };
}

/** The embedded credit names the source, its terms and the adaptation. */
export function mountCredit(
  recipe: IMountRecipe,
  source: ILoadedSource,
  label: string,
): string {
  const { title, author, listing, license, note } = source.recipe.source;
  if (!note)
    throw Error(
      'Mount credits need the gallery source note for ' + recipe.body.id,
    );
  return (
    title +
    ' by ' +
    author +
    ' (' +
    listing +
    '). ' +
    recipe.body.licenseName +
    ', ' +
    license +
    '. ' +
    note +
    ' Local MekStation experiment, modified pose groups, simplification, paint and external weapons. ' +
    label +
    '.'
  );
}

/** Merge the prepared body with placed hardware and encode one level. */
export function encodeLevel(
  id: string,
  credit: string,
  prepared: IPreparedLevel,
  placed: readonly IPlacedSeat[],
): IEncodedLevel {
  const merged = merge([...prepared.base, ...placed.flatMap((p) => p.mesh)]);
  const identity = {
    id,
    level: prepared.level,
    sourceHash: surfaceDigest(merged),
  };
  const bytes = encodeMiniature(merged, { ...identity, credit });
  const parts = decodeMiniature(new Uint8Array(bytes).buffer, identity);
  const triangles = parts.reduce((n, p) => n + p.skin.indices.length / 3, 0);
  return {
    bytes,
    parts,
    sourceHash: identity.sourceHash,
    info: { sha256: hash(bytes), bytes: bytes.length, triangles },
  };
}
