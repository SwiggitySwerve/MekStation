/**
 * Some prints end in articulated claws instead of hands. Keep their
 * fingers intact and put custom guns on the armor above the elbow.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  HardpointFacing,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { fitBlankShoulders } from './blankShoulders';
import type { IHeldTool } from './heldTool';
import type { fitShoulderBrackets } from './shoulderBrackets';

import { crosses, meshTree } from '../mounts/checks';
import { selectsExactly } from './cutsShell';
import { forwardShellCut } from './repairReachingHand';
import { seatScene, type ISeatScene } from './seatProjection';
import { makeSeat, patches } from './seats';
import { frontFace } from './stripCandidates';
import { fingersAtPalm } from './stripClaw';
import { stripMesh, type IStripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Input = Omit<Parameters<typeof fitShoulderBrackets>[0], 'seats'>;
type Shell = IStripMesh['shells'][number];

/** Select the entire arm laterally, including any fingers that reach
 * inward across the shoulder. Distal joints use the forward plane. */
export function armShellCut(
  section: S,
  parts: readonly Shell[],
  side?: -1 | 1,
): ISectionCut {
  const cut = forwardShellCut(section, parts);
  if (!side) return cut;
  const inner = side < 0 ? cut.bounds!.hi[0] : cut.bounds!.lo[0];
  return { ...cut, plane: { point: [inner, 0, 0], normal: [side, 0, 0] } };
}

const sides = [
  [
    -1,
    L.LEFT_ARM,
    L.LEFT_TORSO,
    S.LEFT_UPPER_ARM,
    S.LEFT_FOREARM,
    S.LEFT_TORSO,
  ],
  [
    1,
    L.RIGHT_ARM,
    L.RIGHT_TORSO,
    S.RIGHT_UPPER_ARM,
    S.RIGHT_FOREARM,
    S.RIGHT_TORSO,
  ],
] as const;

interface IClaw {
  readonly core: number;
  readonly shoulder: number;
  readonly wrist: readonly Shell[];
  readonly branch: readonly Shell[];
}

/** A complete weapon head has exactly one mounting stalk, one palm
 * and three two-part digits. Include every tip even when two touch. */
export function clawWrists(
  mesh: IStripMesh,
  contacts = new StripSupports(mesh),
): Shell[][] {
  const wrists: Shell[][] = [];
  for (const { id: palm } of mesh.shells) {
    const links = contacts.neighbors(palm);
    if (links.length !== 4) continue;
    for (const stalk of links) {
      const fingers = fingersAtPalm(contacts, palm, stalk);
      if (!fingers) continue;
      const wrist = [stalk, palm, ...fingers.keys(), ...fingers.values()].map(
        (id) => mesh.shells[id],
      );
      if (new Set(wrist).size === 8 && contacts.neighbors(stalk).length === 2)
        wrists.push(wrist);
    }
  }
  return wrists;
}

/** A detached head must meet only its own wrist. The stripped mesh
 * has its own shell numbering, so remeasure the contact after stripping. */
function bareWrists(mesh: IStripMesh, tools: readonly IHeldTool[]) {
  const wrists: Shell[][] = [];
  for (const tool of tools) {
    if (tool.equipmentId !== 'claw') return [];
    const part = meshTree(tool.tool);
    const touching = mesh.shells.filter((s) =>
      crosses(part, shellTree(mesh, s.id)),
    );
    if (
      touching.length !== 1 ||
      (tool.location === L.LEFT_ARM
        ? touching[0].hi[0] >= 0
        : touching[0].lo[0] <= 0)
    )
      return [];
    wrists.push(touching);
  }
  return wrists;
}

/** Require an unbranched chain through wrist, elbow and shoulder to the
 * common body. A stripped arm must still support its original tool. */
function findClaws(mesh: IStripMesh, tools?: readonly IHeldTool[]) {
  const contacts = new StripSupports(mesh);
  const found: IClaw[] = [];
  const next = (id: number, from?: number) => {
    const others = contacts.neighbors(id).filter((n) => n !== from);
    if (others.length === 1) return others[0];
  };
  for (const wrist of tools
    ? bareWrists(mesh, tools)
    : clawWrists(mesh, contacts)) {
    const stalk = wrist[0].id;
    const link = next(stalk, wrist[1]?.id);
    if (link === undefined) continue;
    const shoulder = next(link, stalk);
    if (shoulder === undefined) continue;
    const core = next(shoulder, link);
    if (core === undefined) continue;
    // A buried insert can survive simplification at only one detail level.
    // It belongs to the elbow only if rays confirm full containment.
    const inserts = mesh.shells.filter(
      (s) => !contacts.neighbors(s.id).length && contacts.embedded(s.id, link),
    );
    const branch = [
      ...wrist,
      mesh.shells[link],
      mesh.shells[shoulder],
      ...inserts,
    ];
    if (
      new Set([...branch, mesh.shells[core]]).size !== branch.length + 1 ||
      branch.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
    )
      continue;
    found.push({ core, shoulder, wrist, branch });
  }
  return found;
}

interface ITarget {
  readonly location: L;
  readonly section: S;
  readonly rear: boolean;
  readonly shell: number;
}

/** The shoulder can also overlap a rear torso plug. Require the first
 * surface under each socket to belong to its own supporting shell. */
function place(
  mesh: IStripMesh,
  scene: ISeatScene,
  targets: readonly ITarget[],
  seats: readonly ISeatHardpoint[],
  reference: Input['reference'],
) {
  const result = seats.slice();
  for (const { location, section, rear, shell } of targets) {
    const facing = rear ? HardpointFacing.REAR : HardpointFacing.FRONT;
    const local = result.filter(
      (s) => s.location === location && s.facing === facing,
    );
    const [seat] = local;
    if (
      local.length !== 1 ||
      seat.podFace ||
      seat.barrelFit ||
      seat.saddle ||
      seat.emptyCover ||
      seat.weaponLayouts
    )
      continue;
    const view = scene.view(rear);
    const prior = reference?.find((s) => s.id === seat.id);
    const options = [
      ...patches(
        view,
        scene,
        location,
        [],
        result.filter((s) => s !== seat),
        prior,
      ),
    ]
      .filter(
        (p) =>
          p.sample.section === section && (rear || p.sample.incidence > 0.95),
      )
      .sort((a, b) => b.score - a.score);
    const sign = rear ? -1 : 1;
    for (const p of options) {
      const [x, y, z] = p.sample.at;
      const hit = frontFace(mesh, undefined, x, z, sign);
      if (
        hit.shell !== shell ||
        hit.triangle === undefined ||
        Math.abs(hit.depth - sign * y) > scene.height * 1e-5 ||
        (!rear && mesh.materialByTriangle[hit.triangle] !== M.Armor)
      )
        continue;
      result[result.indexOf(seat)] = makeSeat(p, seat.id);
      break;
    }
  }
  return result;
}

export function clawArmPlan(
  { surfaces, geometry, cuts }: Pick<Input, 'surfaces' | 'geometry' | 'cuts'>,
  tools?: readonly IHeldTool[],
): { mesh: IStripMesh; targets: ITarget[]; cuts: ISectionCut[] } | undefined {
  const { configuration } = geometry;
  const mesh = stripMesh(surfaces, G.Upper);
  const found = findClaws(mesh, tools);
  if (found.length !== 2 || found[0].core !== found[1].core) return;
  const check = createSectionGeometryCheck(surfaces);
  const result = cuts.slice();
  const targets: ITarget[] = [];
  for (const [sign, arm, torso, upper, forearm, flank] of sides) {
    const claw = found.find((c) =>
      c.branch.every((s) => (sign < 0 ? s.hi[0] < 0 : s.lo[0] > 0)),
    );
    if (!claw) return;
    const { core, shoulder, wrist, branch } = claw;
    for (const [section, group] of [
      [forearm, wrist],
      [upper, branch],
    ] as const) {
      const prior = cuts.filter((c) => c.section === section);
      if (prior.length !== 1 || prior[0].group !== G.Upper) return;
      const whole = armShellCut(
        section,
        group,
        section === upper ? sign : undefined,
      );
      // A rounded shoulder can extend inward over the torso gun ports.
      // Keep the anatomical plane for seat projection when it selects
      // the very same whole arm, even if the wrist bends inward.
      const plane = prior[0].plane;
      const anatomical = { ...whole, plane };
      const cut =
        tools &&
        section === upper &&
        plane.normal[0] === sign &&
        selectsExactly(surfaces, mesh, anatomical, group)
          ? anatomical
          : whole;
      if (
        (cut === whole && !selectsExactly(surfaces, mesh, cut, group)) ||
        check(cut).length
      )
        return;
      result[result.indexOf(prior[0])] = cut;
    }
    const wall = cuts.find((c) => c.section === flank);
    if (!wall || !closedCascade(surfaces, result, wall, configuration)) return;
    targets.push(
      { location: arm, section: upper, rear: false, shell: shoulder },
      { location: torso, section: flank, rear: true, shell: core },
    );
  }
  return { mesh, targets, cuts: result };
}

export function fitClawArms(
  { surfaces, geometry, cuts, paired, stock, reference }: Input,
  tools?: readonly IHeldTool[],
): ReturnType<typeof fitBlankShoulders> {
  const { configuration, sections } = geometry;
  if (
    geometry.rigid ||
    configuration !== C.BIPED ||
    sections.includes(S.LEFT_HAND) ||
    sections.includes(S.RIGHT_HAND)
  )
    return;
  for (const [, arm, torso, upper, forearm] of sides) {
    const weapons = stock.filter((m) => m.location === arm);
    if (
      !sections.includes(upper) ||
      !sections.includes(forearm) ||
      weapons.length !== 1 ||
      weapons[0].equipmentId !== 'claw' ||
      weapons[0].isRearMounted !== false ||
      weaponModuleStyle(weapons[0]) ||
      paired.some((r) => r.location === arm || (r.location === torso && r.rear))
    )
      return;
  }
  const plan = clawArmPlan({ surfaces, geometry, cuts }, tools);
  if (!plan) return;
  const { mesh, targets, cuts: result } = plan;
  // The shell selectors include bent fingertips reaching inward across
  // the torso. Use the anatomical planes for the initial armor search.
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return;
  return {
    cuts: result,
    place: (seats) => place(mesh, scene, targets, seats, reference),
  };
}
