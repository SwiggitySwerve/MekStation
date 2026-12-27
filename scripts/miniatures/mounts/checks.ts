/**
 * Independent checks for prepared mounts: proper surface contact with the
 * intended support, and the stock roster each approval adapts. A segment
 * through another triangle counts as contact. Bounding-box overlap alone
 * does not.
 */
import { Box3, Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMountTrial } from '@/components/gameplay/miniatureAssets/pack';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';
import type { IMechToken } from '@/types/gameplay';

import {
  depictedFittingsShown,
  mountSignature,
} from '@/components/gameplay/battleMiniatures/mountTrialRoster';
import { miniaturePose } from '@/components/gameplay/battleMiniatures/pose';
import {
  recordedFittings,
  recordedItems,
} from '@/components/gameplay/battleMiniatures/recordedFittings';
import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import { stockStateMounts } from '@/components/gameplay/miniatureWorkshop/loadout/stock/sourceCellMounts';
import { G } from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';
import {
  MechPosture,
  orient,
} from '@/components/gameplay/tabletop/mechMeshGround';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { isTagDesignatorWeapon } from '@/utils/gameplay/designatorMarkers';

import type { IPlacedSeat, IPreparedLevel } from './assemble';

import { rosterErrors, type IAssembly, type IMountRecipe } from './contract';
import { galleryModel, type ILoadedSource } from './source';

interface IItem {
  readonly pts: readonly [Vector3, Vector3, Vector3];
  readonly box: Box3;
}
interface INode {
  readonly box: Box3;
  readonly items?: IItem[];
  readonly l?: INode;
  readonly r?: INode;
}

interface IMeshLike {
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
}

/** Triangles in a leaf. */
const LEAF = 10;

/** All triangles of one tree: corners, and the ends of each box by axis. */
interface ITriangles {
  readonly corners: Float64Array;
  readonly lo: Float64Array;
  readonly hi: Float64Array;
}

/** A tree is split where a search first enters it. Two bodies seldom meet in
 * more than a few places, so most of a tree is never needed. */
class TreeNode implements INode {
  readonly box = new Box3();
  private leaf?: IItem[];
  private halves?: readonly [TreeNode, TreeNode];

  constructor(
    private readonly mesh: ITriangles,
    private readonly order: number[],
  ) {
    const { lo, hi } = mesh;
    const { min, max } = this.box;
    // Plain numbers: this runs for every triangle at every level entered.
    let x0 = min.x,
      y0 = min.y,
      z0 = min.z,
      x1 = max.x,
      y1 = max.y,
      z1 = max.z;
    for (const t of order) {
      const i = 3 * t;
      if (lo[i] < x0) x0 = lo[i];
      if (lo[i + 1] < y0) y0 = lo[i + 1];
      if (lo[i + 2] < z0) z0 = lo[i + 2];
      if (hi[i] > x1) x1 = hi[i];
      if (hi[i + 1] > y1) y1 = hi[i + 1];
      if (hi[i + 2] > z1) z1 = hi[i + 2];
    }
    min.set(x0, y0, z0);
    max.set(x1, y1, z1);
  }

  get items(): IItem[] | undefined {
    if (this.order.length > LEAF) return;
    const { corners, lo, hi } = this.mesh;
    const at = (data: Float64Array, i: number) =>
      new Vector3(data[i], data[i + 1], data[i + 2]);
    return (this.leaf ??= this.order.map((t) => ({
      pts: [at(corners, 9 * t), at(corners, 9 * t + 3), at(corners, 9 * t + 6)],
      box: new Box3(at(lo, 3 * t), at(hi, 3 * t)),
    })));
  }

  get l(): TreeNode | undefined {
    return this.split()?.[0];
  }

  get r(): TreeNode | undefined {
    return this.split()?.[1];
  }

  private split() {
    const { mesh, order } = this;
    if (order.length <= LEAF) return;
    if (this.halves) return this.halves;
    const d = this.box.getSize(new Vector3());
    const axis = d.x >= d.y && d.x >= d.z ? 0 : d.y >= d.z ? 1 : 2;
    const { lo, hi } = mesh;
    const sorted = [...order].sort(
      (a, b) =>
        lo[3 * a + axis] +
        hi[3 * a + axis] -
        lo[3 * b + axis] -
        hi[3 * b + axis],
    );
    const half = sorted.length >> 1;
    return (this.halves = [
      new TreeNode(mesh, sorted.slice(0, half)),
      new TreeNode(mesh, sorted.slice(half)),
    ]);
  }
}

export function meshTree(mesh: readonly IMeshLike[]): INode {
  const { min, max } = Math;
  const count = mesh.reduce((n, m) => n + Math.ceil(m.indices.length / 3), 0);
  const corners = new Float64Array(9 * count),
    lo = new Float64Array(3 * count),
    hi = new Float64Array(3 * count);
  let at = 0,
    t = 0;
  for (const { positions, indices } of mesh)
    for (let k = 0; k < indices.length; k += 3, t += 3, at += 9) {
      const a = 3 * indices[k],
        b = 3 * indices[k + 1],
        c = 3 * indices[k + 2];
      for (let d = 0; d < 3; d++) {
        const x = (corners[at + d] = positions[a + d]),
          y = (corners[at + 3 + d] = positions[b + d]),
          z = (corners[at + 6 + d] = positions[c + d]);
        lo[t + d] = min(x, y, z);
        hi[t + d] = max(x, y, z);
      }
    }
  return new TreeNode(
    { corners, lo, hi },
    Array.from({ length: count }, (_, i) => i),
  );
}

/** How far a ray travels to the first surface of a tree, or Infinity. */
export function firstHit(node: INode, ray: Ray, hit = new Vector3()): number {
  if (!ray.intersectsBox(node.box)) return Infinity;
  if (node.items)
    return node.items.reduce(
      (near, { pts }) =>
        ray.intersectTriangle(...pts, false, hit)
          ? Math.min(near, hit.distanceTo(ray.origin))
          : near,
      Infinity,
    );
  return Math.min(firstHit(node.l!, ray, hit), firstHit(node.r!, ray, hit));
}

const ray = new Ray(),
  hit = new Vector3();
type Visitor = (point: Vector3) => boolean;

function pierces(abc: IItem['pts'], other: IItem['pts'], visit: Visitor) {
  for (let i = 0; i < 3; i++) {
    ray.origin.copy(abc[i]);
    ray.direction.subVectors(abc[(i + 1) % 3], abc[i]);
    const length = ray.direction.lengthSq();
    if (length < 1e-18) continue;
    if (
      ray.intersectTriangle(other[0], other[1], other[2], false, hit) &&
      hit.distanceToSquared(ray.origin) <= length + 1e-12 &&
      visit(hit)
    )
      return true;
  }
  return false;
}

/** A true return from the visitor ends the search at the current hit. */
function visitContacts(a: INode, b: INode, visit: Visitor): boolean {
  if (!a.box.intersectsBox(b.box)) return false;
  if (!a.items)
    return visitContacts(a.l!, b, visit) || visitContacts(a.r!, b, visit);
  if (!b.items)
    return visitContacts(a, b.l!, visit) || visitContacts(a, b.r!, visit);
  for (const x of a.items)
    for (const y of b.items)
      if (
        x.box.intersectsBox(y.box) &&
        (pierces(x.pts, y.pts, visit) || pierces(y.pts, x.pts, visit))
      )
        return true;
  return false;
}

const firstContact = () => true;

export function crosses(a: INode, b: INode): boolean {
  return visitContacts(a, b, firstContact);
}

/** All edge hits in both directions. Adjacent triangles can share a hit.
 */
export function contactPoints(a: INode, b: INode): Vector3[] {
  const points: Vector3[] = [];
  visitContacts(a, b, (point) => {
    points.push(point.clone());
    return false;
  });
  return points;
}

/** A per-prepared-level cache, so each tree is built once per level. */
export function cached<P extends object, K, T>(
  store: WeakMap<P, Map<K, T>>,
  prepared: P,
  key: K,
  make: () => T,
): T {
  let map = store.get(prepared);
  if (!map) store.set(prepared, (map = new Map()));
  if (!map.has(key)) map.set(key, make());
  return map.get(key)!;
}

const groupTrees = new WeakMap<IPreparedLevel, Map<MechPartGroup, INode>>();
const supportTrees = new WeakMap<IPreparedLevel, Map<number, INode>>();
type SweepBody = Pick<IPreparedLevel, 'base'>;
interface ISweepPlacement {
  readonly seat: Pick<IPlacedSeat['seat'], 'id' | 'parent'>;
  readonly mesh: IPlacedSeat['mesh'];
}
const turnedTrees = new WeakMap<SweepBody, Map<number, INode>>();

/** The simplified body surfaces of one pose group. */
const groupTree = (prepared: IPreparedLevel, group: MechPartGroup) =>
  cached(groupTrees, prepared, group, () =>
    meshTree(prepared.base.filter((t) => t.group === group)),
  );

/** The support shell of the print, mapped to body units: three corners to a
 * triangle. */
export function supportTriangles(
  prepared: IPreparedLevel,
  source: ILoadedSource,
  shell: number,
): Float64Array {
  const { triangles } = source.shells[shell];
  const out = new Float64Array(triangles.length * 9);
  let k = 0;
  for (const t of triangles)
    for (let c = 0; c < 3; c++) {
      const i = 3 * source.indices[t * 3 + c];
      const p = source.positions;
      out.set(prepared.toBody([p[i], p[i + 1], p[i + 2]]), k);
      k += 3;
    }
  return out;
}

/** Does the placed seat touch its intended source support shell and the
 * simplified body of the pose group it moves with (its `parent`)? Both
 * must be true for an accepted fit. Contact with the other group does not
 * count: that group moves against the seat. */
export function measureContact(
  prepared: IPreparedLevel,
  source: ILoadedSource,
  placed: IPlacedSeat,
): { raw: boolean; prepared: boolean } {
  const key = placed.seat.support;
  const support = cached(supportTrees, prepared, key, () => {
    const list = supportTriangles(prepared, source, key);
    return meshTree([
      {
        positions: list,
        indices: Uint32Array.from({ length: list.length / 3 }, (_, j) => j),
      },
    ]);
  });
  const mesh = meshTree(placed.mesh as readonly IMiniatureSurface[]);
  return {
    raw: crosses(mesh, support),
    prepared: crosses(mesh, groupTree(prepared, placed.seat.parent)),
  };
}

/** Every torso twist the battle pose code draws, in 60° steps: each body
 * facing against each secondary facing, standing. The set is closed under
 * negation, so the sense in which `turned` rotates cannot matter. */
export const TWIST_STEPS: readonly number[] = [
  ...new Set(
    [0, 1, 2, 3, 4, 5].flatMap((facing) =>
      [0, 1, 2, 3, 4, 5].map(
        (secondaryFacing) =>
          miniaturePose(
            { facing, secondaryFacing } as unknown as IMechToken,
            MechPosture.Standing,
          ).twistSteps,
      ),
    ),
  ),
];

/** Turn meshes about the vertical through the bearing, with the game's
 * own yaw. Prepared bodies put the twist axis at the origin. */
function turned(mesh: readonly IMeshLike[], twistSteps: number): IMeshLike[] {
  const tilt = { yaw: twistSteps * 60 } as Parameters<typeof orient>[1];
  return mesh.map(({ positions, indices }) => {
    const v = new Float64Array(positions.length);
    for (let i = 0; i < v.length; i += 3)
      v.set(
        orient([positions[i], positions[i + 1], positions[i + 2]], tilt),
        i,
      );
    return { positions: v, indices };
  });
}

export interface ISweptSeat {
  readonly seat: string;
  readonly twistSteps: number;
}

/** Leg seats the turning upper body meets: for every twist step, each
 * placed seat whose parent is the lower group is tested against the upper
 * body and every placed upper seat, both turned by that step. Touching
 * counts, at rest included: what touches a moving part tears or passes
 * through it once the torso turns. Upper seats move with the torso and are
 * not swept here. */
export function sweptSeats(
  prepared: SweepBody,
  placed: readonly ISweepPlacement[],
): ISweptSeat[] {
  const legs = placed
    .filter((p) => p.seat.parent === G.Lower)
    .map((p) => ({ seat: p.seat.id, tree: meshTree(p.mesh) }));
  if (!legs.length) return [];
  const hardware = placed
    .filter((p) => p.seat.parent === G.Upper)
    .flatMap((p) => p.mesh);
  const upper = prepared.base.filter((t) => t.group === G.Upper);
  const swept: ISweptSeat[] = [];
  for (const twistSteps of TWIST_STEPS) {
    const body = cached(turnedTrees, prepared, twistSteps, () =>
      meshTree(turned(upper, twistSteps)),
    );
    const parts = hardware.length
      ? meshTree(turned(hardware, twistSteps))
      : undefined;
    for (const leg of legs)
      if (crosses(leg.tree, body) || (parts && crosses(leg.tree, parts)))
        swept.push({ seat: leg.seat, twistSteps });
  }
  return swept;
}

const STOCK = { family: 'battlemechs' as const, strict: true };

let equipment: Promise<void> | undefined;
/** The unit loader maps equipment only after the official catalog loads,
 * as `UnitLoaderService.loadCanonicalUnit` requires. */
function equipmentReady(): Promise<void> {
  return (equipment ??= (async () => {
    const registry = getEquipmentRegistry();
    if ((await registry.initialize()) !== 'ready')
      throw Error('Equipment catalog unavailable: ' + registry.getError());
    await getEquipmentLookupService().initialize();
  })());
}

/** The design's stock mounts, exactly as the game's `loadStockMounts` builds
 * them: the validated canonical record, the unit loader's state and the
 * `stockStateMounts` owner. Only the record read is local instead of fetched. */
export async function stockMounts(
  stockId: string,
): Promise<readonly IMiniatureMount[]> {
  const unit = getNodeCanonicalUnitService().getByIdSync(stockId, STOCK);
  if (!unit || unit.id !== stockId)
    throw Error('No stock record for ' + stockId);
  const loaded = await loadUnitDefinition(
    { read: async () => unit },
    { source: 'canonical', id: stockId },
  );
  if (!loaded.success) throw Error(loaded.error);
  await equipmentReady();
  const state = unitLoaderService.mapToUnitState(
    loaded.definition as IRawSerializedUnit,
    true,
    loaded.definition.sourceDefinition ?? loaded.reference,
  );
  return stockStateMounts(state);
}

export interface IStockRoster {
  readonly weapons: readonly {
    readonly id: string;
    readonly name: string;
    readonly location: string;
  }[];
  /** `mountSignature` of the rows, facing from the design's stock record. */
  readonly rosterHash: string;
  /** What a viewer shown every row would receive as fittings. */
  readonly fittings: ReturnType<typeof recordedFittings>;
}

/** The adapted stock weapons, as the battle loader discloses them, signed
 * as the battle gate signs them. A roster whose facing the stock record
 * cannot resolve has no signature, so no mount can be built for it. */
export async function stockRoster(
  stockId: string,
  tonnage: number,
): Promise<IStockRoster> {
  const unit = getNodeCanonicalUnitService().getByIdSync(stockId, STOCK);
  if (!unit || unit.id !== stockId || unit.tonnage !== tonnage)
    throw Error('Missing or different stock design ' + stockId);
  const adapted = adaptUnitFromData(unit, STOCK);
  const { weapons } = adapted;
  if (!weapons.length) throw Error('Missing trial weapons ' + stockId);
  const mounts = await stockMounts(stockId);
  const rosterHash = mountSignature(weapons, mounts, stockId);
  if (!rosterHash) {
    const rows = weapons
      .filter((w) => !mountSignature([w], mounts, stockId))
      .map((w) => w.id + '@' + w.location);
    throw Error(
      'No roster signature for ' +
        stockId +
        ': ' +
        (rows.length
          ? 'unresolved facing or identity in ' + rows.join(', ')
          : 'duplicate weapon row ids'),
    );
  }
  return {
    // A TAG or C3 master is a fitting on the figure, not a gun to account for.
    weapons: weapons
      .filter((w) => !isTagDesignatorWeapon(w))
      .map((w) => ({
        id: w.id,
        name: w.name,
        location: String(w.location),
      })),
    rosterHash,
    fittings: recordedFittings(adapted.criticalSlotManifest, weapons),
  };
}

/** The prepared body must name the gallery print it was measured on. */
export function sourceErrors(recipe: IMountRecipe): string[] {
  const { body } = recipe;
  const {
    model,
    tonnage,
    treatment,
    recipe: row,
  } = galleryModel(body.source.modelId);
  const errors: string[] = [];
  if (model.sha256 !== body.source.sha256)
    errors.push(body.id + ': changed source hash');
  if (tonnage !== body.tonnage)
    errors.push(body.id + ': gallery tonnage differs');
  if (row.referenceId !== body.referenceId)
    errors.push(body.id + ': gallery body differs');
  if (treatment.forward !== body.source.forward)
    errors.push(body.id + ': source forward axis differs');
  return errors;
}

/** Every item an assembly depicts must pass the battle gate's own test
 * against the fittings a viewer shown the whole stock roster receives. */
export function depictedErrors(
  assembly: {
    readonly id: string;
    readonly stockId: string;
    readonly depicted?: IMountTrial['depicted'];
  },
  roster: IStockRoster,
): string[] {
  const { depicted, stockId } = assembly;
  if (!depicted) return [];
  const where = 'Assembly ' + assembly.id + ': ';
  if (!roster.fittings)
    return [
      where +
        'depicts fittings, but ' +
        stockId +
        ' records none the game can bind',
    ];
  const recorded = recordedItems(roster.fittings)
    .items.map((i) => i.name + ' at ' + i.location)
    .join(', ');
  const errors = depicted
    .filter((item) => !depictedFittingsShown([item], roster.fittings))
    .map(
      (item) =>
        where +
        'depicted ' +
        item.name +
        ' at ' +
        item.location +
        ' is not among ' +
        stockId +
        "'s recorded fittings (" +
        (recorded || 'none') +
        ')',
    );
  if (!errors.length && !depictedFittingsShown(depicted, roster.fittings))
    errors.push(
      where +
        'depicts more items than ' +
        stockId +
        ' records (' +
        recorded +
        ')',
    );
  return errors;
}

/** Stock and gallery checks for one assembly. An approved assembly must
 * also match its pinned roster signature. */
export function stockErrors(
  recipe: IMountRecipe,
  assembly: IAssembly,
  roster: IStockRoster,
): string[] {
  const errors = [
    ...rosterErrors(recipe, assembly, roster.weapons),
    ...depictedErrors(assembly, roster),
  ];
  const { body } = recipe;
  const base = modelBody(assembly.stockId, body.tonnage, body.referenceId);
  if (!base?.models.some((m) => m.id === body.source.modelId))
    errors.push(
      'Assembly ' +
        assembly.id +
        ': ' +
        assembly.stockId +
        ' does not use body ' +
        body.id,
    );
  const approval = recipe.approvals.find((a) => a.assembly === assembly.id);
  if (approval && approval.rosterHash !== roster.rosterHash)
    errors.push(
      'Approval ' +
        approval.label +
        ': weapon roster changed since review (now ' +
        roster.rosterHash +
        ')',
    );
  return errors;
}
