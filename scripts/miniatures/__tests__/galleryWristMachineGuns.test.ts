/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { armBacking } from '../gallery/armShaft';
import { galleryCutPlan } from '../gallery/cuts';
import { prepareBody } from '../gallery/prepare';
import { stripGalleryWeapons } from '../gallery/strip';
import { countOpenSeams } from '../gallery/verifySeams';
import { pairedWristMachineGuns } from '../gallery/wristMachineGuns';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'thunderbolt-tdr-5s';
const model = 'thunderbolt-primitive';
const read = galleryPrintFixture(id, undefined, model);

itWithModels(
  'cuts both pitched left wrist muzzles without cutting the adjacent fist',
  async () => {
    const print = await read();
    expect(print.score.identified).toBe(false);
    for (const { original, strip, paired } of [print.studio, print.board]) {
      const guns = paired
        .filter((r) => r.location === L.LEFT_ARM)
        .sort((a, b) => b.center[2] - a.center[2]);
      expect(guns).toHaveLength(2);
      for (const [i, gun] of guns.entries()) {
        expect(gun).toMatchObject({ kind: 'trim', rear: false });
        expect(gun.capTriangles).toBeGreaterThan(0);
        const { axis } = gun;
        expect(axis).toBeDefined();
        const frame = axis!.frame;
        const tip = i === 0 ? [-21.46, 16.56, 27.32] : [-22.07, 16.06, 25.35];
        for (const [k, n] of frame.origin.entries())
          expect(Math.abs(n - tip[k])).toBeLessThan(0.15);
        expect(frame.forward[0]).toBeCloseTo(-0.033, 2);
        expect(frame.forward[2]).toBeCloseTo(-0.23, 2);
        expect(frame.up[0]).toBeGreaterThan(0.2);
        expect(frame.up[2]).toBeGreaterThan(0.85);
        expect(axis!.reach).toBeGreaterThan(2.24);
        expect(armBacking(strip.surfaces, axis!)).toBeCloseTo(axis!.reach, 1);
      }
      const lower = (body: typeof original) =>
        surfaceDigest(body.filter((s) => s.group === G.Lower));
      expect(lower(strip.surfaces)).toBe(lower(original));
    }
  },
  60000,
);

itWithModels(
  'uses two independent machine gun sockets and keeps the source unlabelled',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(id, model);
    const { record } = await prepareBody(
      { ...job, body: { ...job.body, variantIds: [id] } },
      recipes,
      directory,
      false,
    );
    expect(record.approved).toBe(false);
    expect(record.review).toContain('strip-unlabeled:' + model);
    expect(record.checks).toMatchObject({
      paired: 8,
      requested: 8,
      sections: true,
      registration: true,
      custom: true,
    });
    for (const row of [record.levels.studio, record.levels.board]) {
      const guns = row.stockPlacements.filter(
        (p) => p.style === 'machine-gun.s1',
      );
      expect(guns).toHaveLength(2);
      expect(new Set(guns.map((g) => g.hardpointId)).size).toBe(2);
      for (const gun of guns) {
        const seat = row.table.hardpoints.find((s) => s.id === gun.hardpointId);
        expect(seat?.location).toBe(L.LEFT_ARM);
        expect(seat?.section).toBe(S.LEFT_FOREARM);
        expect(seat?.moved?.was.barrelFit).toBeDefined();
        expect(seat?.saddle?.center).toEqual([0, expect.any(Number), 0]);
        expect(seat?.anchor.rest.forward[2]).toBeCloseTo(-0.23, 2);
      }
    }
  },
  90000,
);

itWithModels(
  'drops the complete fist at the wrist and keeps the two forearm contacts',
  async () => {
    const print = await read();
    for (const { strip, cutPlan, paired } of [print.studio, print.board]) {
      const { surfaces } = strip;
      const { refined } = cutPlan ?? galleryCutPlan(surfaces, print.geometry);
      // The intact shoulder joint must not follow a seam introduced at the wrist.
      const shoulder = refined.find((c) => c.section === S.LEFT_UPPER_ARM)!;
      expect(shoulder.plane.point[0]).toBeCloseTo(-14.12, 1);
      for (const loss of [
        S.LEFT_HAND,
        S.LEFT_FOREARM,
        S.LEFT_UPPER_ARM,
        S.LEFT_TORSO,
      ]) {
        const omitted = sectionSubtree(loss, print.geometry.configuration);
        const cuts = refined.filter((c) => omitted.includes(c.section));
        const damage = segmentBodySurfaces(surfaces, omitted, cuts);
        expect(countOpenSeams(surfaces, damage.surfaces, cuts)).toBe(0);
        for (const s of damage.surfaces.filter((s) => s.group === G.Upper)) {
          // The bent elbow turns farther inboard than the fingertips.
          if (loss !== S.LEFT_HAND)
            expect(
              s.indices.some(
                (i) =>
                  s.positions[3 * i] < -13.6 && s.positions[3 * i + 2] < 32,
              ),
            ).toBe(false);
          expect(
            s.indices.some(
              (i) =>
                s.positions[3 * i] < -14 &&
                s.positions[3 * i + 1] > 13.3 &&
                s.positions[3 * i + 2] < 32,
            ),
          ).toBe(false);
        }
        for (const { axis } of paired.filter(
          (r) => r.location === L.LEFT_ARM,
        )) {
          const backing = armBacking(damage.surfaces, axis!);
          if (loss === S.LEFT_HAND) expect(backing).toBeCloseTo(axis!.reach, 1);
          else expect(backing).toBeUndefined();
        }
      }
    }
  },
  60000,
);

itWithModels(
  'rejects displaced detail meshes, a rear gun or a missing source gun',
  async () => {
    const print = await read();
    const { geometry } = print;
    const { roster, status } = print.stock.find((row) => row.id === id)!;
    const high = stripGalleryWeapons(
      print.studio.original,
      geometry,
      roster.loadout,
    );
    const low = stripGalleryWeapons(
      print.board.original,
      geometry,
      roster.loadout,
    );
    const { weapons } = status;
    const left = weapons.find((w) => w.location === L.LEFT_ARM)!;
    for (const changed of [
      weapons.filter((w) => w !== left),
      weapons.map((w) => (w === left ? { ...w, isRearMounted: true } : w)),
    ]) {
      expect(
        pairedWristMachineGuns({ high, low }, geometry, {
          ...status,
          weapons: changed,
        }),
      ).toBeUndefined();
    }
    // Leave the opposite arm and its backing unchanged. Only the two
    // board muzzles move beyond the detail-level registration tolerance.
    const shifted = low.surfaces.map((s) => ({
      ...s,
      positions: s.positions.map((n, i) =>
        s.group === G.Upper && i % 3 === 1 && s.positions[i - 1] < -17 && n > 10
          ? n + 0.38
          : n,
      ),
    }));
    expect(
      pairedWristMachineGuns(
        { high, low: { ...low, surfaces: shifted } },
        geometry,
        status,
      ),
    ).toBeUndefined();
  },
  60000,
);
