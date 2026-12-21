/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  IDENTITY_FRAME,
  applyFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
  SECTION_TREE,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval, IGalleryGeometry } from '../gallery/types';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { fitPodFaces } from '../gallery/pods';
import { registerRoofLaunchers } from '../gallery/roofLaunchers';
import { readGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import {
  closedCascade,
  createSectionGeometryCheck,
} from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function box(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  material = M.Armor,
): IMiniatureSurface {
  const g = new BoxGeometry(w, d, h).translate(x, y, z);
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(g.getAttribute('position').array),
    normals: Float32Array.from(g.getAttribute('normal').array),
    indices: Uint32Array.from(g.getIndex()!.array),
  };
}
const geometry: IGalleryGeometry = {
  configuration: C.BIPED,
  waist: 55,
  cockpit: [0, 7, 79, 6, 3],
  rigid: false,
  sections: SECTION_TREE.map((n) => n.id),
};
const nose: ISectionCut = {
  section: S.HEAD,
  mode: Mode.CLIP_AND_CAP,
  group: G.Upper,
  plane: { point: [0, 6.5, 0], normal: [0, 1, 0] },
  clipBounds: true,
  bounds: { lo: [-4, -8, 35], hi: [4, 10, 43] },
};
function flank(sign: number): ISectionCut {
  return {
    section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
    mode: Mode.CLIP_AND_CAP,
    group: G.Upper,
    plane: { point: [7 * sign, 0, 0], normal: [sign, 0, 0] },
  };
}
const cuts = [nose, flank(-1), flank(1)];
const hull = box(0, 0, 32, 24, 14, 22);
const glass = box(0, 7, 39, 4, 1, 2, M.Eye);
const lower = { ...box(0, 0, 11, 10, 10, 22), group: G.Lower };
const base = [hull, glass, lower];
const carrier = (sign: number, material = M.Trim) =>
  box(5 * sign, -2, 45.5, 17, 10, 7, material);
const root = (sign: number): IRemoval => ({
  location: sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
  rear: false,
  kind: 'shell',
  center: [sign * 5, 3, 46],
  width: 16,
  height: 5,
  reach: 0.75,
  openings: 30,
  removedTriangles: 500,
  capTriangles: 0,
  face: {
    frame: { ...IDENTITY_FRAME, origin: [sign * 5, 3.75, 46] },
    width: 16,
    height: 5,
    outline: [
      [-8, -2.5],
      [8, -2.5],
      [8, 2.5],
      [-8, 2.5],
    ],
    wells: Array.from({ length: 30 }, (_, i) => ({
      x: ((i % 10) - 4.5) * 1.6,
      z: (Math.floor(i / 10) - 1) * 1.6,
      radius: 0.6,
    })),
  },
});
const fit = (
  body: readonly IMiniatureSurface[],
  paired: readonly IRemoval[],
  initial = cuts,
) => registerRoofLaunchers(body, initial, paired, C.BIPED);
describe('broad shoulder racks extending over center armor', () => {
  itWithModels(
    'fits the full Shugenja roof and closes the left flank before and after arm loss on both meshes',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['shugenja-sja-7d']);
      const rosters = new Map();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, C.BIPED));
      const selected = selectGalleryPrint(job, recipes, rosters, directory);
      expect(selected.asset.id).toBe('shugenja-sja-8h');
      for (const { strip, paired } of [selected.studio, selected.board]) {
        const body = strip.surfaces;
        const g = selected.geometry;
        const initial = refineGalleryCuts(body, g, fitGalleryCuts(body, g));
        const adjusted = registerRoofLaunchers(
          body,
          initial,
          paired,
          g.configuration,
        );
        const left = adjusted.filter((c) => c.section === S.LEFT_TORSO);
        expect(left).toHaveLength(2);
        expect(left.flatMap(createSectionGeometryCheck(body))).toEqual([]);
        expect(closedCascade(body, adjusted, left[0], g.configuration)).toBe(
          true,
        );
        const seats = fitPodFaces(
          body,
          g,
          adjusted,
          paired,
          fitGallerySeats(body, g, adjusted, strip.removals),
        );
        const seat = seats.find((s) => s.id === 'lt-front')!;
        expect(seat.podFace?.profile?.wells).toHaveLength(30);
        expect(seat.podFace!.width * seat.anchor.rest.scale).toBeCloseTo(
          16.47,
          1,
        );
        expect(seatContact(seat)[0]).toBeCloseTo(-5.6, 1);
        expect(seatContact(seat)[2]).toBeCloseTo(46.8, 1);
      }
    },
    60000,
  );
  it.each([-1, 1])(
    'seats the full face and removes only its own housing on side %i',
    (sign) => {
      const body = [...base, carrier(sign)];
      const r = root(sign);
      const adjusted = fit(body, [r]);
      const owner = flank(sign).section;
      const other = flank(-sign).section;
      const plates = fitPodFaces(
        body,
        geometry,
        adjusted,
        [r],
        fitGallerySeats(body, geometry, adjusted, [r]),
      );
      const seat = plates.find(
        (s) => s.section === owner && s.facing === 'front',
      )!;
      expect(seat.podFace?.profile?.wells).toHaveLength(30);
      expect(seat.podFace!.width * seat.anchor.rest.scale).toBeCloseTo(16, 6);
      expect(Math.abs(seatContact(seat)[0] - r.center[0])).toBeLessThan(0.2);
      const end = seat.podFace!.profile!.wells!.at(-1)!;
      const at = applyFrame(seat.anchor.rest, [
        end.x,
        seat.podFace!.front,
        end.z,
      ]);
      expect(at[0]).toBeCloseTo(r.center[0] + 7.2, 6);
      expect(at[1]).toBeCloseTo(3.75, 6);
      expect(at[2]).toBeCloseTo(47.6, 6);
      const damage = (side: S) =>
        segmentBodySurfaces(body, sectionSubtree(side, C.BIPED), adjusted)
          .surfaces;
      expect(damage(owner).some((s) => s.material === M.Trim)).toBe(false);
      expect(
        damage(owner).find((s) => s.material === M.Eye)?.indices.length,
      ).toBe(glass.indices.length);
      expect(
        damage(other).find((s) => s.material === M.Trim)?.indices.length,
      ).toBe(36);
      expect(adjusted.slice(0, cuts.length)).toEqual(cuts);
    },
  );
  it('refuses ambiguous, unmeasured, rear, projected and competing stock attachments', () => {
    const r = root(-1);
    const body = [...base, carrier(-1)];
    for (const rows of [
      [r, r],
      [{ ...r, openings: 29 }],
      [{ ...r, rear: true }],
      [{ ...r, face: undefined }],
      [{ ...r, face: { ...r.face!, projected: true } }],
      [r, { ...root(1), location: L.CENTER_TORSO, center: [0, 3, 46] }],
    ] as IRemoval[][])
      expect(fit(body, rows)).toEqual(cuts);
  });
  it('requires a real bearing, unobstructed front, and no protected or dependent shell', () => {
    const r = root(-1);
    const body = [...base, carrier(-1)];
    expect(fit([...base, carrier(-1, M.Helmet)], [r])).toEqual(cuts);
    expect(fit([...body, box(-5, 5, 46, 1, 1, 1)], [r])).toEqual(cuts);
    // The antenna intersects the roof, but its center lies above the
    // selector. Removing only the roof would leave it floating.
    expect(fit([...body, box(-5, 0, 49.5, 2, 2, 2)], [r])).toEqual(cuts);
    expect(fit([...body.slice(1), box(0, 0, 30, 24, 14, 22)], [r])).toEqual(
      cuts,
    );
    expect(fit(body, [{ ...r, center: [-5, 2, 46] }])).toEqual(cuts);
  });
  it('does not claim a narrow support or a casing crossing the opposite torso wall', () => {
    const r = root(-1);
    const narrow = box(-5, -2, 45.5, 4, 10, 7, M.Trim);
    expect(fit([...base, narrow], [r])).toEqual(cuts);
    const overhang = box(-5, -2, 45.5, 26, 10, 7, M.Trim);
    expect(fit([...base, overhang], [r])).toEqual(cuts);
  });
  it('uses a closed inner seam only when the full chain still closes and the visor is clear', () => {
    const mark = (x: number): IMiniatureSurface => ({
      ...hull,
      positions: Float32Array.from([
        x - 0.5,
        8,
        32,
        x + 0.5,
        8,
        34,
        x - 0.5,
        8,
        36,
      ]),
      indices: Uint32Array.from([0, 1, 2]),
      normals: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    });
    const body = [...base, carrier(-1), mark(-7)];
    const selected = fit(body, [root(-1)]);
    expect(selected[1].plane.point[0]).toBeGreaterThan(-6.5);
    expect(selected[1].plane.point[0]).toBeLessThanOrEqual(-5.6);
    const protect = {
      ...nose,
      bounds: { lo: [-6.75, -8, 35] as const, hi: nose.bounds!.hi },
    };
    const guarded = [protect, ...cuts.slice(1)];
    expect(fit(body, [root(-1)], guarded)).toEqual(guarded);
    const arm = {
      ...flank(-1),
      section: S.LEFT_UPPER_ARM,
      plane: { point: [-10, 0, 0] as const, normal: [-1, 0, 0] as const },
    };
    const failing = [
      ...cuts,
      {
        ...arm,
        plane: { ...arm.plane, point: [-14, 0, 0] as const },
        mode: Mode.REMOVE_SHELLS,
      },
      {
        ...arm,
        section: S.LEFT_FOREARM,
        plane: { point: [0, 0, 30] as const, normal: [0, 0, -1] as const },
      },
    ];
    const cutAcrossArm = {
      ...mark(-3),
      positions: Float32Array.from([-3, 8, 29, -2, 8, 31, -3, 8, 32]),
    };
    expect(fit([...body, cutAcrossArm], [root(-1)], failing)).toEqual(failing);
  });
});
