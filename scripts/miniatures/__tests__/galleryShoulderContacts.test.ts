/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, ExtrudeGeometry, Shape, Vector2 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { fitPodFaces } from '../gallery/pods';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster } from '../gallery/rosters';
import { distance, fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const box = (
  x: number,
  z: number,
  w: number,
  h: number,
  material = M.Armor,
): IMiniatureSurface => {
  const geometry = new BoxGeometry(w, 8, h).translate(x, 0, z);
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from(geometry.getIndex()!.array),
  };
};

// One solid shell with a rectangular tower above one flank.
const receiver = (sign: number, material = M.Armor): IMiniatureSurface => {
  const shape = new Shape(
    [
      [-8, 20],
      [8, 20],
      [8, 51],
      [0, 51],
      [0, 40],
      [-8, 40],
    ].map(([x, z]) => new Vector2(x * sign, z)),
  );
  const geometry = new ExtrudeGeometry(shape, { depth: 8, bevelEnabled: false })
    .rotateX(Math.PI / 2)
    .translate(0, 4, 0);
  const position = geometry.getAttribute('position');
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(position.array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from({ length: position.count }, (_, i) => i),
  };
};
const corners = (s: IMiniatureSurface) =>
  Array.from(s.indices, (i) => [
    ...s.positions.slice(3 * i, 3 * i + 3),
    ...s.normals.slice(3 * i, 3 * i + 3),
  ]);
const glass = box(0, 37, 3, 2, M.Eye);
const head: ISectionCut = {
  group: G.Upper,
  section: S.HEAD,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [0, 2, 0], normal: [0, 1, 0] },
  clipBounds: true,
  bounds: { lo: [-4, -8, 33], hi: [4, 8, 40] },
};

describe('shoulder launchers on exposed armor', () => {
  it.each([-1, 1])(
    'assigns the isolated raised casing on side %i to its own flank, leaving the head unchanged',
    (sign) => {
      const section = sign > 0 ? S.RIGHT_TORSO : S.LEFT_TORSO;
      const flank: ISectionCut = {
        group: G.Upper,
        section,
        mode: Mode.CLIP_AND_CAP,
        plane: { point: [sign * 7, 0, 0], normal: [sign, 0, 0] },
      };
      const cuts = [head, flank];
      const root: IRemoval = {
        kind: 'wells',
        location: sign > 0 ? L.RIGHT_TORSO : L.LEFT_TORSO,
        rear: false,
        center: [4 * sign, 4, 47],
        width: 3.2,
        height: 4,
        openings: 12,
        removedTriangles: 140,
        capTriangles: 20,
      };
      const body = [receiver(sign), glass];
      const register = (parts = body, roots = [root]) =>
        registerTorsoCollars(parts, cuts, roots, C.BIPED);
      const mounted = register();
      expect(mounted).toHaveLength(3);
      expect(mounted.slice(0, 2)).toEqual(cuts);
      const after = segmentBodySurfaces(body, [section], mounted).surfaces;
      expect(groupBounds(after, G.Upper).hi[2]).toBeLessThanOrEqual(43);
      expect(corners(after.find((s) => s.material === M.Eye)!)).toEqual(
        corners(glass),
      );
      expect(
        countOpenSeams(
          body,
          after,
          mounted.filter((c) => c.section === section),
        ),
      ).toBe(0);
      expect(register([...body, box(-sign * 6, 45, 1, 10)])).toEqual(cuts);
      expect(register([receiver(sign, M.Helmet), glass])).toEqual(cuts);
      expect(
        register([box(0, 30, 16, 20), glass, box(sign * 4, 46.5, 8, 11)]),
      ).toEqual(cuts);
      expect(register(body, [{ ...root, rear: true }])).toEqual(cuts);
      expect(register(body, [{ ...root, center: [sign * 4, 3, 47] }])).toEqual(
        cuts,
      );
      expect(
        register(body, [root, { ...root, location: L.CENTER_TORSO }]),
      ).toEqual(cuts);
    },
  );
});

async function print(referenceId: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([referenceId]);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  return selectGalleryPrint(job, recipes, rosters, directory);
}

for (const [referenceId, ids] of [
  ['thunderbolt-iic-unknown', ['rt-front']],
  ['exhumer-exr-2x', ['lt-front', 'rt-front']],
  ['hatamoto-chi-htm-26t', ['lt-front', 'rt-front']],
  ['hatamoto-kaze-htm-27v', ['lt-front', 'rt-front']],
] as const) {
  itWithModels(
    `anchors the measured ${referenceId} sockets on the matching shoulder at both detail levels`,
    async () => {
      const pick = await print(referenceId);
      const { geometry } = pick;
      let reference: ISeatHardpoint[] | undefined;
      for (const { strip, paired } of [pick.studio, pick.board]) {
        const body = strip.surfaces;
        const seed = refineGalleryCuts(
          body,
          geometry,
          fitGalleryCuts(body, geometry),
        );
        const cuts = registerTorsoCollars(
          body,
          seed,
          paired,
          geometry.configuration,
          reference,
        );
        expect(cuts.find((c) => c.section === S.HEAD)).toEqual(
          seed.find((c) => c.section === S.HEAD),
        );
        const belowNeck = referenceId.startsWith('hatamoto-');
        if (belowNeck) {
          const neck = seed.find((c) => c.section === S.HEAD)!;
          const flank = cuts.filter((c) => c.section === S.LEFT_TORSO);
          expect(flank).toHaveLength(2);
          expect(flank[0]).toEqual(
            seed.find((c) => c.section === S.LEFT_TORSO),
          );
          expect(flank[1].bounds!.hi[2]).toBeLessThanOrEqual(
            neck.plane.point[2],
          );
          expect(flank[1].bounds!.lo[1]).toBeGreaterThanOrEqual(0);
        }
        const generic = fitGallerySeats(
          body,
          geometry,
          cuts,
          strip.removals,
          reference,
        );
        const seats = fitPodFaces(body, geometry, cuts, paired, generic);
        for (const id of ids) {
          const seat = seats.find((s) => s.id === id)!;
          const plate = paired.find(
            (r) => r.location === seat.location && r.openings,
          )!;
          expect(distance(seatContact(seat), plate.center)).toBeLessThan(
            seat.anchor.rest.scale / 2,
          );
          if (reference && !belowNeck)
            expect(
              detailComparison([reference.find((s) => s.id === id)!], [seat])[0]
                .issue,
            ).toBeUndefined();
          const loss = sectionSubtree(seat.section, geometry.configuration);
          const after = segmentBodySurfaces(body, loss, cuts).surfaces;
          expect(
            countOpenSeams(
              body,
              after,
              cuts.filter((c) => loss.includes(c.section)),
            ),
          ).toBe(0);
          expect(seat.podFace?.profile?.wells).toHaveLength(plate.openings!);
          expect(seat.anchor.rest.forward).toEqual(plate.face!.frame.forward);
          if (plate.kind === 'wells') {
            expect(groupBounds(after, G.Upper).hi[2]).toBeLessThan(
              plate.center[2] - plate.height / 2,
            );
            const other = segmentBodySurfaces(
              body,
              sectionSubtree(S.LEFT_TORSO, geometry.configuration),
              cuts,
            ).surfaces;
            expect(groupBounds(other, G.Upper).hi[2]).toEqual(
              groupBounds(body, G.Upper).hi[2],
            );
          }
        }
        reference = seats;
      }
    },
    90000,
  );
}
