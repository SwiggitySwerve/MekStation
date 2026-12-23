/**
 * The MTS-L's serrated blade is cast into its vented wrist. Split only
 * the blade and collar. The shared SA-MN already has that wrist beneath
 * its right claw, with a round end face and its own forearm cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Triangle, Vector3 } from 'three';

import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  frameErrors,
  moduleToParent,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { recoveredMountInstanceId } from '@/services/units/unitLoaderService/mountInstanceId';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldTool } from './heldTool';
import type { GalleryTable } from './refine';
import type { IGalleryRoster } from './rosters';
import type { IGalleryPrint } from './selection';

import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import { trimProtrusion } from '../mounts/trim';
import { isTrimError, TrimMode } from '../mounts/trimTypes';
import { barrelFaces, section } from './barrelAxis';
import { clawWrists } from './clawArms';
import { fittingGate, type IFittingGate } from './fittingIssues';
import { heldAssembly } from './heldAssembly';
import { galleryDir, readGalleryLevel } from './inputs';
import { distinctSurfaceHashes } from './stockHash';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import {
  shellTree,
  shellWitness,
  span,
  witnessedShell,
} from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs, pairedGrip } from './toolGrip';
import { createGalleryVerifier } from './verify';

const carrierId = 'mantis-sa-mn',
  donorId = 'mantis-mts-l';
const owner = S.RIGHT_FOREARM;
type Mesh = IHeldTool['body'];
interface ICarrier {
  readonly table: GalleryTable;
  readonly surfaceHash: string;
}

export function canFitMantisLance(
  body: Pick<IMiniatureBody, 'referenceId'>,
  stockId?: string,
): boolean {
  return (
    body.referenceId === carrierId &&
    (stockId === undefined || stockId === donorId)
  );
}

function match(body: IMiniatureBody, asset: IMiniatureAsset, stockId: string) {
  if (!canFitMantisLance(body, stockId) || asset.id !== carrierId) return;
  function exact(id: string) {
    const models = body.models.filter((m) => m.id === id || m.designId === id);
    const [m] = models;
    if (
      body.variantIds.includes(id) &&
      models.length === 1 &&
      m.id === id &&
      m.designId === id &&
      m.source === carrierId
    )
      return m;
  }
  const donor = exact(donorId);
  if (
    !donor ||
    !isDeepStrictEqual(exact(carrierId), asset) ||
    donor.sourceHash === asset.sourceHash
  )
    return;
  const unit = checkedGalleryUnit(donorId, C.BIPED);
  const cells = unit.criticalSlots as IRawSerializedUnit['criticalSlots'];
  const slots = cells?.RIGHT_ARM?.flatMap((name, i) =>
    name === 'IS Lance' ? [i] : [],
  );
  if (slots?.length !== 2 || !cells?.RIGHT_ARM?.includes('Lower Arm Actuator'))
    return;
  const instanceId = recoveredMountInstanceId('lance', [
    { location: L.RIGHT_ARM, slots },
  ]);
  return { donor, instanceId, slots };
}
type Match = NonNullable<ReturnType<typeof match>>;

const x = new Vector3(1, 0, 0),
  y = new Vector3(0, 1, 0),
  z = new Vector3(0, 0, 1);
function frame(center: Vector3, normal: Vector3): IFrame {
  return {
    origin: center.toArray(),
    forward: normal.toArray(),
    // Write +X cross normal with a positive zero for exact JSON replay.
    up: new Vector3(0, -normal.z, normal.y).normalize().toArray(),
    scale: 1,
  };
}

/** The two simplifications have different open seam bands. Use a closed
 * cross section through the collar after the last vent and before the
 * first tooth. The sleeve axis comes from two sections behind the cut. */
function splitBlade(raw: Mesh, level: MountLevel) {
  const mesh = stripMesh(raw, G.Upper);
  const { height, floor } = galleryBounds(raw);
  const blades = mesh.shells.filter(
    (s) =>
      s.lo[0] > 0 && s.lo[2] > floor + height / 2 && span(s, 1) > height / 2,
  );
  if (blades.length !== 1) return;
  const [blade] = blades;
  const links = new ShellContacts(mesh).neighbors(blade.id);
  if (links.length !== 1 || mesh.shells[links[0]].lo[0] <= 0) return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: blade.id }, 1);
  const sample = (f: number) => {
    const at = blade.lo[1] + span(blade, 1) * f;
    const ring = section(faces, y, at, x, z);
    return ring && new Vector3(ring.x, at, ring.z);
  };
  const back = sample(0.265),
    front = sample(0.306),
    cut = sample(level === MountLevel.Studio ? 0.34 : 0.37);
  if (!back || !front || !cut) return;
  const normal = front.sub(back).normalize();
  if (normal.y < 0.98) return;
  const plane = { normal: normal.toArray(), point: cut.toArray() };
  try {
    const trim = trimProtrusion(mesh, {
      mode: TrimMode.Split,
      shell: blade.id,
      box: blade,
      plane,
    });
    const [cap] = trim.caps;
    if (
      trim.pieces.length !== 1 ||
      trim.caps.length !== 1 ||
      cap.loops !== 1 ||
      Math.min(...cap.size) < 0.94 * Math.max(...cap.size) ||
      !trim.removed.length
    )
      return;
    const piece = StripEdits.splitPiece(mesh, raw, trim);
    if (!piece || stripMesh(piece, G.Upper).shells.length !== 1) return;
    return {
      piece,
      plane,
      shell: blade.id,
      cap,
      sourceGrip: frame(new Vector3(...cap.centre), normal),
    };
  } catch (error) {
    if (!isTrimError(error)) throw error;
    return;
  }
}

/** A claw branches into three fingers after its stalk. Register the
 * blade on the area-weighted planar end of that same right stalk. */
function wristEnd(mesh: IStripMesh) {
  const right = clawWrists(mesh).filter(([w]) => w.lo[0] > 0);
  if (right.length !== 1) return;
  const [[wrist]] = right;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: wrist.id }, 1)
    .map((points) => {
      const t = new Triangle(...points);
      return {
        normal: t.getNormal(new Vector3()),
        center: t.getMidpoint(new Vector3()),
        area: t.getArea(),
      };
    })
    .filter(
      (t) =>
        t.normal.z < -0.78 && t.center.z < wrist.lo[2] + 0.16 * span(wrist, 2),
    )
    .sort((a, b) => b.area - a.area);
  const [base] = faces;
  if (!base) return;
  let area = 0;
  const center = new Vector3(),
    normal = new Vector3();
  for (const t of faces) {
    if (
      t.normal.dot(base.normal) < 0.9999 ||
      Math.abs(t.center.clone().sub(base.center).dot(base.normal)) > 0.001
    )
      continue;
    center.addScaledVector(t.center, t.area);
    normal.addScaledVector(t.normal, t.area);
    area += t.area;
  }
  if (!(area > 0)) return;
  return {
    wrist: shellWitness(wrist),
    area,
    center: center.divideScalar(area),
    normal: normal.normalize(),
  };
}

function recover(
  pair: Match,
  original: Mesh,
  level: MountLevel,
  directory: string,
) {
  const { donor, instanceId } = pair;
  const blade = splitBlade(readGalleryLevel(donor, level, directory), level);
  const mesh = stripMesh(original, G.Upper),
    end = wristEnd(mesh);
  if (
    !blade ||
    !end ||
    end.area >= blade.cap.area ||
    end.area < blade.cap.area / 2
  )
    return;
  // Recess the collar by five percent of its diameter into the end face.
  const { wrist, center, normal } = end;
  const grip = frame(
    center.addScaledVector(normal, -Math.min(...blade.cap.size) / 20),
    normal,
  );
  const sourceToFit = moduleToParent(grip, blade.sourceGrip);
  if (frameErrors(sourceToFit).length || sourceToFit.scale !== 1) return;
  const tool = transformByFrame(blade.piece, sourceToFit);
  const support = witnessedShell(mesh, wrist);
  if (!support) return;
  const contacts = contactPoints(
    meshTree(tool),
    shellTree(mesh, support.id),
  ).length;
  if (contacts < 3 || !clearsLegs(original, tool)) return;
  const gap = continuousToolClearance(original, tool);
  if (!(gap > 0) || !Number.isFinite(gap)) return;
  const source = {
    instanceId,
    owner,
    inputHash: donor[level].sha256,
    sourceHash: donor.sourceHash,
    wrist,
    grip,
    sourceToFit,
    sourceGrip: blade.sourceGrip,
    shell: blade.shell,
    plane: blade.plane,
    contacts,
    triangles: tool.reduce((n, s) => n + s.indices.length / 3, 0),
    bladeHash: surfaceDigest(blade.piece),
    fittedHash: surfaceDigest(tool),
  };
  return { source, tool, gap };
}

function fitLevel(
  pair: Match,
  print: IGalleryPrint,
  level: MountLevel,
  bare: Mesh,
  carrier: ICarrier,
  roster: IGalleryRoster,
  directory: string,
  tonnage: number,
  gate: IFittingGate,
) {
  const { asset } = print;
  const { table, surfaceHash: carrierHash } = carrier;
  const native = print[level];
  if (
    native.heldTool?.equipmentId !== 'claw' ||
    native.secondTool?.owner !== owner ||
    native.secondTool.equipmentId !== 'claw' ||
    native.observedTool ||
    table.chassisId !== carrierId ||
    table.sections.includes(S.RIGHT_HAND) ||
    surfaceDigest(bare) !== carrierHash
  )
    return;
  const fit = recover(pair, native.original, level, directory);
  if (!fit) return;
  const { source, tool, gap } = fit;
  const mesh = stripMesh(bare, G.Upper),
    wrist = witnessedShell(mesh, source.wrist);
  const tree = meshTree(tool);
  if (
    !wrist ||
    !mesh.shells.every(
      (s) => crosses(tree, shellTree(mesh, s.id)) === (s === wrist),
    )
  )
    return;
  const held: IHeldTool = {
    modelId: asset.id,
    level,
    instanceId: source.instanceId,
    owner,
    location: L.RIGHT_ARM,
    equipmentId: 'lance',
    tool,
    body: bare,
    grip: source.grip,
    shell: source.shell,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
  };
  const assembly = heldAssembly(held, table, bare);
  const verifier = createGalleryVerifier(
    bare,
    table,
    level,
    tonnage,
    undefined,
    assembly,
  );
  if (
    assembly.continuousGap !== gap ||
    !gate.allows(level, verifier.checkLoadout(roster.loadout), [
      source.instanceId,
    ])
  )
    return;
  const off = assembleCustomMount({
    assetId: asset.id,
    bodySurfaces: bare,
    table,
    level,
    loadout: roster.loadout,
    tonnage,
  }).surfaces;
  const proof = {
    source,
    carrierHash,
    emptyHash: surfaceDigest(off),
    stockHash: surfaceDigest(assembly.attach(off)),
    lostWith: assembly.lostWith,
    continuousGap: gap,
  };
  return { proof, held };
}

type Proof = NonNullable<ReturnType<typeof fitLevel>>['proof'];
interface IMantisLance {
  readonly donorId: string;
  readonly studio: Proof;
  readonly board: Proof;
}

export function fitMantisLance(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: IGalleryPrint['stock'][number],
  levels: Readonly<Record<MountLevel, ICarrier>>,
  high: Mesh,
  low: Mesh,
  directory: string,
  gate = fittingGate(),
):
  | { readonly roster: IGalleryRoster; readonly proof: IMantisLance }
  | undefined {
  const pair = match(body, print.asset, item.id);
  if (
    !pair ||
    print.geometry.rigid ||
    print.geometry.configuration !== C.BIPED ||
    item.status.issues !== 1
  )
    return;
  const { roster } = item;
  const arm = roster.loadout.filter(
    (m) =>
      m.location === L.RIGHT_ARM ||
      m.location === L.LEFT_ARM ||
      m.equipmentId === 'lance',
  );
  const [m] = arm;
  if (
    arm.length !== 1 ||
    m.equipmentId !== 'lance' ||
    m.instanceId !== pair.instanceId ||
    m.location !== L.RIGHT_ARM ||
    m.isRearMounted !== false ||
    m.spreadSlots ||
    m.splitSlots ||
    !isDeepStrictEqual(m.slots, pair.slots) ||
    roster.heldTool ||
    roster.secondTool ||
    roster.unresolved.length ||
    !isDeepStrictEqual(roster.warnings, ['missing-style:' + pair.instanceId])
  )
    return;
  const studio = fitLevel(
    pair,
    print,
    MountLevel.Studio,
    high,
    levels.studio,
    roster,
    directory,
    body.tonnage,
    gate,
  );
  const board =
    studio &&
    fitLevel(
      pair,
      print,
      MountLevel.Board,
      low,
      levels.board,
      roster,
      directory,
      body.tonnage,
      gate,
    );
  if (
    !studio ||
    !board ||
    !pairedGrip(studio.held, board.held, galleryBounds(high).height)
  )
    return;
  return {
    roster: { ...roster, heldTool: pair.instanceId, warnings: [] },
    proof: { donorId, studio: studio.proof, board: board.proof },
  };
}

/** Rebuild the blade and the contact from the labelled GLBs. The worker
 * queue also replays the final stripped carrier and both loadout hashes. */
export function verifiedMantisLance(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  carrier: ICarrier,
  level: MountLevel,
  stockId: string,
  instance: string,
  lance: IMantisLance,
): boolean {
  const pair = match(body, asset, stockId),
    p = lance?.[level];
  if (
    !pair ||
    !p?.source ||
    lance.donorId !== donorId ||
    instance !== pair.instanceId ||
    p.carrierHash !== carrier.surfaceHash ||
    p.source.inputHash !== pair.donor[level].sha256 ||
    p.source.sourceHash !== pair.donor.sourceHash ||
    p.source.owner !== owner ||
    p.source.instanceId !== instance ||
    !carrier.table.sections.includes(owner) ||
    carrier.table.sections.includes(S.RIGHT_HAND) ||
    !(p.continuousGap > 0)
  )
    return false;
  const hashes = [p.carrierHash, p.emptyHash, p.stockHash];
  if (!distinctSurfaceHashes(hashes)) return false;
  const parents = [
    ...new Set(carrier.table.sectionCuts?.map((c) => c.section)),
  ].filter((s) =>
    sectionSubtree(s, carrier.table.configuration).includes(owner),
  );
  if (
    ![owner, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO].every((s) =>
      parents.includes(s),
    ) ||
    !isDeepStrictEqual(p.lostWith, parents)
  )
    return false;
  const actual = recover(
    pair,
    readGalleryLevel(asset, level, galleryDir),
    level,
    galleryDir,
  );
  return (
    !!actual &&
    actual.gap === p.continuousGap &&
    isDeepStrictEqual(actual.source, p.source)
  );
}
