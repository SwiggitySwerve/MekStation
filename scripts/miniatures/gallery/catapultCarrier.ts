/**
 * Offline fits for separately modeled Catapult prints. Each fit uses the
 * pinned source conversion for that design and its own shell measurements.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Box3, Ray, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  applyFrame,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
  hardpointTableErrors,
  type ISeatHardpoint,
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  effectiveSection,
  resolveOmittedSections,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from './refine';
import type { IMeasuredMouth } from './stockPieces';
import type { IGalleryGeometry } from './types';

import { physicalSectionsForBody } from '../mounts/hardpoints';
import { readRecipes } from '../recipes';
import { barrelFaces, firstHit, type IBarrelAxis } from './barrelAxis';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { handOverHipTops } from './hipTops';
import { galleryDir, inspectPrint, readGalleryLevel } from './inputs';
import { readGalleryRoster, rosterStatus } from './rosters';
import { candidateLibrary, stockPieceHardware } from './stockPieces';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { createGalleryVerifier } from './verify';

export const CATAPULT_K2 = 'catapult-cplt-k2';
export const CATAPULT_K3 = 'catapult-cplt-k3';
export const CATAPULT_K5 = 'catapult-cplt-k5';
export const CATAPULT_H2 = 'catapult-cplt-h2';
const supported = [CATAPULT_K2, CATAPULT_K3, CATAPULT_K5, CATAPULT_H2] as const;

export interface ICatapultSocket {
  readonly id: string;
  readonly location: L;
  readonly style: ModuleStyle;
  /** The final shell defines the bore center. All selected shells detach. */
  readonly shells: readonly number[];
  /** This housing must remain on the body. */
  readonly support: number;
  /** Use the housing face unless a removable collar surrounds the bore. */
  readonly flange?: number;
}
export interface ICatapultCarrier {
  readonly id: (typeof supported)[number];
  readonly reviewed: Readonly<Record<MountLevel, string>>;
  sockets(level: MountLevel): readonly ICatapultSocket[];
  measure?(
    mesh: IStripMesh,
    slot: ICatapultSocket,
    reference: ISeatHardpoint | undefined,
    level: MountLevel,
  ): {
    seat: ISeatHardpoint;
    mouths?: readonly IMeasuredMouth[];
  };
  adjustCuts?(
    mesh: IStripMesh,
    cuts: readonly ISectionCut[],
    sockets: readonly ICatapultSocket[],
    level: MountLevel,
  ): readonly ISectionCut[];
}
interface ICatapultLevel {
  readonly original: readonly IMiniatureSurface[];
  readonly body: readonly IMiniatureSurface[];
  readonly table: GalleryTable;
  readonly pieces: readonly {
    key: string;
    style: ModuleStyle;
    seat: ISeatHardpoint;
    surfaces: readonly IMiniatureSurface[];
  }[];
  readonly hardware: ReturnType<typeof stockPieceHardware>;
  readonly stock: ReturnType<typeof assembleCustomMount>;
  readonly empty: ReturnType<typeof assembleCustomMount>;
  assemble(
    omittedSections?: readonly S[],
  ): ReturnType<typeof assembleCustomMount>;
  readonly stockIssues: readonly string[];
  readonly sectionIssues: readonly string[];
}
export interface ICatapultCandidate {
  readonly modelId: string;
  readonly stockId: string;
  readonly approved: false;
  readonly levels: Readonly<Record<MountLevel, ICatapultLevel>>;
}

/** The K2 and K3 share a gun layout. Their housings, weapon style and shell
 * ordinals vary by conversion. Paired torso collars stay on the hull. */
export function kSeriesSockets(input: {
  leftSupport: number;
  rightSupport: number;
  leftFlange: number;
  firstLaser: number;
  style: 'ppc.s2' | 'ppc.er.s2';
}): readonly ICatapultSocket[] {
  const {
    leftSupport,
    rightSupport,
    leftFlange: f,
    firstLaser: t,
    style,
  } = input;
  return [
    {
      id: 'left-pod',
      location: L.LEFT_ARM,
      support: leftSupport,
      flange: f,
      shells: [f, f + 2, f + 3],
      style,
    },
    {
      id: 'right-pod',
      location: L.RIGHT_ARM,
      support: rightSupport,
      flange: f + 1,
      shells: [f + 1, f + 4, f + 5],
      style,
    },
    {
      id: 'left-torso-laser',
      location: L.LEFT_TORSO,
      support: 2,
      shells: [t],
      style: 'laser.s2',
    },
    {
      id: 'left-torso-machine-gun',
      location: L.LEFT_TORSO,
      support: 4,
      shells: [t + 2],
      style: 'machine-gun.s1',
    },
    {
      id: 'right-torso-laser',
      location: L.RIGHT_TORSO,
      support: 1,
      shells: [t + 1],
      style: 'laser.s2',
    },
    {
      id: 'right-torso-machine-gun',
      location: L.RIGHT_TORSO,
      support: 3,
      shells: [t + 3],
      style: 'machine-gun.s1',
    },
  ];
}

/** Losing a leg leaves its hip drum and takes every other casting on that
 * side. The drum is the print's side casting that reaches the waist and hangs
 * down the least. That fits these prints; a thin plate on the waist would be
 * taken for it, so the tests pin each drum. Read the finished body: a hip top
 * that joined a casting raises it. The plane's height is only a proposal,
 * midway between the mean corner heights of the drum and of the highest
 * casting to go; the app's own selector must then take exactly those
 * castings, and every other casting the print has on that side must be among
 * them. */
export function keepHipDrums(
  print: readonly IMiniatureSurface[],
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): ISectionCut[] {
  const source = stripMesh(print, G.Lower),
    legs = stripMesh(body, G.Lower);
  const waist = Math.max(...source.shells.map((s) => s.hi[2]));
  type Shell = IStripMesh['shells'][number];
  const corners = (mesh: IStripMesh, shell: Shell) =>
    shell.triangles.flatMap((t) =>
      [0, 1, 2].map((i) => {
        const v = 3 * mesh.indices[3 * t + i];
        return mesh.positions.subarray(v, v + 3);
      }),
    );
  const at = (point: Float32Array) => pointKey(point[0], point[1], point[2]);
  const height = (shell: Shell) => {
    const points = corners(legs, shell);
    return points.reduce((sum, p) => sum + p[2], 0) / points.length;
  };
  return cuts.map((cut): ISectionCut => {
    const { section, group, bounds } = cut;
    const sign =
      section === S.LEFT_THIGH ? -1 : section === S.RIGHT_THIGH ? 1 : 0;
    if (!sign) return cut;
    const onSide = (s: Shell) => sign * s.lo[0] > 0 && sign * s.hi[0] > 0;
    const [drum] = source.shells
      .filter((s) => onSide(s) && s.hi[2] === waist)
      .sort((a, b) => b.lo[2] - a.lo[2]);
    const mark = drum && at(corners(source, drum)[0]);
    const kept = legs.shells.find((s) =>
      corners(legs, s).some((p) => at(p) === mark),
    );
    const going = legs.shells.filter((s) => onSide(s) && s !== kept);
    const unclear = () => Error('Catapult unclear hip drum ' + section);
    if (!kept || !going.length || !bounds) throw unclear();
    // The pelvis can hang below that plane inside the box. Pull the box's
    // inner face out to the castings that go. The box never grows, so a
    // casting outside it still fails the check.
    const lo: [number, number, number] = [...bounds.lo],
      hi: [number, number, number] = [...bounds.hi];
    if (sign > 0)
      lo[0] = Math.max(lo[0], Math.min(...going.map((s) => s.lo[0])));
    else hi[0] = Math.min(hi[0], Math.max(...going.map((s) => s.hi[0])));
    const z = (height(kept) + Math.max(...going.map(height))) / 2;
    const placed: ISectionCut = {
      section,
      group,
      mode: SectionCutMode.REMOVE_SHELLS,
      bounds: { lo, hi },
      plane: { point: [0, 0, z], normal: [0, 0, -1] },
    };
    if (!selectsExactly(body, legs, placed, going)) throw unclear();
    // A moved top can weld a casting to the drum, which would then stay.
    const gone = new Set(going.flatMap((s) => corners(legs, s)).map(at));
    const stays = (s: Shell) =>
      !corners(source, s).every((p) => gone.has(at(p)));
    if (source.shells.some((s) => s !== drum && onSide(s) && stays(s)))
      throw unclear();
    return placed;
  });
}

/** Match equal styles by occurrence in canonical loadout order. A support
 * can carry several weapons, but a physical shell can only leave once. */
export function bindCatapultSockets(
  sockets: readonly ICatapultSocket[],
  weapons: ReturnType<typeof rosterStatus>['weapons'],
): string[] {
  if (!sockets.length || weapons.length !== sockets.length)
    throw Error('Incomplete Catapult stock roster');
  const ids = new Set<string>(),
    used = new Set<number>();
  const available = [...weapons];
  if (
    weapons.some((w) => !w.instanceId) ||
    new Set(weapons.map((w) => w.instanceId)).size !== weapons.length
  )
    throw Error('Missing or duplicate stock instance');
  const supports = new Set(sockets.map((s) => s.support));
  return sockets.map(({ id, shells, support, flange, location, style }) => {
    if (!id.trim() || ids.has(id) || !shells.length)
      throw Error('Invalid Catapult socket ' + id);
    ids.add(id);
    if (!Number.isInteger(support) || support < 0)
      throw Error('Invalid support ' + id);
    if (flange !== undefined && flange !== support && !shells.includes(flange))
      throw Error('Unrelated flange ' + id);
    for (const n of shells) {
      if (!Number.isInteger(n) || n < 0 || used.has(n) || supports.has(n))
        throw Error('Invalid or reused detachable shell ' + n);
      used.add(n);
    }
    const index = available.findIndex(
      (w) =>
        w.location === location &&
        w.isRearMounted === false &&
        w.style === style,
    );
    if (index < 0) throw Error('Unexpected Catapult stock roster ' + id);
    return available.splice(index, 1)[0].instanceId;
  });
}

/** The gun collars sit inboard of the side armor cut but alongside the
 * protruding cockpit. Remove each pair intact before clipping its torso. */
export function collarOwnership(
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  sockets: readonly ICatapultSocket[],
): ISectionCut[] {
  const collars = [L.LEFT_TORSO, L.RIGHT_TORSO].map((location): ISectionCut => {
    const box = new Box3();
    for (const slot of sockets)
      if (slot.location === location) {
        const s = mesh.shells[slot.support];
        box.expandByPoint(new Vector3(...s.lo));
        box.expandByPoint(new Vector3(...s.hi));
      }
    if (box.isEmpty())
      throw Error('Missing Catapult torso collars ' + location);
    const lo = box.min.toArray(),
      hi = box.max.toArray();
    return {
      group: G.Upper,
      section: effectiveSection(undefined, location)!,
      mode: SectionCutMode.REMOVE_SHELLS,
      bounds: { lo, hi },
      plane: { point: lo, normal: [0, 1, 0] },
    };
  });
  return [
    ...collars,
    ...cuts.map((cut): ISectionCut => {
      if (cut.section !== S.HEAD || !cut.bounds) return cut;
      const { lo, hi } = cut.bounds;
      return {
        ...cut,
        bounds: {
          lo: [Math.max(lo[0], collars[0].bounds!.hi[0]), lo[1], lo[2]],
          hi: [Math.min(hi[0], collars[1].bounds!.lo[0]), hi[1], hi[2]],
        },
      };
    }),
  ];
}

/** Keep both detail levels in one measured frame without masking a change
 * to the independently observed surface normal on the board conversion. */
export function boreBasis(
  mesh: IStripMesh,
  slot: ICatapultSocket,
  reference?: ISeatHardpoint,
): { forward: Vector3; up: Vector3; right: Vector3 } {
  // The broadest axial flange facet survives on both LODs, including when
  // the decimated bore rim has too few coplanar points for a circle fit.
  const flat = barrelFaces(
    mesh,
    { kind: 'shell', shell: slot.flange ?? slot.support },
    1,
  )
    .map((t) => new Triangle(...t))
    .filter((t) => Math.abs(t.getNormal(new Vector3()).y) > 0.99)
    .sort((a, b) => b.getArea() - a.getArea())[0];
  if (!flat) throw Error('Catapult missing flange ' + slot.id);
  const forward = flat.getNormal(new Vector3());
  if (forward.y < 0) forward.negate();
  if (reference) {
    const studio = new Vector3(...reference.anchor.rest.forward);
    if (forward.distanceTo(studio) > 1e-5)
      throw Error('Catapult unmatched bore direction ' + slot.id);
    forward.copy(studio);
  }
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  return { forward, up, right };
}

export function measuredSeat(
  mesh: IStripMesh,
  slot: ICatapultSocket,
  reference?: ISeatHardpoint,
): ISeatHardpoint {
  const { forward, up, right } = boreBasis(mesh, slot, reference);
  const faces = (shell: number) =>
    barrelFaces(mesh, { kind: 'shell', shell }, 1);
  const local = (v: Vector3) =>
    new Vector3(v.dot(right), v.dot(forward), v.dot(up));
  const barrel = faces(slot.shells[slot.shells.length - 1]);
  const bore = new Box3().setFromPoints(barrel.flat().map(local));
  const size = new Box3()
    .setFromPoints(slot.shells.flatMap(faces).flat().map(local))
    .getSize(new Vector3());
  const mid = bore.getCenter(new Vector3());
  const tip = right
    .clone()
    .multiplyScalar(mid.x)
    .addScaledVector(up, mid.z)
    .addScaledVector(forward, bore.max.y);
  const depth = firstHit(
    new Ray(tip, forward.clone().negate()),
    faces(slot.support),
  );
  if (!(depth > 0 && depth < size.y))
    throw Error('Catapult unsupported bore ' + slot.id + ' ' + depth);
  return catapultSeat(slot, {
    frame: {
      origin: tip.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
    width: size.x,
    height: size.z,
    reach: depth,
  });
}

/** Artist dimensions are in body units. Locate the heel behind the contact
 * along the measured axis without changing the retained muzzle position. */
export function catapultSeat(
  slot: ICatapultSocket,
  { frame: pose, width, height, reach: depth }: IBarrelAxis,
): ISeatHardpoint {
  if (
    pose.scale !== 1 ||
    pose.forward[1] <= 0 ||
    frameErrors(pose).length ||
    ![width, height, depth].every((v) => Number.isFinite(v) && v > 0)
  )
    throw Error('Invalid Catapult measurement ' + slot.id);
  const rest = {
    ...pose,
    origin: applyFrame(pose, [0, -depth - HEEL_INSET, 0]),
  };
  return {
    id: slot.id,
    group: G.Upper,
    location: slot.location,
    section: effectiveSection(undefined, slot.location)!,
    facing: HardpointFacing.FRONT,
    customOnly: true,
    anchor: { kind: HardpointAnchorKind.SEAT, seatId: slot.id, rest },
    barrelFit: { width, height, front: depth + HEEL_INSET },
  };
}

function prepareLevel(
  spec: ICatapultCarrier,
  asset: IMiniatureAsset,
  level: MountLevel,
  directory: string,
  geometry: IGalleryGeometry,
  roster: Awaited<ReturnType<typeof readGalleryRoster>>,
  reference?: ICatapultLevel,
): ICatapultLevel {
  const original = readGalleryLevel(asset, level, directory);
  const mesh = stripMesh(original, G.Upper);
  const contacts = new ShellContacts(mesh),
    remove = new StripEdits(mesh);
  const status = rosterStatus(roster, false);
  if (status.issues) throw Error('Incomplete stock roster ' + asset.id);
  const sockets = spec.sockets(level);
  const keys = bindCatapultSockets(sockets, status.weapons);
  const selected = sockets.map((slot, index) => {
    const key = keys[index],
      prior = reference?.pieces[index];
    if (
      reference &&
      (prior?.key !== key ||
        prior.style !== slot.style ||
        prior.seat.id !== slot.id ||
        prior.seat.location !== slot.location)
    )
      throw Error('Unmatched Catapult detail socket ' + slot.id);
    const triangles = slot.shells.flatMap((n) => {
      if (!mesh.shells[n] || !contacts.neighbors(n).includes(slot.support))
        throw Error('Unseated Catapult shell ' + n);
      return mesh.shells[n].triangles;
    });
    const edits = new StripEdits(mesh);
    if (!edits.remove(triangles) || !remove.remove(triangles))
      throw Error('Unsafe Catapult separation ' + slot.id);
    const { seat, mouths } = spec.measure?.(mesh, slot, prior?.seat, level) ?? {
      seat: measuredSeat(mesh, slot, prior?.seat),
    };
    if (
      seat.id !== slot.id ||
      seat.location !== slot.location ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.group !== G.Upper ||
      seat.section !== effectiveSection(undefined, slot.location)
    )
      throw Error('Wrong measured Catapult socket ' + slot.id);
    return {
      seat,
      mouths,
      key,
      style: slot.style,
      surfaces: edits.removed(original),
    };
  });
  const stripped = merge(remove.apply(original));
  const { configuration, sections } = geometry;
  const cuts = galleryCutPlan(stripped, geometry).refined;
  const planned = spec.adjustCuts?.(mesh, cuts, sockets, level) ?? cuts;
  // A lost leg leaves its hip drum, on every Catapult print. The hip rules
  // are checked on those cuts, the ones that ship.
  const { body, cuts: sectionCuts } = handOverHipTops(
    spec.id,
    level,
    stripped,
    planned,
    (handed) => keepHipDrums(stripped, handed, planned),
  );
  const table: GalleryTable = {
    version: 1,
    chassisId: asset.id,
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration,
    sections,
    joints: [],
    hardpoints: selected.map((p) => p.seat),
    sectionCuts,
  };
  const errors = hardpointTableErrors(table);
  if (errors.length) throw Error('Catapult invalid seats ' + errors.join(', '));
  const library = candidateLibrary({ bodyId: asset.id, level }, body, selected);
  const hardware = stockPieceHardware(
    library,
    new Map(
      selected.map(({ key, style, seat, surfaces, mouths }) => [
        seat,
        {
          instanceId: key,
          style,
          surfaceHash: surfaceDigest(surfaces),
          mouths,
        },
      ]),
    ),
  );
  const pieces = selected.map(({ key, style, seat }) => ({
    key,
    style,
    seat,
    surfaces: library.pieces.get(key)!,
  }));
  const input = { assetId: asset.id, bodySurfaces: body, table, level };
  const assemble = (omittedSections: readonly S[] = []) =>
    assembleCustomMount(
      {
        ...input,
        loadout: roster.loadout,
        omittedSections: resolveOmittedSections(omittedSections, configuration),
      },
      hardware,
    );
  const stock = assemble(),
    empty = assembleCustomMount({ ...input, loadout: [] }, hardware);
  // A valid placement list can still conceal a generic replacement if an
  // assembler copies a socket or the resolver fails to return its MKPL part.
  const expected = merge([...body, ...pieces.flatMap((p) => p.surfaces)]);
  if (
    !isDeepStrictEqual(stock.surfaces, expected) ||
    !isDeepStrictEqual(empty.surfaces, body)
  )
    throw Error('Catapult stock geometry mismatch ' + asset.id + ' ' + level);
  for (const p of pieces)
    if (
      !stock.placements.some(
        (w) =>
          w.instanceId === p.key &&
          w.hardpointId === p.seat.id &&
          w.style === p.style,
      )
    )
      throw Error('Catapult unmatched hardpoint ' + p.key);
  const verifier = createGalleryVerifier(body, table, level, hardware);
  const stockIssues = verifier.checkLoadout(roster.loadout);
  // Damage probes mount the generic exercise loadout. Inspect the same
  // hardware they assemble, even when a probe style also exists in stock.
  const sectionIssues = createGalleryVerifier(
    body,
    table,
    level,
  ).checkSections();
  return {
    original,
    body,
    table,
    pieces,
    hardware,
    stock,
    empty,
    assemble,
    stockIssues,
    sectionIssues,
  };
}

/** Only an exact artist match can enter this offline review, even when the
 * normal gallery default for the chassis already has a prepared body. */
export async function prepareCatapultCarrier(
  spec: ICatapultCarrier,
  asset: IMiniatureAsset,
  stockId: string,
  directory = galleryDir,
): Promise<ICatapultCandidate> {
  const { id, reviewed } = spec;
  if (
    !supported.includes(id) ||
    stockId !== id ||
    asset.id !== id ||
    asset.designId !== id ||
    asset.board.sha256 !== reviewed.board ||
    asset.studio.sha256 !== reviewed.studio ||
    !isDeepStrictEqual(stockModel(id), asset)
  )
    throw Error('Catapult print or stock identity mismatch ' + stockId);
  const recipe = readRecipes().find((r) => r.models.some((m) => m.id === id));
  const entry = recipe?.models.find((m) => m.id === id);
  if (!recipe || !entry) throw Error('Missing Catapult source identity ' + id);
  inspectPrint(asset, entry, recipe.sourceId);
  const { waist, cockpit, rigid } = { ...recipe.treatment, ...entry.alignment };
  const configuration = C.BIPED;
  const geometry = {
    configuration,
    waist,
    cockpit,
    rigid: !!rigid,
    sections: physicalSectionsForBody(id, configuration),
  };
  const roster = await readGalleryRoster(stockId, configuration);
  const studio = prepareLevel(
    spec,
    asset,
    MountLevel.Studio,
    directory,
    geometry,
    roster,
  );
  const board = prepareLevel(
    spec,
    asset,
    MountLevel.Board,
    directory,
    geometry,
    roster,
    studio,
  );
  return {
    modelId: asset.id,
    stockId,
    approved: false as const,
    levels: { board, studio },
  };
}
