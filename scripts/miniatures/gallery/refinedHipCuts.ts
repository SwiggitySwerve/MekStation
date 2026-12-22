/**
 * Retain the pelvic bridge on the reviewed biped prints. A fused thigh
 * needs a closed section below the bridge. Separate braces travel with
 * the leg they touch, even if their centers are above its original cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { legContacts, nestedLeg, selectLegShells } from './cutsLegSeams';
import { selectedShells } from './cutsShell';
import { stripMesh, type IStripMesh } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type LegCut = ISectionCut & {
  readonly bounds: NonNullable<ISectionCut['bounds']>;
};

function downward(c: ISectionCut): c is LegCut {
  const [x, y, z] = c.plane.normal;
  return (
    c.group === G.Lower &&
    !!c.bounds &&
    x === 0 &&
    y === 0 &&
    z === -1 &&
    (c.mode === Mode.REMOVE_SHELLS || !!c.clipBounds)
  );
}

// The wall between the legs can pass through the middle of a hanging
// plate. Clear every vertex of every face that crosses that wall.
function bridgeFloor({ indices, positions: p }: IStripMesh, wall: number) {
  let floor = Infinity;
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i],
      b = 3 * indices[i + 1],
      c = 3 * indices[i + 2];
    if (
      Math.min(p[a], p[b], p[c]) <= wall &&
      Math.max(p[a], p[b], p[c]) >= wall
    )
      floor = Math.min(floor, p[a + 2], p[b + 2], p[c + 2]);
  }
  return floor;
}

function includeBrackets(
  body: Body,
  mesh: IStripMesh,
  thigh: LegCut,
  floor: number,
) {
  const own = selectedShells(body, mesh, thigh);
  const { touches } = legContacts(mesh);
  const brackets = mesh.shells.filter(
    (s) =>
      !own.includes(s) &&
      s.lo[2] < floor &&
      s.hi[2] > floor &&
      s.lo[0] >= thigh.bounds.lo[0] &&
      s.hi[0] <= thigh.bounds.hi[0] &&
      own.some((t) => touches(s, t)),
  );
  if (!brackets.length) return thigh;
  // Search the lower half of the hip joint. The exact selection check
  // rejects a wider cut if it would consume even one unconnected detail.
  return selectLegShells(
    body,
    mesh,
    thigh,
    [...own, ...brackets],
    thigh.bounds,
    (floor + thigh.bounds.hi[2]) / 2,
    createSectionGeometryCheck(body),
  );
}

function belowBridge(body: Body, thigh: LegCut, floor: number, knee: number) {
  if (thigh.plane.point[2] < floor) return thigh;
  const check = createSectionGeometryCheck(body);
  // Leave a little clearance to the plate. Retry within the top eighth
  // of the remaining thigh if an artist seam crosses the first slice.
  for (const fraction of [1 / 32, 1 / 16, 1 / 8]) {
    const z = floor - (floor - knee) * fraction;
    const cut: ISectionCut = {
      ...thigh,
      mode: Mode.CLIP_AND_CAP,
      clipBounds: true,
      plane: { point: [0, 0, z], normal: thigh.plane.normal },
    };
    if (!check(cut).length) return cut;
  }
}

export function refinedHipCuts(
  modelId: string,
  surfaces: Body,
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  const separate = modelId === 'orion-on1-k';
  if (!separate && modelId !== 'atlas-r3' && modelId !== 'victor-vtr-9d')
    return cuts;
  const lower = groupBounds(surfaces, G.Lower);
  if (!lower.has) return cuts;
  const legs = [];
  for (const { thigh, shin, foot } of legChainsForConfiguration(C.BIPED)) {
    const chain = cuts.filter(
      (c) => c.section === thigh || c.section === shin || c.section === foot,
    );
    if (!chain.every(downward)) return cuts;
    // A transferred outer rim can have an additional compact selector.
    // Only the full lane from the sole to the waist owns the thigh.
    const roots = chain.filter(
      (c) =>
        c.section === thigh &&
        c.bounds.lo[2] === lower.lo[2] &&
        c.bounds.hi[2] === lower.hi[2],
    );
    const shins = chain.filter((c) => c.section === shin),
      feet = chain.filter((c) => c.section === foot);
    if (roots.length !== 1 || shins.length !== 1 || feet.length !== 1)
      return cuts;
    const [root] = roots;
    const knee = shins[0].plane.point[2];
    if (
      feet[0].plane.point[2] >= knee ||
      knee >= root.plane.point[2] ||
      (separate && chain.some((c) => c.mode !== Mode.REMOVE_SHELLS))
    )
      return cuts;
    legs.push({ root, knee, below: [shins[0], feet[0]] });
  }
  const wall = legs[0].root.bounds.hi[0];
  if (wall !== legs[1].root.bounds.lo[0]) return cuts;
  const mesh = stripMesh(surfaces, G.Lower);
  const floor = bridgeFloor(mesh, wall);
  const knee = Math.max(...legs.map((l) => l.knee));
  if (floor <= knee || floor >= lower.hi[2]) return cuts;
  const fused = mesh.shells.some(
    (s) => s.lo[0] < wall && s.hi[0] > wall && s.lo[2] === lower.lo[2],
  );
  if (fused !== (modelId === 'atlas-r3')) return cuts;
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const { root, below } of legs) {
    const cut = separate
      ? includeBrackets(surfaces, mesh, root, floor)
      : belowBridge(surfaces, root, floor, knee);
    if (!cut) return cuts;
    if (cut === root) continue;
    if (!nestedLeg(surfaces, cut, below)) return cuts;
    changes.set(root, cut);
  }
  return changes.size ? cuts.map((c) => changes.get(c) ?? c) : cuts;
}
