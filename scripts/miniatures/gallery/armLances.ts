/**
 * A long tapered lance and its housing can be one casting, split between
 * motion groups by the waist plane. Rejoin only an exact opposing rim.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IArmToolSource, IArmTools } from './armTools';
import type { galleryCutPlan } from './cuts';
import type { IGalleryGeometry } from './types';

import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { armShellCut } from './clawArms';
import { selectsExactly } from './cutsShell';
import { matchesWaistRims } from './moveShells';
import { stripMesh, type IStripMesh } from './stripMesh';
import { shellTree, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { attached } from './verifyFragments';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
type Plan = ReturnType<typeof galleryCutPlan>;

/** The pivot pin contacts only the lance and the arm bracket. The
 * bracket, in turn, must attach to the central casting. */
function carrier(
  mesh: IStripMesh,
  links: ShellContacts,
  contacts: readonly number[],
  shell?: number,
) {
  if (contacts.length !== 2) return;
  const neighbors = (id: number) =>
    links.neighbors(id).filter((n) => n !== shell);
  const pins = contacts.filter((id) => neighbors(id).length === 1);
  if (pins.length !== 1) return;
  const pivot = mesh.shells[pins[0]];
  const bracket = mesh.shells[neighbors(pivot.id)[0]];
  if (!contacts.includes(bracket.id)) return;
  const others = neighbors(bracket.id).filter((n) => n !== pivot.id);
  if (others.length !== 1) return;
  const core = mesh.shells[others[0]];
  if (
    core.lo[0] >= 0 ||
    core.hi[0] <= 0 ||
    [bracket, pivot].some((s) =>
      s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  return { pivot, bracket, core };
}

function point(mesh: IStripMesh, s: Shell) {
  const reach = span(s, 1),
    width = span(s, 0),
    height = span(s, 2);
  if (reach < 4 * Math.max(width, height)) return;
  const end = new Box3();
  for (const t of s.triangles)
    for (let j = 0; j < 3; j++) {
      const at = 3 * mesh.indices[3 * t + j];
      if (mesh.positions[at + 1] >= s.hi[1] - reach * 0.04)
        end.expandByPoint(new Vector3().fromArray(mesh.positions, at));
    }
  const size = end.getSize(new Vector3());
  if (end.isEmpty() || size.x >= width / 4 || size.z >= height / 4) return;
  return end.getCenter(new Vector3());
}

export function lanceWrists(
  upper: IStripMesh,
  lower: IStripMesh,
): IArmToolSource[] {
  const links = new ShellContacts(upper),
    lowLinks = new ShellContacts(lower);
  const found: IArmToolSource[] = [];
  for (const blade of upper.shells) {
    const tip = point(upper, blade);
    if (!tip) continue;
    const arm = carrier(upper, links, links.neighbors(blade.id), blade.id);
    if (!arm || tip.y <= arm.pivot.hi[1] + span(blade, 1) / 2) continue;
    const waist = blade.lo[2];
    const caps = lower.shells.filter(
      (s) =>
        s.hi[2] === waist &&
        s.lo[0] >= blade.lo[0] &&
        s.hi[0] <= blade.hi[0] &&
        !lowLinks.neighbors(s.id).length &&
        matchesWaistRims(lower, new Set([s.id]), upper, waist, 1, {
          shell: blade.id,
        }),
    );
    if (caps.length !== 1) continue;
    found.push({ parts: [blade], pivot: arm.pivot, lower: caps[0], tip });
  }
  return found;
}

/** Both the axle and the lower edge of the bracket meet the weapon.
 * Place the distal cut laterally between the torso and the first contact,
 * below the upper hinge. This cannot cut the torso even during arm loss. */
export function lanceArmPlan(
  tools: IArmTools['tools'],
  surfaces: IArmTools['body'],
  geometry: IGalleryGeometry,
  plan: Plan,
): Plan | undefined {
  const mesh = stripMesh(surfaces, G.Upper),
    links = new ShellContacts(mesh);
  const check = createSectionGeometryCheck(surfaces),
    refined = plan.refined.slice();
  for (const tool of tools) {
    const left = tool.owner === S.LEFT_FOREARM,
      sign = left ? -1 : 1;
    const arm = left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM;
    const torso = left ? S.LEFT_TORSO : S.RIGHT_TORSO;
    const tree = meshTree(tool.tool);
    const touches = mesh.shells.filter((s) =>
      crosses(tree, shellTree(mesh, s.id)),
    );
    const parts = carrier(
      mesh,
      links,
      touches.map((s) => s.id),
    );
    if (!parts || touches.some((s) => (left ? s.hi[0] >= 0 : s.lo[0] <= 0)))
      return;
    const { pivot, bracket } = parts;
    const whole = armShellCut(arm, touches, sign);
    if (!selectsExactly(surfaces, mesh, whole, touches) || check(whole).length)
      return;
    const rest = mesh.shells.filter((s) => !touches.includes(s));
    const wall = Math.max(...rest.map((s) => (left ? -s.lo[0] : s.hi[0])));
    const hits = touches.flatMap((s) =>
      contactPoints(tree, shellTree(mesh, s.id)),
    );
    const edge = Math.min(...hits.map((p) => p.x * sign));
    if (!hits.length || edge <= wall || pivot.hi[2] >= bracket.hi[2]) return;
    const x = (sign * (edge + wall)) / 2;
    const { lo, hi } = whole.bounds!;
    const z = (pivot.hi[2] + bracket.hi[2]) / 2;
    const distal: ISectionCut = {
      section: tool.owner,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 0, z], normal: [0, 0, -1] },
      clipBounds: true,
      bounds: {
        lo: [left ? lo[0] : x, lo[1], lo[2]],
        hi: [left ? x : hi[0], hi[1], hi[2]],
      },
    };
    if (
      check(distal).length ||
      attached(
        tree,
        G.Upper,
        segmentBodySurfaces(surfaces, [tool.owner], [distal]).surfaces,
      )
    )
      return;
    for (const cut of [whole, distal]) {
      const prior = refined.filter((c) => c.section === cut.section);
      if (prior.length !== 1 || prior[0].group !== G.Upper) return;
      refined[refined.indexOf(prior[0])] = cut;
    }
    const flank = refined.find((c) => c.section === torso);
    if (
      !flank ||
      !closedCascade(surfaces, refined, flank, geometry.configuration)
    )
      return;
  }
  return { seed: plan.seed, refined };
}
