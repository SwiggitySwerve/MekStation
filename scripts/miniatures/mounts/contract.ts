/**
 * Weapon connection contract, `connectionVersion = 1`. One JSON recipe per
 * prepared body holds the five records of the plan: prepared body, seats,
 * carriers (modules are code, keyed by style), assemblies and approvals.
 * Everything here is pure: no files, prints or encoders.
 *
 * Connection math, in the game's right-handed rest frame (+X right, +Y
 * forward, +Z up), column vectors, transforms applied right to left:
 *
 *   R = [forward × up, forward, up]          columns, determinant +1
 *   point_in_parent = origin + scale × R × point_in_plug
 *   module_to_parent = seat × inverse(plug)
 *   child_to_body = parent_to_body × module_to_parent × child_to_module
 *
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * Design: openspec/planning/miniature-weapon-mounts.md (Draft connection contract)
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { isDepictedList } from '@/components/gameplay/miniatureAssets/depicted';
import {
  MechPartGroup,
  MechPartMaterial,
  type IPartTilt,
} from '@/components/gameplay/tabletop/mechKitParts';
import { orient } from '@/components/gameplay/tabletop/mechMeshGround';
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';
import { isUntwistedLegWeaponLocation } from '@/utils/gameplay/weaponMountFiringArc';

import { isModuleStyle, MODULE_REVISION } from './weapons';

export const CONNECTION_VERSION = 1;
/** Every weapon module plugs in with this profile. */
export const MODULE_PLUG = {
  id: 'weapon-plug',
  revision: MODULE_REVISION,
} as const;

export enum MountSide {
  Left = 'left',
  Right = 'right',
  Center = 'center',
}
export enum MountFacing {
  Front = 'front',
  Rear = 'rear',
}
/** A fixture always accompanies its seat. A housing carries the weapon IDs
 * itself, a bracket carries child seats and a cover fills an empty seat. */
export enum CarrierKind {
  Fixture = 'fixture',
  Housing = 'housing',
  Bracket = 'bracket',
  Cover = 'cover',
}
/** What an unoccupied seat shows. `original` places nothing and keeps the
 * printed surface, so adding such a seat changes no existing assembly. */
export enum EmptyTreatment {
  Required = 'required',
  Cover = 'cover',
  Original = 'original',
}
export enum PrimitiveKind {
  Block = 'block',
  Rod = 'rod',
  Shaft = 'shaft',
  Face = 'face',
}
/** How the torso bearing is kept after removing hardware. `fixed` pins a
 * centre in upright source units. `source-bounds` keeps the bounding-box
 * centre of the complete print, offset by the gallery pivot. */
export enum PivotRule {
  Fixed = 'fixed',
  SourceBounds = 'source-bounds',
}

export type Vec3 = readonly [number, number, number];
type M3 = readonly [Vec3, Vec3, Vec3];

// ---------------------------------------------------------------------------
// Record schemas

const num = z.number().finite();
const positive = num.positive();
const count = z.int().nonnegative();
const vec3 = z.tuple([num, num, num]);
const text = z.string().trim().min(1);
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.int().positive();
const profileRef = z.strictObject({ id: slug, revision });
const frameSchema = z.strictObject({
  origin: vec3,
  forward: vec3,
  up: vec3,
  scale: positive,
});
const studioOnly = z.literal(true).optional();
const material = z.enum(MechPartMaterial);

/** Carrier geometry in seat coordinates, native module units. Arguments
 * match the sculpture API: `block(name, material, center, size, edge, round)`,
 * `rod(name, material, from, to, radius, bevel, segments)`, a `shaft` along
 * +Y (a rod in the studio, a plain lathe on the board) and a launcher
 * `face`. `studioOnly` pieces are omitted from the board level. */
const primitiveSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal(PrimitiveKind.Block),
    name: text,
    material,
    center: vec3,
    size: z.tuple([positive, positive, positive]),
    edge: num,
    round: num,
    studioOnly,
  }),
  z.strictObject({
    kind: z.literal(PrimitiveKind.Rod),
    name: text,
    material,
    from: vec3,
    to: vec3,
    radius: positive,
    bevel: num,
    segments: z.int().min(3).optional(),
    studioOnly,
  }),
  z.strictObject({
    kind: z.literal(PrimitiveKind.Shaft),
    name: text,
    material,
    from: num,
    to: num,
    radius: positive,
    bevel: num.optional(),
    segments: z.int().min(3).optional(),
    axis: z.tuple([num, num]).optional(),
    studioOnly,
  }),
  z.strictObject({
    kind: z.literal(PrimitiveKind.Face),
    openings: z.int().positive(),
    columns: z.int().positive(),
    width: positive,
    height: positive,
    front: num,
    split: z.boolean(),
    studioOnly,
  }),
]);

const required = z.strictObject({
  treatment: z.literal(EmptyTreatment.Required),
});
const covered = z.strictObject({
  treatment: z.literal(EmptyTreatment.Cover),
  carrier: slug,
});
const emptySchema = z.discriminatedUnion('treatment', [required, covered]);
/** A body seat may also leave the print as it is. A bracket's child seat has
 * no printed surface, so it cannot. */
const seatEmptySchema = z.discriminatedUnion('treatment', [
  required,
  covered,
  z.strictObject({ treatment: z.literal(EmptyTreatment.Original) }),
]);

const selectorSchema = z.strictObject({
  /** Zero-based shell ordinal from `enumerateShells`. */
  shell: count,
  triangles: z.int().positive(),
  /** The shell is the final run of triangles in the print. */
  last: z.literal(true).optional(),
  label: text.optional(),
});

const childSeatSchema = z.strictObject({
  id: slug,
  /** Plug origin in the carrier's coordinates, carrier units. */
  offset: vec3,
  /** Uniform child scale relative to the carrier. Never applied to `offset`. */
  factor: positive,
  profile: profileRef,
  allowed: z.array(text).nonempty(),
  empty: emptySchema,
});

const carrierSchema = z.strictObject({
  id: slug,
  revision,
  kind: z.enum(CarrierKind),
  plug: profileRef,
  primitives: z.array(primitiveSchema).nonempty(),
  seats: z.array(childSeatSchema).optional(),
});

const seatSchema = z.strictObject({
  id: slug,
  label: text.optional(),
  parent: z.enum(MechPartGroup),
  /** Stock location, for example `Right Arm`. */
  location: text,
  side: z.enum(MountSide),
  facing: z.enum(MountFacing),
  /** Measured on the print, in source units before preparation. */
  source: z.strictObject({
    point: vec3,
    pitch: num,
    roll: num,
    scale: positive,
  }),
  /** The reviewed rest frame in body units, derived from `source`. */
  rest: frameSchema,
  profile: profileRef,
  /** Source shell the occupant must touch. Listed in `body.supports`. */
  support: count,
  /** Fixture carriers placed after any occupant, in order. */
  fixtures: z.array(slug),
  allowed: z.array(text).nonempty(),
  empty: seatEmptySchema,
  /** Shells removed only for assemblies that occupy or clear this seat. */
  remove: z.array(selectorSchema).nonempty().optional(),
  /** The surface behind `remove` is finished, so an assembly may clear the
   * seat: remove those shells and place nothing. */
  clearable: z.literal(true).optional(),
});

export interface IOccupant {
  readonly seat: string;
  readonly module?: string;
  readonly carrier?: string;
  readonly mountIds?: readonly string[];
  readonly children?: readonly IOccupant[];
}
const occupantSchema: z.ZodType<IOccupant> = z.lazy(() =>
  z.strictObject({
    seat: slug,
    module: text.optional(),
    carrier: slug.optional(),
    mountIds: z.array(text).nonempty().optional(),
    children: z.array(occupantSchema).nonempty().optional(),
  }),
);

const assemblySchema = z.strictObject({
  id: slug,
  revision,
  stockId: text,
  /** At least one seat is occupied or cleared; see `clearErrors`. */
  occupants: z.array(occupantSchema),
  /** Clearable seats whose `remove` this assembly applies, placing nothing. */
  cleared: z.array(slug).nonempty().optional(),
  /** Stock weapons that keep the original body geometry. */
  retained: z.array(text),
  /** Non-weapon items the finished model shows, such as a TAG. `name` is
   * the critical-slot token the viewer's fittings carry (`ISTAG`). */
  depicted: z
    .array(z.strictObject({ family: text, name: text, location: text }))
    .nonempty()
    .optional(),
});

const levelDigest = z.strictObject({
  sha256: sha,
  bytes: z.int().positive(),
  triangles: z.int().positive(),
});
const approvalSchema = z.strictObject({
  assembly: slug,
  assemblyRevision: revision,
  /** Asset id suffix: `<body.assetPrefix>-<label>`. Also ends the credit. */
  label: slug,
  name: text,
  stockId: text,
  /** `mountSignature` of the adapted stock weapons, facing from the stock
   * record, as the battle gate computes it. */
  rosterHash: sha,
  /** `placementDigest` of the resolved connection frames. */
  placements: sha,
  surfaceHashes: z.strictObject({ board: sha, studio: sha }),
  board: levelDigest,
  studio: levelDigest,
  thumbnail: z.strictObject({ sha256: sha, bytes: z.int().positive() }),
});

/** A stock weapon the print itself shows, at its stock location. Its
 * hardware is either its own shells or, with a note, part of another shell.
 * `weapon` is the stock name, compared as the battle gate compares names. */
const bakedFields = { id: slug, location: text, weapon: text };
const bakedSchema = z.union([
  z.strictObject({
    ...bakedFields,
    shells: z.array(selectorSchema.omit({ last: true })).nonempty(),
  }),
  z.strictObject({
    ...bakedFields,
    fused: z.strictObject({ shell: count, note: text }),
  }),
]);

const bodySchema = z.strictObject({
  /** Gallery model id of the source appearance. */
  id: slug,
  revision,
  family: z.literal('battlemech'),
  referenceId: text,
  configuration: z.literal('biped'),
  tonnage: z.int().positive(),
  source: z.strictObject({
    modelId: slug,
    sha256: sha,
    shells: z.int().positive(),
    triangles: z.int().positive(),
    forward: z.enum(['+x', '-x', '+y', '-y']),
  }),
  licenseName: text,
  assetPrefix: slug,
  /** Position of this body's models in the installed manifest. */
  packOrder: count,
  targetTriangles: z.strictObject({
    board: z.int().positive(),
    studio: z.int().positive(),
  }),
  pivot: z
    .discriminatedUnion('rule', [
      z.strictObject({
        rule: z.literal(PivotRule.Fixed),
        center: z.tuple([num, num]),
      }),
      z.strictObject({ rule: z.literal(PivotRule.SourceBounds) }),
    ])
    .optional(),
  /** Shells removed for every assembly. May be empty when seats own every
   * removal. */
  remove: z.array(selectorSchema),
  supports: z.array(selectorSchema.omit({ last: true })),
  /** Digests of the stripped body with no hardware, at both levels. */
  prepared: z.strictObject({ board: sha, studio: sha }),
  /** Weapons the print shows that an assembly may keep where another seat
   * at the same location is occupied or cleared. */
  baked: z.array(bakedSchema).nonempty().optional(),
});

export const mountRecipeSchema = z.strictObject({
  connectionVersion: z.literal(CONNECTION_VERSION),
  body: bodySchema,
  seats: z.array(seatSchema).nonempty(),
  carriers: z.array(carrierSchema),
  assemblies: z.array(assemblySchema).nonempty(),
  approvals: z.array(approvalSchema),
});

const profileSchema = z.array(
  z.strictObject({ id: slug, revision, description: text }),
);

/** A placement: `point = origin + scale × R × p` with `R = [forward × up,
 * forward, up]`. Parsed records are assignable to it. */
export interface IFrame {
  readonly origin: Vec3;
  readonly forward: Vec3;
  readonly up: Vec3;
  readonly scale: number;
}
export type IProfileRef = z.infer<typeof profileRef>;
export type IPrimitive = z.infer<typeof primitiveSchema>;
export type IChildSeat = z.infer<typeof childSeatSchema>;
export type IShellSelector = z.infer<typeof selectorSchema>;
export type IBakedWeapon = z.infer<typeof bakedSchema>;

/** Shell ordinals that carry a baked weapon's hardware. */
export const bakedShells = (baked: IBakedWeapon): number[] =>
  'shells' in baked ? baked.shells.map((s) => s.shell) : [baked.fused.shell];
export type ICarrier = z.infer<typeof carrierSchema>;
export type ISeat = z.infer<typeof seatSchema>;
export type IAssembly = z.infer<typeof assemblySchema>;
export type IApproval = z.infer<typeof approvalSchema>;
export type IPreparedBody = z.infer<typeof bodySchema>;
export type IMountRecipe = z.infer<typeof mountRecipeSchema>;
export type IMatingProfile = z.infer<typeof profileSchema>[number];

const guard =
  <T>(schema: z.ZodType<T>) =>
  (value: unknown): value is T =>
    schema.safeParse(value).success;
export const isPreparedBody = guard(bodySchema);
export const isSeat = guard(seatSchema);
export const isCarrier = guard(carrierSchema);
export const isAssembly = guard(assemblySchema);
export const isApproval = guard(approvalSchema);
export function isFrame(value: unknown): value is IFrame {
  return guard(frameSchema)(value) && !frameErrors(value).length;
}

export function parseProfiles(value: unknown): readonly IMatingProfile[] {
  const profiles = profileSchema.parse(value);
  const keys = new Set(profiles.map((p) => p.id));
  if (keys.size !== profiles.length) throw Error('Duplicate mating profile');
  return profiles;
}

// ---------------------------------------------------------------------------
// Connection math

const EPS = 1e-9;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scaled = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const added = (a: Vec3, b: Vec3): Vec3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
const finite = (v: readonly number[]) => v.every(Number.isFinite);

/** Columns `[right, forward, up]` with `right = forward × up`. */
export function rotation(frame: Pick<IFrame, 'forward' | 'up'>): M3 {
  return [cross(frame.forward, frame.up), frame.forward, frame.up];
}
export function determinant([a, b, c]: M3): number {
  return dot(a, cross(b, c));
}
const times = (m: M3, p: Vec3): Vec3 =>
  added(added(scaled(m[0], p[0]), scaled(m[1], p[1])), scaled(m[2], p[2]));

export function frameErrors(frame: IFrame): string[] {
  const errors: string[] = [];
  const { origin, forward, up, scale } = frame;
  if (![origin, forward, up].every(finite) || !Number.isFinite(scale))
    return ['Non-finite frame value'];
  if (!(scale > 0)) errors.push('Scale must be positive');
  if (Math.abs(Math.hypot(...forward) - 1) > EPS)
    errors.push('Forward is not a unit vector');
  if (Math.abs(Math.hypot(...up) - 1) > EPS)
    errors.push('Up is not a unit vector');
  if (Math.abs(dot(forward, up)) > EPS)
    errors.push('Forward and up are not perpendicular');
  if (!errors.length && Math.abs(determinant(rotation(frame)) - 1) > EPS)
    errors.push('Frame is not a proper rotation');
  return errors;
}

/** `origin + scale × R × p`. */
export function applyFrame(frame: IFrame, p: Vec3): Vec3 {
  return added(frame.origin, scaled(times(rotation(frame), p), frame.scale));
}
/** Rotate a direction, without translation or scale. */
export function rotateDirection(frame: IFrame, n: Vec3): Vec3 {
  return times(rotation(frame), n);
}

export const IDENTITY_FRAME: IFrame = {
  origin: [0, 0, 0],
  forward: [0, 1, 0],
  up: [0, 0, 1],
  scale: 1,
};

/** `outer × inner`: apply `inner`, then `outer`. */
export function composeFrames(outer: IFrame, inner: IFrame): IFrame {
  const R = rotation(outer);
  return {
    origin: applyFrame(outer, inner.origin),
    forward: times(R, inner.forward),
    up: times(R, inner.up),
    scale: outer.scale * inner.scale,
  };
}

export function invertFrame(frame: IFrame): IFrame {
  const [r, f, u] = rotation(frame);
  // The inverse rotation is the transpose.
  const t = (v: Vec3): Vec3 => [dot(r, v), dot(f, v), dot(u, v)];
  const s = 1 / frame.scale;
  return {
    origin: scaled(t(frame.origin), -s),
    forward: t([0, 1, 0]),
    up: t([0, 0, 1]),
    scale: s,
  };
}

/** `module_to_parent = seat × inverse(plug)`. */
export const moduleToParent = (seat: IFrame, plug: IFrame): IFrame =>
  composeFrames(seat, invertFrame(plug));

/** `child_to_body = parent_to_body × module_to_parent × child_to_module`. */
export const childToBody = (
  parentToBody: IFrame,
  module: IFrame,
  childToModule: IFrame,
): IFrame => composeFrames(composeFrames(parentToBody, module), childToModule);

/** Accept a linear map only as a uniform scale times a proper rotation.
 * Columns are the images of +X, +Y and +Z. */
export function frameFromMatrix(columns: M3, origin: Vec3): IFrame {
  if (!columns.every(finite) || !finite(origin))
    throw Error('Non-finite transform');
  const [x, y, z] = columns;
  const scale = Math.hypot(...y);
  if (!(scale > 0)) throw Error('Degenerate transform');
  if ([x, z].some((c) => Math.abs(Math.hypot(...c) - scale) > EPS * scale))
    throw Error('Non-uniform scale');
  if (
    [dot(x, y), dot(y, z), dot(z, x)].some(
      (d) => Math.abs(d) > EPS * scale * scale,
    )
  )
    throw Error('Skewed transform');
  if (determinant(columns) < 0) throw Error('Reflection');
  const frame = {
    origin,
    forward: scaled(y, 1 / scale),
    up: scaled(z, 1 / scale),
    scale,
  };
  const errors = frameErrors(frame);
  if (errors.length) throw Error(errors.join('; '));
  return frame;
}

/** The seat axes for a measured tilt, evaluated by the shared `orient`. */
export function tiltAxes(tilt: IPartTilt): Pick<IFrame, 'forward' | 'up'> {
  const axes = tilt as Parameters<typeof orient>[1];
  return { forward: orient([0, 1, 0], axes), up: orient([0, 0, 1], axes) };
}
export const seatTilt = (seat: ISeat): IPartTilt => ({
  pitch: seat.source.pitch,
  roll: seat.source.roll,
});

/** A child seat expressed as a frame in its carrier's coordinates. */
export const childFrame = (child: IChildSeat): IFrame => ({
  ...IDENTITY_FRAME,
  origin: child.offset,
  scale: child.factor,
});

// ---------------------------------------------------------------------------
// Placement resolution

export interface IPlacement {
  readonly path: string;
  /** A cleared seat: its removal applies and nothing is placed. */
  readonly cleared?: true;
  readonly module?: string;
  readonly carrier?: string;
  readonly mountIds: readonly string[];
  readonly frame: IFrame;
}

/** Resolve every occupant, cleared seat and cover of one assembly to a
 * body frame. */
export function resolvePlacements(
  recipe: IMountRecipe,
  assembly: IAssembly,
): IPlacement[] {
  const carriers = new Map(recipe.carriers.map((c) => [c.id, c]));
  const out: IPlacement[] = [];
  function visit(o: IOccupant, path: string, frame: IFrame) {
    out.push({
      path,
      ...(o.module ? { module: o.module } : {}),
      ...(o.carrier ? { carrier: o.carrier } : {}),
      mountIds: o.mountIds ?? [],
      frame,
    });
    const carrier = o.carrier ? carriers.get(o.carrier) : undefined;
    for (const child of carrier?.seats ?? []) {
      const childFrameInBody = composeFrames(frame, childFrame(child));
      const occupant = o.children?.find((c) => c.seat === child.id);
      if (occupant) visit(occupant, path + '/' + child.id, childFrameInBody);
      else if (child.empty.treatment === EmptyTreatment.Cover)
        visit(
          { seat: child.id, carrier: child.empty.carrier },
          path + '/' + child.id,
          childFrameInBody,
        );
    }
  }
  const cleared = new Set(assembly.cleared ?? []);
  for (const seat of recipe.seats) {
    const occupant = assembly.occupants.find((o) => o.seat === seat.id);
    if (occupant) visit(occupant, seat.id, seat.rest);
    else if (cleared.has(seat.id))
      out.push({
        path: seat.id,
        cleared: true,
        mountIds: [],
        frame: seat.rest,
      });
    else if (seat.empty.treatment === EmptyTreatment.Cover)
      visit({ seat: seat.id, carrier: seat.empty.carrier }, seat.id, seat.rest);
  }
  return out;
}

export function placementDigest(placements: readonly IPlacement[]): string {
  return createHash('sha256').update(JSON.stringify(placements)).digest('hex');
}

// ---------------------------------------------------------------------------
// Seat-scoped preparation

/** Edits to the print that apply only while their seat is occupied. Today
 * that is shell removal. A new kind of seat edit is another optional seat
 * field: add it here and to `IPreparation`, and the key stays valid. */
function hasSeatEdits(seat: ISeat): boolean {
  return Boolean(seat.remove?.length);
}

/** The print preparation one assembly needs: the body's own removals plus
 * the edits of every occupied seat that has any. Assemblies with equal keys
 * share one prepared body. The empty key is the plain body preparation. */
export interface IPreparation {
  /** Occupied seats with edits, in recipe order, joined by `+`. */
  readonly key: string;
  readonly seats: readonly ISeat[];
  readonly remove: readonly IShellSelector[];
}

export function bodyPreparation(recipe: IMountRecipe): IPreparation {
  return { key: '', seats: [], remove: recipe.body.remove };
}

export function assemblyPreparation(
  recipe: IMountRecipe,
  assembly: IAssembly,
): IPreparation {
  const active = new Set([
    ...assembly.occupants.map((o) => o.seat),
    ...(assembly.cleared ?? []),
  ]);
  const seats = recipe.seats.filter((s) => active.has(s.id) && hasSeatEdits(s));
  if (!seats.length) return bodyPreparation(recipe);
  return {
    key: seats.map((s) => s.id).join('+'),
    seats,
    remove: [...recipe.body.remove, ...seats.flatMap((s) => s.remove ?? [])],
  };
}

/** Each distinct preparation once, in first-use order. */
export function distinctPreparations(
  recipe: IMountRecipe,
  assemblies: readonly IAssembly[],
): ReadonlyMap<string, IPreparation> {
  const out = new Map<string, IPreparation>();
  for (const a of assemblies) {
    const p = assemblyPreparation(recipe, a);
    if (!out.has(p.key)) out.set(p.key, p);
  }
  return out;
}

/** Seats placed on an assembly's body: occupied ones and covered empties.
 * A cleared seat places nothing. */
function placedSeats(recipe: IMountRecipe, assembly: IAssembly): ISeat[] {
  const occupied = new Set(assembly.occupants.map((o) => o.seat));
  const cleared = new Set(assembly.cleared ?? []);
  return recipe.seats.filter(
    (s) =>
      occupied.has(s.id) ||
      (s.empty.treatment === EmptyTreatment.Cover && !cleared.has(s.id)),
  );
}

/** Cleared seats must exist, say they may be cleared, own a removal and not
 * also be occupied. Every assembly occupies or clears at least one seat. */
function clearErrors(recipe: IMountRecipe): string[] {
  const errors: string[] = [];
  const seats = new Map(recipe.seats.map((s) => [s.id, s]));
  for (const s of recipe.seats)
    if (s.clearable && !s.remove)
      errors.push('Seat ' + s.id + ': a clearable seat needs its own remove');
  for (const a of recipe.assemblies) {
    const where = 'Assembly ' + a.id + ': ';
    const occupied = new Set(a.occupants.map((o) => o.seat));
    const seen = new Set<string>();
    for (const id of a.cleared ?? []) {
      const seat = seats.get(id);
      if (seen.has(id)) errors.push(where + 'clears seat ' + id + ' twice');
      seen.add(id);
      if (!seat) errors.push(where + 'clears unknown seat ' + id);
      else if (!seat.clearable)
        errors.push(where + 'seat ' + id + ' is not clearable');
      if (occupied.has(id))
        errors.push(where + 'seat ' + id + ' is both occupied and cleared');
    }
    if (!occupied.size && !seen.size)
      errors.push(where + 'no occupied or cleared seat');
  }
  return errors;
}

/** Baked weapons name a real location and weapon and point at shells that
 * exist and are not always removed. */
function bakedErrors(recipe: IMountRecipe): string[] {
  const errors: string[] = [];
  const always = new Set(recipe.body.remove.map((r) => r.shell));
  const ids = new Set<string>();
  for (const b of recipe.body.baked ?? []) {
    const where = 'Baked weapon ' + b.id + ': ';
    if (ids.has(b.id)) errors.push('Duplicate baked weapon ' + b.id);
    ids.add(b.id);
    if (!mapMechLocation(b.location))
      errors.push(where + 'unknown location ' + b.location);
    if (!normalizeWeaponKey(b.weapon))
      errors.push(where + 'unknown weapon ' + b.weapon);
    for (const shell of bakedShells(b))
      if (shell >= recipe.body.source.shells)
        errors.push(where + 'shell ' + shell + ' is outside the print');
      else if (always.has(shell))
        errors.push(where + 'shell ' + shell + ' is always removed');
  }
  return errors;
}

function seatRemovalErrors(recipe: IMountRecipe): string[] {
  const errors: string[] = [];
  const owner = new Map<number, string>(
    recipe.body.remove.map((r) => [r.shell, 'the body']),
  );
  for (const seat of recipe.seats)
    for (const r of seat.remove ?? []) {
      const where = 'Seat ' + seat.id + ': shell ' + r.shell;
      if (r.shell >= recipe.body.source.shells)
        errors.push(where + ' is outside the print');
      const claimed = owner.get(r.shell);
      if (claimed)
        errors.push(
          where +
            ' is already removed by ' +
            (claimed === 'the body' ? claimed : 'seat ' + claimed),
        );
      else owner.set(r.shell, seat.id);
    }
  for (const a of recipe.assemblies) {
    const removed = new Set(
      assemblyPreparation(recipe, a).remove.map((r) => r.shell),
    );
    for (const seat of placedSeats(recipe, a))
      if (removed.has(seat.support))
        errors.push(
          'Assembly ' +
            a.id +
            ': support shell ' +
            seat.support +
            ' of seat ' +
            seat.id +
            ' is removed',
        );
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Semantic validation

function profileKey(p: IProfileRef) {
  return p.id + '@' + p.revision;
}
const sameProfile = (a: IProfileRef, b: IProfileRef) =>
  a.id === b.id && a.revision === b.revision;

/** Every error in a parsed recipe. An empty list means the recipe is
 * internally consistent. Roster and geometry checks live in `checks.ts`. */
export function recipeErrors(
  recipe: IMountRecipe,
  profiles: readonly IMatingProfile[],
): string[] {
  const errors: string[] = [];
  const known = new Set(profiles.map(profileKey));
  const checkProfile = (ref: IProfileRef, where: string) => {
    if (!known.has(profileKey(ref)))
      errors.push(where + ': unknown profile ' + profileKey(ref));
  };
  const unique = (ids: readonly string[], what: string) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) errors.push('Duplicate ' + what + ' ' + id);
      seen.add(id);
    }
  };
  const { body } = recipe;
  if (body.source.modelId !== body.id)
    errors.push('Body id must equal the source model id');
  unique(
    recipe.seats.map((s) => s.id),
    'seat',
  );
  unique(
    recipe.carriers.map((c) => c.id),
    'carrier',
  );
  unique(
    recipe.assemblies.map((a) => a.id),
    'assembly',
  );
  unique(
    recipe.approvals.map((a) => a.label),
    'approval label',
  );
  unique(
    recipe.approvals.map((a) => a.assembly),
    'approval of assembly',
  );
  const removed = new Set(body.remove.map((r) => r.shell));
  unique(
    body.remove.map((r) => String(r.shell)),
    'removed shell',
  );
  for (const s of [...body.remove, ...body.supports])
    if (s.shell >= body.source.shells)
      errors.push('Shell ' + s.shell + ' is outside the print');
  for (const s of body.supports)
    if (removed.has(s.shell))
      errors.push('Support shell ' + s.shell + ' is removed');
  if (
    body.pivot?.rule === PivotRule.SourceBounds &&
    body.source.forward !== '-y'
  )
    errors.push('The source-bounds pivot rule is only derived for -y prints');

  const carriers = new Map(recipe.carriers.map((c) => [c.id, c]));
  const isOccupant = (id: string) =>
    isModuleStyle(id) ||
    [CarrierKind.Housing, CarrierKind.Bracket, CarrierKind.Cover].includes(
      carriers.get(id)?.kind as CarrierKind,
    );
  const checkEmpty = (
    empty: ISeat['empty'],
    profile: IProfileRef,
    where: string,
  ) => {
    if (empty.treatment !== EmptyTreatment.Cover) return;
    const cover = carriers.get(empty.carrier);
    if (cover?.kind !== CarrierKind.Cover)
      errors.push(
        where + ': cover ' + empty.carrier + ' is not a cover carrier',
      );
    else if (!sameProfile(cover.plug, profile))
      errors.push(where + ': cover plug does not match the seat');
  };

  for (const c of recipe.carriers) {
    checkProfile(c.plug, 'Carrier ' + c.id);
    const bracket = c.kind === CarrierKind.Bracket;
    if (bracket !== Boolean(c.seats?.length))
      errors.push('Carrier ' + c.id + ': only a bracket has child seats');
    unique(
      (c.seats ?? []).map((s) => s.id),
      'child seat in ' + c.id,
    );
    for (const s of c.seats ?? []) {
      const where = 'Child seat ' + c.id + '/' + s.id;
      checkProfile(s.profile, where);
      checkEmpty(s.empty, s.profile, where);
      for (const id of s.allowed)
        if (!isOccupant(id)) errors.push(where + ': unknown occupant ' + id);
      if (!finite(s.offset) || !(s.factor > 0))
        errors.push(where + ': invalid placement');
    }
    if (
      c.kind === CarrierKind.Housing &&
      c.primitives.filter((p) => p.kind === PrimitiveKind.Face).length !== 1
    )
      errors.push('Carrier ' + c.id + ': a housing needs exactly one face');
  }

  const supports = new Set(body.supports.map((s) => s.shell));
  for (const seat of recipe.seats) {
    const where = 'Seat ' + seat.id;
    checkProfile(seat.profile, where);
    checkEmpty(seat.empty, seat.profile, where);
    errors.push(...frameErrors(seat.rest).map((e) => where + ': ' + e));
    const { forward, up } = tiltAxes(seatTilt(seat));
    if (
      !forward.every((v, i) => v === seat.rest.forward[i]) ||
      !up.every((v, i) => v === seat.rest.up[i])
    )
      errors.push(where + ': rest axes do not match the measured tilt');
    if (!mapMechLocation(seat.location))
      errors.push(where + ': unknown location ' + seat.location);
    // Leg weapons never turn with the torso, in the rules or on the model.
    const group = isUntwistedLegWeaponLocation(seat.location)
      ? MechPartGroup.Lower
      : MechPartGroup.Upper;
    if (seat.parent !== group)
      errors.push(
        where +
          ': ' +
          seat.location +
          ' moves with the ' +
          group +
          ' group, not ' +
          seat.parent,
      );
    if (!supports.has(seat.support))
      errors.push(where + ': support shell is not a retained support');
    for (const id of seat.allowed)
      if (!isOccupant(id)) errors.push(where + ': unknown occupant ' + id);
    for (const id of seat.fixtures) {
      const fixture = carriers.get(id);
      if (fixture?.kind !== CarrierKind.Fixture)
        errors.push(where + ': ' + id + ' is not a fixture');
      else if (!sameProfile(fixture.plug, seat.profile))
        errors.push(where + ': fixture plug does not match');
    }
  }

  errors.push(
    ...seatRemovalErrors(recipe),
    ...clearErrors(recipe),
    ...bakedErrors(recipe),
  );
  for (const a of recipe.assemblies)
    for (const item of a.depicted ?? [])
      if (!isDepictedList([item]))
        errors.push(
          'Assembly ' +
            a.id +
            ': depicted ' +
            item.name +
            ' at ' +
            item.location +
            ' is not a valid item',
        );
  const seats = new Map(recipe.seats.map((s) => [s.id, s]));
  for (const a of recipe.assemblies)
    errors.push(...assemblyErrors(a, seats, carriers));
  return errors;
}

/** An approval pins one exact assembly revision, its stock design and its
 * resolved placements. Any change needs a new review. */
export function approvalErrors(recipe: IMountRecipe): string[] {
  const errors: string[] = [];
  const assemblies = new Map(recipe.assemblies.map((a) => [a.id, a]));
  for (const p of recipe.approvals) {
    const a = assemblies.get(p.assembly);
    if (!a)
      errors.push('Approval ' + p.label + ': unknown assembly ' + p.assembly);
    else {
      if (a.revision !== p.assemblyRevision)
        errors.push('Approval ' + p.label + ': assembly revision changed');
      if (a.stockId !== p.stockId)
        errors.push(
          'Approval ' + p.label + ': stock design differs from the assembly',
        );
      const digest = placementDigest(resolvePlacements(recipe, a));
      if (digest !== p.placements)
        errors.push(
          'Approval ' +
            p.label +
            ': placements changed since review (now ' +
            digest +
            ')',
        );
    }
  }
  return errors;
}

interface ISeatSpec {
  readonly id: string;
  readonly profile: IProfileRef;
  readonly allowed: readonly string[];
  readonly empty: ISeat['empty'] | IChildSeat['empty'];
}

function assemblyErrors(
  assembly: IAssembly,
  seats: ReadonlyMap<string, ISeat>,
  carriers: ReadonlyMap<string, ICarrier>,
): string[] {
  const errors: string[] = [];
  const where = 'Assembly ' + assembly.id;
  const used = new Set<string>();
  const consume = (id: string) => {
    if (used.has(id)) errors.push(where + ': mount ID used twice ' + id);
    used.add(id);
  };
  function fill(
    occupants: readonly IOccupant[],
    specs: readonly ISeatSpec[],
    path: string,
    carriersOnPath: ReadonlySet<string>,
  ) {
    const filled = new Set<string>();
    for (const o of occupants) {
      const spec = specs.find((s) => s.id === o.seat);
      const at = path + o.seat;
      if (!spec) {
        errors.push(where + ': unknown seat ' + at);
        continue;
      }
      if (filled.has(o.seat))
        errors.push(where + ': seat with two occupants ' + at);
      filled.add(o.seat);
      const carrier = o.carrier ? carriers.get(o.carrier) : undefined;
      const occupantId = o.carrier ?? o.module;
      if (o.carrier && !carrier) {
        errors.push(where + ': unknown carrier ' + o.carrier + ' at ' + at);
        continue;
      }
      if (!occupantId || !spec.allowed.includes(occupantId))
        errors.push(
          where + ': ' + (occupantId ?? 'nothing') + ' is not allowed at ' + at,
        );
      const plug = carrier ? carrier.plug : MODULE_PLUG;
      if (!sameProfile(plug, spec.profile))
        errors.push(where + ': plug profile does not match ' + at);
      for (const id of o.mountIds ?? []) consume(id);
      const ids = o.mountIds?.length ?? 0;
      if (!carrier) {
        if (!o.module || !isModuleStyle(o.module))
          errors.push(where + ': unknown module at ' + at);
        if (ids !== 1)
          errors.push(
            where + ': a weapon module carries exactly one mount ID at ' + at,
          );
        if (o.children)
          errors.push(where + ': a weapon module has no child seats at ' + at);
        continue;
      }
      if (carriersOnPath.has(carrier.id)) {
        errors.push(where + ': carrier cycle at ' + at);
        continue;
      }
      switch (carrier.kind) {
        case CarrierKind.Housing: {
          const face = carrier.primitives.find(
            (p) => p.kind === PrimitiveKind.Face,
          );
          const rating =
            o.module && isModuleStyle(o.module)
              ? Number(/\.r(\d+)$/.exec(o.module)?.[1])
              : NaN;
          if (!ids || o.children)
            errors.push(
              where + ': a housing carries its own mount IDs at ' + at,
            );
          else if (
            face?.kind === PrimitiveKind.Face &&
            face.openings !== rating * ids
          )
            errors.push(
              where +
                ': ' +
                face.openings +
                ' openings do not fit ' +
                ids +
                ' × ' +
                o.module +
                ' at ' +
                at,
            );
          else if (face?.kind === PrimitiveKind.Face && face.split !== ids > 1)
            errors.push(
              where + ': a divided face needs one rack per half at ' + at,
            );
          break;
        }
        case CarrierKind.Bracket:
          if (ids || o.module)
            errors.push(where + ': a bracket consumes no mount ID at ' + at);
          fill(
            o.children ?? [],
            carrier.seats ?? [],
            at + '/',
            new Set([...carriersOnPath, carrier.id]),
          );
          break;
        case CarrierKind.Cover:
          if (ids || o.module || o.children)
            errors.push(
              where + ': a cover consumes its seat and no mount ID at ' + at,
            );
          break;
        default:
          errors.push(where + ': a fixture cannot occupy ' + at);
      }
    }
    for (const s of specs)
      if (
        !filled.has(s.id) &&
        !(path === '' && cleared.has(s.id)) &&
        s.empty.treatment === EmptyTreatment.Required
      )
        errors.push(where + ': undeclared empty port ' + path + s.id);
  }
  const cleared = new Set(assembly.cleared ?? []);
  fill(assembly.occupants, [...seats.values()], '', new Set());
  for (const id of assembly.retained) consume(id);
  return errors;
}

/** Each weapon at a seat location is replaced exactly once; every other
 * stock weapon is retained. A partly replaced location is a partial fit. */
export function rosterErrors(
  recipe: IMountRecipe,
  assembly: IAssembly,
  weapons: readonly {
    readonly id: string;
    readonly location: string;
    readonly name?: string;
  }[],
): string[] {
  const errors: string[] = [];
  const where = 'Assembly ' + assembly.id;
  const location = (name: string | undefined) =>
    name === undefined ? undefined : mapMechLocation(name);
  const seatLocation = new Map(
    recipe.seats.map((s) => [s.id, location(s.location)]),
  );
  const consumed = new Map<string, string>();
  const collect = (o: IOccupant, top: string) => {
    for (const id of o.mountIds ?? []) consumed.set(id, top);
    for (const c of o.children ?? []) collect(c, top);
  };
  for (const o of assembly.occupants) collect(o, o.seat);
  const replaced = new Set(
    [...consumed.values()].map((seat) => seatLocation.get(seat)),
  );
  const retained = new Set(assembly.retained);
  // Where this assembly's own seat edits take printed hardware away.
  const preparation = assemblyPreparation(recipe, assembly);
  const edited = new Map(
    preparation.seats.map((s) => [location(s.location), s.location]),
  );
  const removed = new Set(preparation.remove.map((r) => r.shell));
  const claimed = new Set<string>();
  /** Unclaimed baked weapons that can account for a kept stock weapon. */
  const bakedFor = (w: (typeof weapons)[number], at: unknown) => {
    const key = w.name === undefined ? '' : normalizeWeaponKey(w.name);
    return (recipe.body.baked ?? []).filter(
      (b) =>
        !claimed.has(b.id) &&
        key !== '' &&
        location(b.location) === at &&
        normalizeWeaponKey(b.weapon) === key,
    );
  };
  const stock = new Set(weapons.map((w) => w.id));
  for (const id of [...consumed.keys(), ...retained])
    if (!stock.has(id))
      errors.push(where + ': ' + id + ' is not a stock weapon');
  for (const w of weapons) {
    const at = location(w.location);
    const top = consumed.get(w.id);
    if (top && retained.has(w.id))
      errors.push(where + ': ' + w.id + ' is both replaced and retained');
    else if (!top && !retained.has(w.id))
      errors.push(where + ': ' + w.id + ' is unaccounted for');
    else if (top && seatLocation.get(top) !== at)
      errors.push(
        where + ': ' + w.id + ' is not mounted at its stock location',
      );
    else if (!top) {
      // Kept: a declared baked weapon accounts for it when its hardware
      // survives this assembly. Without a declaration, the location rules.
      const matches = bakedFor(w, at);
      const intact = matches.find(
        (b) => !bakedShells(b).some((shell) => removed.has(shell)),
      );
      if (intact) claimed.add(intact.id);
      else if (matches.length)
        errors.push(
          where +
            ': ' +
            w.id +
            ' is retained, but its baked hardware ' +
            matches[0].id +
            ' is removed',
        );
      else {
        if (replaced.has(at))
          errors.push(
            where + ': partial fit, ' + w.id + ' stays at a replaced location',
          );
        if (edited.has(at))
          errors.push(
            where +
              ': ' +
              w.id +
              ' is retained, but its print hardware at ' +
              edited.get(at) +
              ' is removed',
          );
      }
    }
  }
  return errors;
}

/** Parse and validate one body recipe, reporting every problem at once.
 * A draft skips the approval pins so an author can review new output. */
export function parseMountRecipe(
  value: unknown,
  profiles: readonly IMatingProfile[],
  draft = false,
): IMountRecipe {
  const recipe = mountRecipeSchema.parse(value);
  const errors = [
    ...recipeErrors(recipe, profiles),
    ...(draft ? [] : approvalErrors(recipe)),
  ];
  if (errors.length)
    throw Error(
      'Invalid mount recipe ' + recipe.body.id + ':\n' + errors.join('\n'),
    );
  return recipe;
}

export function isMountRecipe(
  value: unknown,
  profiles: readonly IMatingProfile[],
): value is IMountRecipe {
  const parsed = mountRecipeSchema.safeParse(value);
  return (
    parsed.success &&
    !recipeErrors(parsed.data, profiles).length &&
    !approvalErrors(parsed.data).length
  );
}
