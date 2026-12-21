/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  needsEmptyCover,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitAssassinPods, pairedAssassinPods } from '../gallery/assassinPods';
import { readGalleryRoster } from '../gallery/rosters';
import { makeSeat } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const model = 'assassin-asn-21';

async function read() {
  const { job, recipes, directory } = exactGalleryPrint(model, model);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  return selectGalleryPrint(job, recipes, rosters, directory);
}

const dot = (a: readonly number[], b: readonly number[]) =>
  a.reduce((s, v, i) => s + v * b[i], 0);

// The generic search put these seats above the right pod and on the left
// shoulder, away from both artist launchers.
const misplaced = [
  { location: L.RIGHT_TORSO, section: S.RIGHT_TORSO, at: [6.45, 8.85, 40.35] },
  { location: L.LEFT_TORSO, section: S.LEFT_TORSO, at: [-8.55, 1.53, 42.15] },
  { location: L.RIGHT_ARM, section: S.RIGHT_FOREARM, at: [8.16, 22.93, 34.29] },
] as const;

itWithModels(
  'seats both launchers in the artist pods of ' + model,
  async () => {
    const print = await read();
    expect(print.asset.id).toBe(model);
    const pods = pairedAssassinPods(print)!;
    expect(pods).toBeDefined();
    expect(pods.map((p) => [p.location, p.wells.length])).toEqual([
      [L.LEFT_TORSO, 2],
      [L.RIGHT_TORSO, 5],
    ]);
    const [left, right] = pods;
    // Bore mouths measured on the studio mesh (renders-before/assassin-*pod).
    expect(right.center[0]).toBeGreaterThan(5);
    expect(right.center[0]).toBeLessThan(7.5);
    expect(left.center[0]).toBeGreaterThan(-6.5);
    expect(left.center[0]).toBeLessThan(-4);
    for (const pod of pods) {
      expect(pod.center[2]).toBeGreaterThan(34);
      expect(pod.center[2]).toBeLessThan(37.5);
      // The torso is turned toward its left; both faces share that turn.
      expect(dot(pod.forward, [-0.31, 0.95, -0.1])).toBeGreaterThan(0.995);
      expect(Math.abs(dot(pod.forward, pod.up))).toBeLessThan(1e-9);
      expect(pod.width).toBeGreaterThan(2.2);
      expect(pod.width).toBeLessThan(3.4);
      expect(pod.height).toBeGreaterThan(2.8);
      expect(pod.height).toBeLessThan(4.2);
      expect(pod.rim).toBeGreaterThan(0);
      expect(pod.depth).toBeGreaterThan(0.2);
      for (const w of pod.wells) {
        expect(Math.abs(w.x) + w.radius).toBeLessThan(pod.width / 2);
        expect(Math.abs(w.z) + w.radius).toBeLessThan(pod.height / 2);
      }
    }
    expect(dot(left.forward, right.forward)).toBeGreaterThan(0.999);

    const seats = misplaced.map(({ location, section, at }) =>
      makeSeat(
        {
          sample: {
            location,
            section,
            group: G.Upper,
            at,
            pixel: 0,
            incidence: 1,
          },
          score: 0,
          forward: [0, 1, 0],
          up: [0, 0, 1],
          scale: 2,
        },
        undefined,
      ),
    );
    const fitted = fitAssassinPods(seats, pods);
    expect(fitted[2]).toBe(seats[2]);
    for (const [i, pod] of [right, left].entries()) {
      const seat = fitted[i];
      expect(seat).not.toBe(seats[i]);
      const { rest } = seat.anchor;
      expect(rest.forward).toEqual(pod.forward);
      expect(rest.up).toEqual(pod.up);
      // The plate rests on the pod's rim and covers its whole face.
      const contact = applyFrame(rest, [0, HEEL_INSET, 0]);
      const offset = contact.map((v, k) => v - pod.center[k]);
      expect(Math.hypot(...offset)).toBeLessThan(1e-9);
      // Just inside the rim, so no plate wall coincides with the casing.
      for (const [size, measured] of [
        [seat.podFace!.width, pod.width],
        [seat.podFace!.height, pod.height],
      ]) {
        expect(size * rest.scale).toBeLessThan(measured);
        expect(size * rest.scale).toBeGreaterThan(0.9 * measured);
      }
      expect(seat.podFace!.profile!.wells).toHaveLength(pod.wells.length);
      // A variant without this launcher closes the pod with a cover.
      expect(needsEmptyCover(seat)).toBe(true);
    }
    expect(fitAssassinPods(fitted, pods)).toBe(fitted);
    expect(fitAssassinPods(seats, undefined)).toBe(seats);
    expect(pairedAssassinPods({ ...print, stockId: 'assassin-asn-23' })).toBe(
      undefined,
    );
  },
  120000,
);
