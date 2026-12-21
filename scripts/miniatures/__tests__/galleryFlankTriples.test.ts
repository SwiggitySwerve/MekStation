/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { confirmedFlankTriples } from '../gallery/flankTriples';
import { readGalleryJobs } from '../gallery/inputs';
import { fitPodFaces } from '../gallery/pods';
import { detailComparison, pairedRemovals } from '../gallery/registration';
import { readGalleryRoster } from '../gallery/rosters';
import { distance, fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { underNeckPlate } from '../gallery/shoulderContacts';
import { closedCascade } from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('keeps the entire three-tube plate below the neck and requires both outward-facing flanks', () => {
  const rack = (sign: number): IRemoval => ({
    location: sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
    kind: 'shell',
    rear: false,
    center: [4 * sign, 6, 35.5],
    width: 2,
    height: 5,
    reach: 1,
    openings: 3,
    removedTriangles: 90,
    capTriangles: 0,
    face: {
      frame: {
        forward: [0.6 * sign, 0.64, -0.48],
        up: [0, 0.6, 0.8],
        origin: [4 * sign, 7, 35.5],
        scale: 1,
      },
      width: 2,
      height: 5,
      outline: [
        [-1, -2.5],
        [1, -2.5],
        [1, 2.5],
        [-1, 2.5],
      ],
      wells: [-1.5, 0, 1.5].map((z) => ({ x: 0, z, radius: 0.5 })),
    },
  });
  const wall: ISectionCut = {
    group: G.Upper,
    section: S.LEFT_TORSO,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [-6, 0, 0], normal: [-1, 0, 0] },
  };
  const left = rack(-1),
    right = rack(1);
  const cut = (neck: number, other = right) =>
    underNeckPlate(
      {
        ...wall,
        section: S.HEAD,
        plane: { point: [0, 0, neck], normal: [0, 0, 1] },
      },
      wall,
      [left, other],
      3,
    );
  expect(cut(39)?.plane.point).toEqual([-3, 0, 0]);
  // All wells still clear this plane, but the upper housing would cross it.
  expect(cut(37.5)).toBeUndefined();
  expect(cut(39, { ...right, rear: true })).toBeUndefined();
  expect(cut(39, { ...right, face: left.face })).toBeUndefined();
});

async function bakeneko() {
  const id = 'bakeneko-bkn-1k';
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const rosters = new Map([[id, await readGalleryRoster(id, C.BIPED)]]);
  return selectGalleryPrint(job, recipes, rosters, directory);
}

itWithModels(
  'rejects a blocked or shifted opening and keeps the original coarse measurement',
  async () => {
    const { board, studio } = await bakeneko();
    const pair = pairedRemovals(studio.strip.removals, board.strip.removals);
    const triples = confirmedFlankTriples(board.original, pair);
    expect(triples?.size).toBe(2);
    const [left, right] = [L.LEFT_TORSO, L.RIGHT_TORSO].map(
      (location) => board.strip.removals.find((r) => r.location === location)!,
    );
    expect(left.face?.wells).toBeUndefined();
    expect(right.face?.wells).toHaveLength(3);
    expect(confirmedFlankTriples(board.strip.surfaces, pair)).toBeUndefined();
    // Flatten the floor of the top left well in a copy. The original shell
    // extents, triangle count, contact and matched lip corners are unchanged.
    const lip = pair.get(left)!.face!;
    const top = lip.wells!.find((w) => w.z > 0)!;
    const local = invertFrame(lip.frame);
    const blocked = board.original.map((s) => {
      const p = s.positions.slice();
      for (let i = 0; i < p.length; i += 3) {
        const [x, y, z] = applyFrame(local, [p[i], p[i + 1], p[i + 2]]);
        if (
          Math.hypot(x - top.x, z - top.z) < top.radius &&
          y < -top.radius / 2 &&
          y > -2 * top.radius
        )
          p[i + 1] -= y / lip.frame.forward[1];
      }
      return { ...s, positions: p };
    });
    expect(confirmedFlankTriples(blocked, pair)).toBeUndefined();
    const disagreement = new Map(pair);
    const { face } = right;
    disagreement.delete(right);
    disagreement.set(
      {
        ...right,
        face: {
          ...face!,
          wells: face!.wells!.map((w, i) =>
            i ? w : { ...w, z: w.z - w.radius },
          ),
        },
      },
      pair.get(right)!,
    );
    expect(confirmedFlankTriples(board.original, disagreement)).toBeUndefined();
    const incomplete = new Map(pair);
    incomplete.delete(right);
    expect(confirmedFlankTriples(board.original, incomplete)).toBeUndefined();
  },
  90000,
);

itWithModels(
  'fits both low Bakeneko MML-3 banks at the original mouth centers, pitch and outward yaw',
  async () => {
    const pick = await bakeneko();
    const { geometry } = pick;
    const originals = pick.studio.strip.removals.filter(
      (r) => r.openings === 3,
    );
    expect(originals.map((r) => r.location).sort()).toEqual([
      L.LEFT_TORSO,
      L.RIGHT_TORSO,
    ]);
    let reference: ISeatHardpoint[] | undefined;
    for (const { strip, paired } of [pick.studio, pick.board]) {
      const body = strip.surfaces;
      const initial = refineGalleryCuts(
        body,
        geometry,
        fitGalleryCuts(body, geometry),
      );
      const cuts = registerTorsoCollars(
        body,
        initial,
        paired,
        C.BIPED,
        reference,
      );
      const head = initial.find((c) => c.section === S.HEAD)!;
      expect(cuts.find((c) => c.section === S.HEAD)).toEqual(head);
      const seats = fitGallerySeats(
        body,
        geometry,
        cuts,
        strip.removals,
        reference,
      );
      const fitted = fitPodFaces(body, geometry, cuts, paired, seats);
      for (const root of originals) {
        const seat = fitted.find(
          (s) => s.location === root.location && s.facing === 'front',
        )!;
        const lip = root.face!;
        expect(distance(seatContact(seat), root.center)).toBeLessThan(
          root.width / 8,
        );
        expect(seat.anchor.rest.forward).toEqual(lip.frame.forward);
        expect(seat.podFace?.profile?.wells).toHaveLength(3);
        const pod = seat.podFace!;
        for (const [i, well] of pod.profile!.wells!.entries()) {
          const { x, z, radius } = lip.wells![i];
          const mounted = applyFrame(seat.anchor.rest, [
            well.x,
            pod.front,
            well.z,
          ]);
          expect(
            distance(mounted, applyFrame(lip.frame, [x, 0, z])),
          ).toBeLessThan(1e-5);
          expect(well.radius * seat.anchor.rest.scale).toBeCloseTo(radius, 5);
        }
        const pieces = cuts.filter((c) => c.section === seat.section);
        expect(pieces).toHaveLength(2);
        expect(pieces[0]).toEqual(
          initial.find((c) => c.section === seat.section),
        );
        expect(pieces[1].bounds!.hi[2]).toBeLessThanOrEqual(
          head.plane.point[2],
        );
        expect(pieces[1].bounds!.lo[1]).toBeGreaterThan(0);
        expect(closedCascade(body, cuts, pieces[0], C.BIPED)).toBe(true);
        if (reference)
          expect(
            detailComparison(
              [reference.find((s) => s.id === seat.id)!],
              [seat],
            )[0].issue,
          ).toBeUndefined();
      }
      reference = fitted;
    }
  },
  90000,
);
