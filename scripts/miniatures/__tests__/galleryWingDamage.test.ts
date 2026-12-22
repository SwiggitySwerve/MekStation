/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { galleryCutPlan } from '../gallery/cuts';
import { moveShells } from '../gallery/moveShells';
import { repairFragments } from '../gallery/repairFragments';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function fin(group: G, x = 0, indices = [0, 1, 2, 1, 0, 2]): IMiniatureSurface {
  return {
    group,
    material: M.Armor,
    positions: new Float32Array([
      x,
      0,
      2,
      x + 1,
      0,
      2,
      x,
      0,
      group === G.Upper ? 3 : 1,
    ]),
    indices: Uint32Array.from(indices),
    normals: new Float32Array(9),
  };
}

it('joins both sides of a thin wing vane only when every directed waist edge has a unique opposite', () => {
  const lower = fin(G.Lower);
  const upper = fin(G.Upper);
  const base = fin(G.Lower, 4);
  const move = (a: IMiniatureSurface, b: IMiniatureSurface) =>
    moveShells([base, a, b], G.Lower, [1], 'wing-rim');
  expect(
    moveShells([base, lower, upper], G.Lower, [1], 'arm-rim'),
  ).toBeUndefined();
  expect(move(lower, upper)?.triangles).toBe(2);
  for (const invalid of [
    [0, 1, 2],
    [0, 1, 2, 0, 1, 2],
    [0, 1, 2, 1, 0, 2, 1, 0, 2],
  ]) {
    expect(move(lower, fin(G.Upper, 0, invalid))).toBeUndefined();
    expect(move(fin(G.Lower, 0, invalid), upper)).toBeUndefined();
  }
  expect(move(lower, fin(G.Upper, 0.1))).toBeUndefined();
});

// A closed seam can still nick the waist or stitch its two skins
// together. Keep every original point on every non-cockpit shell.
function otherVertices(
  mesh: IStripMesh,
  cockpit: IStripMesh['shells'][number],
) {
  const p = mesh.positions;
  const keys = new Set<string>();
  for (const s of mesh.shells) {
    if (s === cockpit) continue;
    for (const t of s.triangles)
      for (let i = 0; i < 3; i++) {
        const v = mesh.indices[3 * t + i] * 3;
        keys.add(pointKey(p[v], p[v + 1], p[v + 2]));
      }
  }
  return keys;
}

const load = galleryPrintFixture('eyrie-unknown');
itWithModels.each(['studio', 'board'] as const)(
  'keeps both wing linings and all three talons on the right section of the %s Eyrie',
  async (level) => {
    const choice = await load();
    const { geometry } = choice;
    const { strip, cutPlan } = choice[level];
    const body = strip.surfaces;
    const hash = surfaceDigest(body);
    const { refined } = cutPlan ?? galleryCutPlan(body, geometry);
    const result = repairFragments(body, refined, geometry.configuration);
    expect(result?.repairs.map((r) => r.section)).toEqual([S.RIGHT_TORSO]);
    expect(surfaceDigest(body)).toBe(hash);
    const { cuts, surfaces } = result!;
    const check = createSectionGeometryCheck(surfaces);
    const limbs = cuts.filter((c) => c.section !== S.HEAD);
    expect(limbs.flatMap(check)).toEqual([]);
    const after = (section: S) =>
      segmentBodySurfaces(
        surfaces,
        sectionSubtree(section, geometry.configuration),
        cuts,
      ).surfaces;
    const top = stripMesh(after(S.HEAD), G.Upper);
    expect(top.materialByTriangle).not.toContain(M.Eye);
    // The visor and front armor are one shell. Removing that shell
    // disconnects the wing support from the waist in the front view.
    const bridge = top.shells.find(
      (s) => s.lo[0] < -4 && s.hi[0] > 4 && s.lo[2] < 26 && s.hi[2] > 31,
    );
    expect(bridge).toBeDefined();
    const head = refined.find((c) => c.section === S.HEAD)!;
    const corrected = cuts.find((c) => c.section === S.HEAD)!;
    expect(check(head)).toEqual(createSectionGeometryCheck(body)(head));
    expect(check(head)[0]).toMatch(/^cut-open:head@/);
    expect(check(corrected)).toEqual([]);
    expect(corrected.mode).toBe(Mode.CLIP_AND_CAP);
    expect(corrected.clipBounds).toBe(true);
    const upper = stripMesh(surfaces, G.Upper);
    const cockpit = upper.shells.find((s) =>
      s.triangles.some((t) => upper.materialByTriangle[t] === M.Eye),
    )!;
    expect(top.shells).toHaveLength(upper.shells.length);
    const retained = otherVertices(top, bridge!);
    expect(
      [...otherVertices(upper, cockpit)].every((k) => retained.has(k)),
    ).toBe(true);
    expect(bridge!.lo).toEqual(cockpit.lo);
    expect(bridge!.hi[0]).toBe(cockpit.hi[0]);
    expect(bridge!.hi[2]).toBe(cockpit.hi[2]);
    const insert = fin(G.Upper);
    for (let i = 0; i < insert.positions.length; i += 3) {
      insert.positions[i + 1] += 5.2;
      insert.positions[i + 2] += 27;
    }
    const blocked = repairFragments(
      [...body, insert],
      refined,
      geometry.configuration,
    );
    expect(blocked?.cuts.find((c) => c.section === S.HEAD)).toBe(head);
    for (const [i, ids] of [
      [S.LEFT_UPPER_ARM, S.LEFT_TORSO, S.LEFT_FOOT, S.LEFT_SHIN],
      [S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, S.RIGHT_FOOT, S.RIGHT_SHIN],
    ].entries()) {
      const [arm, torso, foot, shin] = ids;
      for (const section of [arm, torso, shin]) {
        const lost = [
          S.HEAD,
          ...sectionSubtree(section, geometry.configuration),
        ];
        const damage = segmentBodySurfaces(surfaces, lost, cuts);
        expect(
          countOpenSeams(
            surfaces,
            damage.surfaces,
            cuts.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
      }
      const sign = i ? 1 : -1;
      const side = (s: { lo: readonly number[]; hi: readonly number[] }) =>
        sign < 0 ? -s.lo[0] : s.hi[0];
      const lostArm = stripMesh(after(arm), G.Upper).shells;
      expect(lostArm.some((s) => side(s) > 20)).toBe(false);
      expect(lostArm.some((s) => side(s) > 12 && s.lo[2] < 16)).toBe(true);
      const lostTorso = after(torso);
      expect(
        stripMesh(lostTorso, G.Upper).shells.some((s) => side(s) > 9),
      ).toBe(false);
      expect(
        stripMesh(lostTorso, G.Lower).shells.some((s) => s.hi[1] < -6),
      ).toBe(false);
      const lower = stripMesh(after(foot), G.Lower).shells;
      expect(lower.some((s) => side(s) > 0 && s.lo[2] < 1)).toBe(false);
      expect(
        lower.some((s) => side(s) > 0 && s.lo[2] < 3 && s.hi[2] > 10),
      ).toBe(true);
      expect(
        lower.filter((s) => side(s) < 0 && s.hi[1] > 11 && s.hi[2] < 3).length,
      ).toBeGreaterThanOrEqual(3);
      const knee = stripMesh(after(shin), G.Lower).shells;
      expect(knee.some((s) => side(s) > 0 && s.lo[2] < 7)).toBe(false);
      expect(knee.some((s) => side(s) > 0 && s.lo[2] < 9 && s.hi[2] > 15)).toBe(
        true,
      );
    }
    expect(limbs.every((c) => c.mode === Mode.REMOVE_SHELLS)).toBe(true);
    expect(
      repairFragments(
        body,
        refined.filter((c) => c.section !== S.LEFT_UPPER_ARM),
        geometry.configuration,
      ),
    ).toBeUndefined();
  },
  60000,
);
