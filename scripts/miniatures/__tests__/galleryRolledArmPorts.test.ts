/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  effectiveSection,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { dervishHipArmour } from '../gallery/dervishHipArmour';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { crosses, meshTree } from '../mounts/checks';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'separates Dervish wrist weapons and fits the torso launchers to their sloped doors without claiming a printed rack removal',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['dervish-dv-6m']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('dervish-dv-6m');
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 4,
      requested: 6,
      removals: false,
      registration: true,
      sections: true,
      custom: true,
    });
    expect(record.variants).toHaveLength(12);
    await expectListedGaps(record);
    // A gun without a place is the only fault a variant may have.
    expect(
      record.variants
        .flatMap((v) => [...v.board, ...v.studio])
        .filter((issue) => !issue.startsWith('missing:')),
    ).toEqual([]);
    // The mech's tonnage sets every gun's size.
    const { tonnage } = job.body;
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    const loadout = rosters.get('dervish-dv-6m')!.loadout;
    for (const level of LEVELS) {
      const { table, stockPlacements, surfaceHash } = record.levels[level];
      // The body that ships: the strip with the hip armour on the legs.
      const bodySurfaces = dervishHipArmour(
        record.modelId,
        level,
        pick[level].strip.surfaces,
        table.sectionCuts!,
      );
      expect(surfaceDigest(bodySurfaces)).toBe(surfaceHash);
      const intact = meshTree(bodySurfaces);
      const cuts = new Map<S, ReturnType<typeof meshTree>>();
      const cut = (section: S) => {
        const prior = cuts.get(section);
        if (prior) return prior;
        const mesh = meshTree(
          segmentBodySurfaces(
            bodySurfaces,
            sectionSubtree(section, C.BIPED),
            table.sectionCuts!,
          ).surfaces,
        );
        cuts.set(section, mesh);
        return mesh;
      };
      expect(new Set(stockPlacements.map((p) => p.hardpointId)).size).toBe(6);
      expect(pick[level].strip.warnings).toEqual([
        'strip-launcher:Left Torso:front:0/1',
        'strip-launcher:Right Torso:front:0/1',
      ]);
      for (const [sign, arm, limb, torso, side] of [
        [-1, L.LEFT_ARM, S.LEFT_FOREARM, L.LEFT_TORSO, S.LEFT_TORSO],
        [1, L.RIGHT_ARM, S.RIGHT_FOREARM, L.RIGHT_TORSO, S.RIGHT_TORSO],
      ] as const) {
        const bank = table.hardpoints.find(
          (s) => s.location === torso && s.anchor.rest.forward[1] > 0,
        )!;
        expect(bank.podFace).toBeDefined();
        expect(bank.podFace!.profile).toBeUndefined();
        expect(bank.section).toBe(side);
        const { scale, forward } = bank.anchor.rest;
        const at = seatContact(bank);
        expect(at[0] * sign).toBeCloseTo(4.8, 1);
        expect(at[1]).toBeCloseTo(6.86, 1);
        expect(at[2]).toBeCloseTo(36.63, 1);
        expect(forward[2]).toBeCloseTo(0.173, 2);
        expect(bank.podFace!.width * scale).toBeCloseTo(2.98, 1);
        expect(bank.podFace!.height * scale).toBeCloseTo(7.35, 1);
        expect(bank.emptyCover!.depth * scale).toBeGreaterThan(1.4);
        expect(bank.emptyCover!.depth * scale).toBeLessThan(2);
        const style = stockPlacements.find(
          (p) => p.hardpointId === bank.id,
        )!.style;
        expect(style).toBe('missile.lrm.s2.r10');
        const rack = meshTree(
          seatHardware(bank, [style], level, { tonnage }).weapons[0],
        );
        const fullArm = effectiveSection(undefined, arm)!;
        const opposite = side === S.LEFT_TORSO ? S.RIGHT_TORSO : S.LEFT_TORSO;
        expect(crosses(rack, intact)).toBe(true);
        expect(crosses(rack, cut(side))).toBe(false);
        expect(crosses(rack, cut(opposite))).toBe(true);
        expect(crosses(rack, cut(limb))).toBe(true);
        expect(crosses(rack, cut(fullArm))).toBe(true);
        const arms = table.hardpoints.filter(
          (s) => s.location === arm && !s.extraPoint,
        );
        expect(arms).toHaveLength(2);
        const lens = arms.find((s) => s.barrelFit)!;
        const pod = arms.find((s) => s.podFace)!;
        for (const seat of [lens, pod]) {
          expect(seat.section).toBe(limb);
          const { forward, up } = seat.anchor.rest;
          expect(forward[0] * sign).toBeCloseTo(0.0883, 3);
          expect(forward[1]).toBeCloseTo(0.9835, 3);
          expect(forward[2]).toBeCloseTo(-0.1581, 3);
          expect(up[0] * sign).toBeCloseTo(-0.3305, 2);
        }
        expect(
          stockPlacements.find((p) => p.hardpointId === lens.id)?.style,
        ).toBe('laser.s2');
        expect(
          stockPlacements.find((p) => p.hardpointId === pod.id)?.style,
        ).toBe('missile.srm.s1.r2');
        const tip = applyFrame(lens.anchor.rest, [0, lens.barrelFit!.front, 0]);
        expect(tip[0] * sign).toBeCloseTo(18.457, 2);
        expect(tip[1]).toBeCloseTo(1.49, 2);
        expect(tip[2]).toBeCloseTo(33.017, 2);
        const profile = pod.podFace!.profile!;
        expect(profile.wells).toHaveLength(2);
        const mouths = profile
          .wells!.map((w) =>
            applyFrame(pod.anchor.rest, [w.x, pod.podFace!.front, w.z]),
          )
          .sort((a, b) => b[2] - a[2]);
        expect(mouths[0][0] * sign).toBeCloseTo(14.913, 1);
        expect(mouths[0][2]).toBeCloseTo(32.25, 1);
        expect(mouths[1][0] * sign).toBeCloseTo(15.751, 1);
        expect(mouths[1][2]).toBeCloseTo(29.9, 1);
        for (const w of profile.wells!)
          expect(w.radius * pod.anchor.rest.scale).toBeCloseTo(1.05, 2);
        for (const section of [limb, fullArm, side]) {
          const omittedSections = sectionSubtree(section, C.BIPED);
          const damaged = assembleCustomMount({
            tonnage,
            assetId: record.modelId,
            level,
            table,
            bodySurfaces,
            loadout,
            omittedSections,
          });
          expect(damaged.placements).toEqual(
            stockPlacements.filter((p) => !omittedSections.includes(p.section)),
          );
        }
      }
    }
  },
  120000,
);
