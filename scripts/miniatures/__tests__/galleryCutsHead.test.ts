/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IGalleryPrint } from '../gallery/selection';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { retryForwardCockpit, retryHeadSeam } from '../gallery/cutsHead';
import { selectsExactly } from '../gallery/cutsShell';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const nose: ISectionCut = {
  section: S.HEAD,
  group: G.Upper,
  mode: Mode.CLIP_AND_CAP,
  clipBounds: true,
  plane: { point: [0, 3, 60], normal: [0, 1, 0] },
  bounds: { lo: [-6, -10, 55], hi: [6, 17, 73] },
};
const upright: ISectionCut = {
  ...nose,
  plane: { point: [0, 9, 60], normal: [0, 0, 1] },
};
const eye = { lo: [-3, 8, 65], hi: [3, 12, 67] } as const;
const walls = [-1, 1].map(
  (sign): ISectionCut => ({
    group: G.Upper,
    section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
    mode: Mode.CLIP_AND_CAP,
    plane: { point: [sign * 5, 0, 0], normal: [sign, 0, 0] },
  }),
);
const open = ['cut-open:head@3'];
const ok = (h: ISectionCut) => (h === nose || h === upright ? open : []);

it('pulls both walls in equally until the head clears the torso planes', () => {
  const fit = retryHeadSeam([], nose, walls, eye, 1, ok);
  expect(fit).not.toBe(nose);
  expect(fit.bounds).toEqual({ lo: [-5, -10, 55], hi: [5, 17, 73] });
  expect(fit.plane).toBe(nose.plane);
});
it('does not replace a blocked upright helmet widening with a narrower box', () => {
  expect(retryHeadSeam([], upright, walls, eye, 1, ok)).toBe(upright);
  expect(retryHeadSeam([], upright, [walls[0]], eye, 1, ok)).toBe(upright);
});
it('leaves room around the glass and preserves a full depth of rear armor behind an upright cockpit', () => {
  const far = { lo: [-3, 11, 65], hi: [3, 14, 67] } as const;
  const fit = retryForwardCockpit(upright, [], far, 1, ok);
  expect(fit.bounds).toEqual({ lo: [-6, 9, 55], hi: [6, 17, 73] });
  expect(fit.plane).toBe(upright.plane);
  expect(retryForwardCockpit(upright, [], eye, 1, ok)).toBe(upright);
  expect(retryForwardCockpit(upright, walls, far, 1, ok)).toBe(upright);
  expect(retryForwardCockpit(upright, [], far, 1, () => [])).toBe(upright);
  const rear = {
    ...upright,
    plane: { ...upright.plane, point: [0, 8, 60] as const },
  };
  expect(
    retryForwardCockpit(rear, [], far, 1, (c) => (c === rear ? open : [])),
  ).toBe(rear);
  const wide = {
    ...eye,
    lo: [-4.5, 8, 65] as const,
    hi: [4.5, 12, 67] as const,
  };
  expect(retryHeadSeam([], nose, walls, wide, 1, ok)).toBe(nose);
});
it('keeps the nose floor fixed and leaves two units of armor behind the glass and above it', () => {
  const roof = retryHeadSeam([], nose, [], eye, 1, (h) =>
    h.bounds!.hi[2] < 73 ? [] : open,
  );
  expect(roof.bounds!.hi[2]).toBeLessThan(73);
  expect(roof.bounds!.hi[2]).toBeGreaterThanOrEqual(69);
  expect(roof.bounds!.lo).toEqual(nose.bounds!.lo);
  const forward = retryHeadSeam([], nose, [], eye, 1, (h) =>
    h.plane.point[1] > 4.5 ? [] : open,
  );
  expect(forward.plane.point[1]).toBeGreaterThan(4.5);
  expect(forward.plane.point[1]).toBeLessThanOrEqual(5.5);
  const tight = { lo: [-3, 6, 65], hi: [3, 12, 71] } as const;
  expect(
    retryHeadSeam([], nose, [], tight, 1, (h) =>
      h.plane.point[1] > 4.5 || h.bounds!.hi[2] < 73 ? [] : open,
    ),
  ).toBe(nose);
});
it('takes a projecting dome at the measured neck instead of cutting through the shoulder walls', () => {
  const dome: ISectionCut = {
    ...upright,
    plane: { ...upright.plane, point: [0, 3, 60] },
  };
  const closed = (c: ISectionCut) => (c.plane.normal[1] === 1 ? [] : open);
  const joint = retryHeadSeam([], dome, walls, eye, 1, closed);
  expect(joint.plane).toEqual({ normal: [0, 1, 0], point: [0, 3, 60] });
  expect(joint.bounds).toEqual({ lo: [-5, -10, 61], hi: [5, 17, 73] });
  expect(retryHeadSeam([], dome, [], eye, 1, closed)).toBe(dome);
  const near = { ...eye, lo: [-3, 4, 65] as const };
  expect(retryHeadSeam([], dome, walls, near, 1, closed)).toBe(dome);
});

it('keeps the full face of a deep visor while bringing the cut clear of the rear hull', () => {
  const recessed: ISectionCut = {
    ...nose,
    plane: { ...nose.plane, point: [0, -2, 60] },
  };
  const deep = { lo: [-3, 4, 65], hi: [3, 12, 67] } as const;
  const closed = (c: ISectionCut) => (c.plane.point[1] > 0 ? [] : open);
  const joint = retryHeadSeam([], recessed, [], deep, 1, closed);
  expect(joint.plane).toEqual({ normal: [0, 1, 0], point: [0, 2, 60] });
  expect(joint.bounds).toBe(recessed.bounds);
  expect(retryHeadSeam([], recessed, walls, deep, 1, closed)).toBe(recessed);
  expect(retryHeadSeam([], recessed, [], eye, 1, closed)).toBe(recessed);
});

it('keeps an intact cut and never trades a seam for a visor, support or empty-cut error', () => {
  for (const issues of [
    [],
    [...open, 'cut-visor:head'],
    ['cut-empty:head'],
    ['cut-support:head@ct-rear'],
  ]) {
    expect(
      retryHeadSeam([], nose, [], eye, 1, (c) => (c === nose ? issues : [])),
    ).toBe(nose);
  }
  expect(
    retryHeadSeam([], nose, [], eye, 1, (c) =>
      c === nose ? open : ['cut-visor:head'],
    ),
  ).toBe(nose);
  for (const h of [
    { ...nose, clipBounds: false },
    { ...nose, section: S.LEFT_TORSO },
    { ...nose, mode: Mode.REMOVE_SHELLS },
  ]) {
    expect(retryHeadSeam([], h, [], eye, 1, (c) => (c === h ? open : []))).toBe(
      h,
    );
  }
});

function* headMeshes(pick: IGalleryPrint, multipart: boolean) {
  for (const [level, { original, strip, cutPlan }] of [
    pick.studio,
    pick.board,
  ].entries()) {
    // Shiro's sword removal changes the arm span. Its measured torso walls
    // and helmet cut must travel with the body they were fitted against.
    yield { level, original, body: strip.surfaces, cutPlan };
    if (!multipart) continue;
    // Also exercise the generic helmet fitter before the paired launcher
    // and grip passes, using the same source variant and detail level.
    const { roster } = pick.stock.find((r) => r.id === pick.stockId)!;
    const base = stripGalleryWeapons(original, pick.geometry, roster.loadout);
    yield { level, original, body: base.surfaces, cutPlan: undefined };
  }
}

for (const [id, model, pieces] of [
  ['hornet-hnt-151', 'hornet-hnt-171'],
  ['victor-vtr-9b', 'victor-vtr-9d'],
  ['orion-on1-k', 'orion-on1-k', [10, 11, 12, 13]],
  ['shiro-sh-1v', 'shiro-sh-2p', [0, 1, 3]],
  ['rokurokubi-rk-4k', 'rokurokubi-rk-4t'],
] as const) {
  const load = galleryPrintFixture(id);
  itWithModels(
    'closes the ' +
      model +
      ' head on both detail levels without changing the original pose',
    async () => {
      const pick = await load();
      expect(pick.asset.id).toBe(model);
      if (pieces) expect(pick.stockId).toBe(model);
      for (const { level, original, body, cutPlan } of headMeshes(
        pick,
        !!pieces,
      )) {
        const hash = surfaceDigest(body);
        const seed = cutPlan?.seed ?? fitGalleryCuts(body, pick.geometry);
        const fitted =
          cutPlan?.refined ??
          refineGalleryCuts(
            body,
            pick.geometry,
            pieces
              ? seed.filter(
                  (c) =>
                    c.section === S.HEAD ||
                    c.section === S.LEFT_TORSO ||
                    c.section === S.RIGHT_TORSO,
                )
              : seed,
          );
        const head = fitted.find((c) => c.section === S.HEAD)!;
        expect(createSectionGeometryCheck(body)(head)).toEqual([]);
        if (model === 'hornet-hnt-171')
          expect(head.bounds!.lo[1]).toBe(head.plane.point[1]);
        const result = segmentBodySurfaces(body, [S.HEAD], fitted);
        expect(result.removedTriangles).toBeGreaterThan(0);
        if (model === 'rokurokubi-rk-4t') {
          const mesh = stripMesh(result.surfaces, head.group);
          const contact = new ShellContacts(mesh);
          const { lo, hi } = head.bounds!;
          const looseCaps = mesh.shells.filter(
            (s) =>
              s.lo[2] >= lo[2] &&
              s.lo[0] >= lo[0] &&
              s.hi[0] <= hi[0] &&
              !contact.neighbors(s.id).length,
          );
          expect(looseCaps.map((s) => s.triangles.length)).toEqual([]);
        }
        if (pieces) {
          // Orion’s launcher repairs reorder the paint groups. Shell indices
          // identify the untouched GLB only, never the stripped mesh.
          const source = stripMesh(original, head.group);
          const mesh = stripMesh(body, head.group);
          const helmet = pieces.map((id) => {
            const part = witnessedShell(mesh, shellWitness(source.shells[id]));
            expect(part).toBeDefined();
            return part!;
          });
          expect(head.mode).toBe(Mode.REMOVE_SHELLS);
          expect(selectsExactly(body, mesh, head, helmet)).toBe(true);
          expect(result.removedTriangles).toBe(
            helmet.reduce((sum, s) => sum + s.triangles.length, 0),
          );
          expect(result.capTriangles).toBe(0);
        } else if (model === 'victor-vtr-9d') {
          // The closed helmet and its mast come off whole, so nothing is cut
          // open. galleryVictorGauss pins which shells those are.
          expect(head.mode).toBe(Mode.REMOVE_SHELLS);
          expect(result.capTriangles).toBe(0);
        } else expect(result.capTriangles).toBeGreaterThan(0);
        expect(
          result.surfaces.some((s) => s.material === M.Eye && s.indices.length),
        ).toBe(false);
        expect(countOpenSeams(body, result.surfaces, [head])).toBe(0);
        expect(surfaceDigest(body)).toBe(hash);
        if (level === 0 || pieces)
          for (const side of fitted.filter(
            (c) => c.section === S.LEFT_TORSO || c.section === S.RIGHT_TORSO,
          ))
            expect(reachesCut(head.bounds!, side.plane)).toBe(false);
      }
    },
    90000,
  );
}
