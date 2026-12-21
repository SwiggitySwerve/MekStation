/**
 * Own-print fit for the Scorpion SCP-10M. MegaMek mounts its LRM 10 in the
 * left torso and its Heavy PPC in the right torso. The artist placed the
 * launcher on a roof rack over the hull centerline and the PPC on the right
 * roof. The whole quad is one rigid welded shell, so both weapons are cut
 * from it by planes and connectivity. The rack belongs to the left torso.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import {
  groupBounds,
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  sculpt,
  surfaces as sculptedSurfaces,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  parseStyle,
  sculptModule,
} from '@/components/gameplay/miniatureAssets/weapons';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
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

import type { ICatapultCandidate } from './catapultCarrier';
import type { GalleryTable } from './refine';
import type { IGalleryGeometry, IRemoval } from './types';

import { connectedVertices } from '../articulation';
import { physicalSectionsForBody } from '../mounts/hardpoints';
import { readRecipes } from '../recipes';
import { galleryCutPlan } from './cuts';
import { galleryDir, inspectPrint, readGalleryLevel } from './inputs';
import { flankWallCut, roofCannon } from './quadRoof';
import { readGalleryRoster, rosterStatus } from './rosters';
import { receiverCut } from './scorpionReceiver';
import { applyScorpionThighs, pairedScorpionThighs } from './scorpionThighs';
import { candidateLibrary, stockPieceHardware } from './stockPieces';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { createGalleryVerifier } from './verify';
import { countOpenSeams } from './verifySeams';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export const SCORPION_10M = 'scorpion-scp-10m';

/** Only these conversions were measured for this fit. */
const reviewed: Readonly<Record<MountLevel, string>> = {
  board: '3e2b6c9cca9726a9f9ef575552f13b7e6fea8dd8b39912761dabb34c03ce847c',
  studio: '8aa6ef73ca6664ef42cd1d513ccee10bb053f08d8e085398ca99c6ff566a8945',
};

type Surfaces = readonly IMiniatureSurface[];

interface IPiece {
  readonly key: string;
  readonly style: ModuleStyle;
  readonly seat: ISeatHardpoint;
  readonly surfaces: Surfaces;
}

/** Keep the part of a removed selection on the far side of the plane. */
function farSide(removed: Surfaces, cut: ISectionCut): Surfaces {
  const { point, normal } = cut.plane;
  const flip: ISectionCut = {
    ...cut,
    plane: { point, normal: [-normal[0], -normal[1], -normal[2]] },
  };
  return segmentBodySurfaces(removed, [cut.section], [flip]).surfaces;
}

/** The barrel ahead of the receiver face, measured like the SCP-1N's. */
function heavyPpc(surfaces: Surfaces) {
  const found = roofCannon(surfaces, L.RIGHT_TORSO);
  const axis = found?.gun.axis;
  if (!found || !axis) throw Error('Scorpion SCP-10M roof PPC not found');
  const { body, gun, removed, cut } = found;
  return { body, gun, axis, piece: farSide(removed, cut) };
}

/**
 * The rack stands on a pedestal welded to a flat roof deck. Descend from
 * the rack's top until its connected part reaches past the hull center or
 * forward toward the visor. That level is the deck. Clip just above it.
 */
function roofRack(surfaces: Surfaces) {
  const mesh = stripMesh(surfaces, G.Lower);
  const { positions: p, indices } = mesh;
  const count = p.length / 3;
  const { height } = galleryBounds(surfaces);
  const { eye } = galleryEyes(surfaces, G.Lower);
  if (mesh.shells.length !== 1 || !eye.has)
    throw Error('Scorpion SCP-10M rack needs one rigid shell');
  const band = height / 7,
    visor = eye.lo[1] / 2;
  let seed = -1;
  for (let v = 0; v < count; v++)
    if (
      Math.abs(p[3 * v]) < band &&
      p[3 * v + 1] < 0 &&
      (seed < 0 || p[3 * v + 2] > p[3 * seed + 2])
    )
      seed = v;
  if (seed < 0) throw Error('Scorpion SCP-10M rack top not found');
  const component = (level: number) => {
    const above = (v: number) => p[3 * v + 2] > level;
    const root = connectedVertices(count, indices, above);
    const id = root(seed);
    return (v: number) => above(v) && root(v) === id;
  };
  const isolated = (level: number) => {
    const inside = component(level);
    for (let v = 0; v < count; v++)
      if (inside(v) && (Math.abs(p[3 * v]) >= band || p[3 * v + 1] >= visor))
        return false;
    return true;
  };
  const top = p[3 * seed + 2];
  const levels = [
    ...new Set(
      Array.from({ length: count }, (_, v) => p[3 * v + 2]).filter(
        (z) => z > eye.hi[2] && z < top,
      ),
    ),
  ].sort((a, b) => a - b);
  // Lower levels include more of the hull, so isolation is monotone.
  let lo = 0,
    hi = levels.length - 1;
  if (hi < 0 || !isolated(levels[hi]) || isolated(levels[0]))
    throw Error('Scorpion SCP-10M rack deck not found');
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (isolated(levels[mid])) hi = mid;
    else lo = mid;
  }
  const deck = levels[hi];
  const rack = component(deck);
  let base = Infinity;
  for (let v = 0; v < count; v++)
    if (rack(v)) base = Math.min(base, p[3 * v + 2]);
  const floor = (deck + base) / 2;
  const inside = component(floor);
  const selected: number[] = [];
  for (let t = 0; t < indices.length; t += 3)
    if ([0, 1, 2].some((j) => inside(indices[t + j]))) selected.push(t / 3);
  const edits = new StripEdits(mesh);
  if (!edits.remove(selected)) throw Error('Scorpion SCP-10M unsafe rack');
  const removed = edits.removed(surfaces);
  const cut: ISectionCut = {
    section: S.LEFT_TORSO,
    group: G.Lower,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0, 0, floor], normal: [0, 0, 1] },
    clipBounds: true,
    bounds: { lo: mesh.shells[0].lo, hi: mesh.shells[0].hi },
  };
  const below = segmentBodySurfaces(removed, [cut.section], [cut]);
  const piece = farSide(removed, cut);
  const body = merge([...edits.apply(surfaces), ...below.surfaces]);
  if (
    !below.capTriangles ||
    stripMesh(body, G.Lower).shells.length !== 1 ||
    stripMesh(piece, G.Lower).shells.length !== 1 ||
    countOpenSeams(surfaces, body, [cut])
  )
    throw Error('Scorpion SCP-10M rack does not separate cleanly');
  return { body, piece, deck, floor };
}

/** Whole-degree pitch of the rack's broad front face. */
function facePitch(piece: Surfaces): number {
  const sum = new Vector3(),
    n = new Vector3(),
    t = new Triangle();
  for (const { positions, indices } of piece)
    for (let i = 0; i < indices.length; i += 3) {
      t.a.fromArray(positions, 3 * indices[i]);
      t.b.fromArray(positions, 3 * indices[i + 1]);
      t.c.fromArray(positions, 3 * indices[i + 2]);
      t.getNormal(n);
      if (n.y > 0.9 && Math.abs(n.x) < 0.02)
        sum.addScaledVector(n, t.getArea());
    }
  if (!(sum.y > 0)) throw Error('Scorpion SCP-10M rack face not found');
  return Math.round((Math.atan2(sum.z, sum.y) * 180) / Math.PI);
}

function seatFor(
  id: string,
  location: L,
  rest: ISeatHardpoint['anchor']['rest'],
  extra: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id,
    group: G.Lower,
    location,
    section: effectiveSection(undefined, location)!,
    facing: HardpointFacing.FRONT,
    customOnly: true,
    anchor: { kind: HardpointAnchorKind.SEAT, seatId: id, rest },
    ...extra,
  };
}

/** Bury the heel behind the measured muzzle, as the Catapult prints do. */
function barrelSeat(
  axis: ReturnType<typeof heavyPpc>['axis'],
  prior?: ISeatHardpoint,
) {
  const { frame, width, height, reach } = axis;
  const forward = prior ? prior.anchor.rest.forward : frame.forward;
  const up = prior ? prior.anchor.rest.up : frame.up;
  if (
    prior &&
    new Vector3(...frame.forward).distanceTo(new Vector3(...forward)) > 0.01
  )
    throw Error('Scorpion SCP-10M unmatched PPC direction');
  const pose = { ...frame, forward, up, scale: 1 };
  return seatFor(
    'rt-barrel',
    L.RIGHT_TORSO,
    {
      ...pose,
      origin: applyFrame(pose, [0, -reach - HEEL_INSET, 0]),
    },
    { barrelFit: { width, height, front: reach + HEEL_INSET } },
  );
}

/**
 * The rack fires along its face normal. A replacement launcher keeps that
 * aim and starts at the rack's rear. Size the seat for the stock launcher:
 * the generic LRM 10's rear bottom edge sinks one heel inset into the deck.
 */
function rackSeat(
  piece: Surfaces,
  deck: number,
  pitch: number,
  style: ModuleStyle,
) {
  const a = (pitch * Math.PI) / 180;
  const forward: FrameVec3 = [0, Math.cos(a), Math.sin(a)];
  const up: FrameVec3 = [0, -Math.sin(a), Math.cos(a)];
  let x0 = Infinity,
    x1 = -Infinity,
    back = Infinity;
  const v = new Vector3(),
    f = new Vector3(...forward);
  for (const { positions } of piece)
    for (let i = 0; i < positions.length; i += 3) {
      v.fromArray(positions, i);
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      back = Math.min(back, v.dot(f));
    }
  const module = sculptedSurfaces(
    sculpt(MountLevel.Studio, (s) => sculptModule(s, style)),
    G.Lower,
  );
  const half = -groupBounds(module, G.Lower).lo[2];
  // Solve for the rear point on the axis: its bottom edge lies at
  // deck - HEEL_INSET, and it lies on the rack's rear plane.
  const z = deck - HEEL_INSET + half * up[2];
  const y = (back - z * forward[2]) / forward[1];
  return seatFor('lt-roof', L.LEFT_TORSO, {
    origin: [(x0 + x1) / 2, y, z],
    forward,
    up,
    scale: 1,
  });
}

interface IScorpionLevel {
  readonly original: Surfaces;
  readonly body: Surfaces;
  readonly gun: IRemoval;
  readonly pieces: readonly IPiece[];
}

function stripLevel(
  original: Surfaces,
  keys: { rack: string; ppc: string },
  styles: { rack: ModuleStyle; ppc: ModuleStyle },
  reference?: IScorpionLevel,
): IScorpionLevel {
  const ppc = heavyPpc(original);
  const rack = roofRack(ppc.body);
  const pitch = facePitch(rack.piece);
  const prior = (key: string) => reference?.pieces.find((p) => p.key === key);
  const rackPrior = prior(keys.rack)?.seat;
  if (
    rackPrior &&
    !isDeepStrictEqual(
      rackPrior.anchor.rest.forward,
      rackSeat(rack.piece, rack.deck, pitch, styles.rack).anchor.rest.forward,
    )
  )
    throw Error('Scorpion SCP-10M unmatched rack pitch');
  const pieces: IPiece[] = [
    {
      key: keys.rack,
      style: styles.rack,
      seat: rackSeat(rack.piece, rack.deck, pitch, styles.rack),
      surfaces: rack.piece,
    },
    {
      key: keys.ppc,
      style: styles.ppc,
      seat: barrelSeat(ppc.axis, prior(keys.ppc)?.seat),
      surfaces: ppc.piece,
    },
  ];
  return { original, body: rack.body, gun: ppc.gun, pieces };
}

function finishLevel(
  asset: IMiniatureAsset,
  level: MountLevel,
  geometry: IGalleryGeometry,
  roster: Awaited<ReturnType<typeof readGalleryRoster>>,
  { original, body, pieces: selected }: IScorpionLevel,
  sectionCuts: readonly ISectionCut[],
): ICatapultCandidate['levels'][MountLevel] {
  const { configuration, sections } = geometry;
  const table: GalleryTable = {
    version: 1,
    chassisId: asset.id,
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration,
    rigid: true,
    sections,
    joints: [],
    hardpoints: selected.map((p) => p.seat),
    sectionCuts,
  };
  const errors = hardpointTableErrors(table);
  if (errors.length)
    throw Error('Scorpion SCP-10M invalid seats ' + errors.join(', '));
  const library = candidateLibrary({ bodyId: asset.id, level }, body, selected);
  const hardware = stockPieceHardware(
    library,
    new Map(
      selected.map(({ key, style, seat, surfaces }) => [
        seat,
        { instanceId: key, style, surfaceHash: surfaceDigest(surfaces) },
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
  const expected = merge([...body, ...pieces.flatMap((p) => p.surfaces)]);
  if (
    !isDeepStrictEqual(stock.surfaces, expected) ||
    !isDeepStrictEqual(empty.surfaces, body)
  )
    throw Error('Scorpion SCP-10M stock geometry mismatch ' + level);
  for (const p of pieces)
    if (
      !stock.placements.some(
        (w) =>
          w.instanceId === p.key &&
          w.hardpointId === p.seat.id &&
          w.style === p.style,
      )
    )
      throw Error('Scorpion SCP-10M unmatched hardpoint ' + p.key);
  const stockIssues = createGalleryVerifier(
    body,
    table,
    level,
    hardware,
  ).checkLoadout(roster.loadout);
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

/**
 * The hull and PPC receiver are the SCP-1N's. Apply the same corrections:
 * move the right flank plane to the barrel's inboard edge and add the
 * receiver case as a damage cut. The rack leaves as a stock piece, so the
 * SCP-1N's roof carrier cut has no counterpart here.
 */
function receiverPlan(
  body: Surfaces,
  gun: IRemoval,
  geometry: IGalleryGeometry,
) {
  const { refined } = galleryCutPlan(body, geometry);
  const side = refined.find(
    (c) => c.section === S.RIGHT_TORSO && c.plane.normal[0] === 1,
  );
  if (
    gun.location !== L.RIGHT_TORSO ||
    !side ||
    refined.filter((c) => c.section === S.RIGHT_TORSO).length !== 1
  )
    throw Error('Scorpion SCP-10M unexpected right flank cut');
  const cockpit = refined.find((c) => c.section === S.HEAD);
  const adjusted = flankWallCut(side, cockpit, gun);
  if (!adjusted)
    throw Error('Scorpion SCP-10M receiver flank cut does not fit the hull');
  const cuts = refined.map((c) => (c === side ? adjusted : c));
  if (
    createSectionGeometryCheck(body)(adjusted).length ||
    !closedCascade(body, cuts, adjusted, geometry.configuration)
  )
    throw Error('Scorpion SCP-10M right flank cut leaves an open seam');
  const found = receiverCut(
    { surfaces: body, removals: [gun] },
    [adjusted],
    adjusted,
    adjusted,
  );
  if (!found) throw Error('Scorpion SCP-10M receiver case not isolated');
  return { cuts, mesh: found.mesh, receiver: found.cut };
}

/** Plan both levels together. The raised thighs need the same diagonal
 * planes on both meshes. */
export function scorpion10MCuts(
  studio: { body: Surfaces; gun: IRemoval },
  board: { body: Surfaces; gun: IRemoval },
  geometry: IGalleryGeometry,
): Record<MountLevel, readonly ISectionCut[]> {
  const high = receiverPlan(studio.body, studio.gun, geometry);
  const low = receiverPlan(board.body, board.gun, geometry);
  const thighs = pairedScorpionThighs(
    { surfaces: studio.body, mesh: high.mesh, cuts: high.cuts },
    { surfaces: board.body, mesh: low.mesh, cuts: low.cuts },
  );
  if (!thighs) throw Error('Scorpion SCP-10M thigh cuts not isolated');
  const finish = (
    plan: typeof high,
    scorpionThighs: ReadonlyMap<S, ISectionCut>,
  ) => [...applyScorpionThighs(plan.cuts, { scorpionThighs }), plan.receiver];
  return {
    studio: finish(high, thighs.studio),
    board: finish(low, thighs.board),
  };
}

export async function prepareScorpion10M(
  asset: IMiniatureAsset,
  stockId: string,
  directory = galleryDir,
): Promise<ICatapultCandidate> {
  const id = SCORPION_10M;
  if (
    stockId !== id ||
    asset.id !== id ||
    asset.designId !== id ||
    asset.board.sha256 !== reviewed.board ||
    asset.studio.sha256 !== reviewed.studio ||
    !isDeepStrictEqual(stockModel(id), asset)
  )
    throw Error('Scorpion print or stock identity mismatch ' + stockId);
  const recipe = readRecipes().find((r) => r.models.some((m) => m.id === id));
  const entry = recipe?.models.find((m) => m.id === id);
  if (!recipe || !entry) throw Error('Missing Scorpion source identity ' + id);
  inspectPrint(asset, entry, recipe.sourceId);
  const { waist, cockpit, rigid } = { ...recipe.treatment, ...entry.alignment };
  const configuration = C.QUAD;
  if (!rigid) throw Error('Scorpion SCP-10M print must be rigid');
  const geometry: IGalleryGeometry = {
    configuration,
    waist,
    cockpit,
    rigid: true,
    sections: physicalSectionsForBody(id, configuration),
  };
  const roster = await readGalleryRoster(stockId, configuration);
  const status = rosterStatus(roster, false);
  const weapons = status.weapons.filter((w) => !w.isRearMounted);
  const launcher = weapons.find(
    (w) => w.location === L.LEFT_TORSO && isLauncherStyle(w.style),
  );
  const ppc = weapons.find(
    (w) => w.location === L.RIGHT_TORSO && parseStyle(w.style).family === 'ppc',
  );
  if (
    status.issues ||
    status.weapons.length !== 2 ||
    !launcher?.instanceId ||
    !ppc?.instanceId
  )
    throw Error('Unexpected Scorpion SCP-10M stock roster');
  const keys = { rack: launcher.instanceId, ppc: ppc.instanceId };
  const styles = { rack: launcher.style, ppc: ppc.style };
  const read = (level: MountLevel) => readGalleryLevel(asset, level, directory);
  const studio = stripLevel(read(MountLevel.Studio), keys, styles);
  const board = stripLevel(read(MountLevel.Board), keys, styles, studio);
  const cuts = scorpion10MCuts(studio, board, geometry);
  const finish = (level: MountLevel, strip: IScorpionLevel) =>
    finishLevel(asset, level, geometry, roster, strip, cuts[level]);
  return {
    modelId: asset.id,
    stockId,
    approved: false as const,
    levels: {
      board: finish(MountLevel.Board, board),
      studio: finish(MountLevel.Studio, studio),
    },
  };
}
