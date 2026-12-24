/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { capArcherArms } from '../gallery/archerArmCaps';
import { matchesBarrel } from '../gallery/barrels';
import { galleryCutPlan } from '../gallery/cuts';
import { pairPrint } from '../gallery/pairedPrint';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { completeRemoval, selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { ARCHER, archerId } from './archerBody.test-support';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/archerArmCaps', () => {
  const actual = jest.requireActual<typeof import('../gallery/archerArmCaps')>(
    '../gallery/archerArmCaps',
  );
  return { ...actual, capArcherArms: jest.fn(actual.capArcherArms) };
});

const model = 'archer-primitive';
const variants = ['2d', '2k', '2l', '2r', '2s', '2w'].map(archerId);
const rear = 'strip-unresolved:Center Torso:rear:0/2';
const arms = [
  [L.LEFT_ARM, S.LEFT_FOREARM, 'la-front', -1],
  [L.RIGHT_ARM, S.RIGHT_FOREARM, 'ra-front', 1],
] as const;
async function source() {
  const { job, recipes, directory } = exactGalleryPrint(ARCHER, model);
  const roster = await readGalleryRoster(ARCHER, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[ARCHER, roster]]),
    directory,
  );
  const { status } = print.stock[0];
  const input = {
    studio: print.studio.original,
    board: print.board.original,
    geometry: print.geometry,
    identified: false,
    roster,
    status,
    variants: [status.weapons],
  };
  return { job, recipes, directory, print, input };
}

itWithModels(
  'measures both integral Archer forearm bores without labelling the print or moving either LRM bank',
  async () => {
    const { print, input } = await source();
    expect(print.asset.designId).toBeUndefined();
    expect(completeRemoval(print.score)).toBe(false);
    expect(print.score).toMatchObject({
      identified: false,
      paired: 4,
      requested: 6,
    });
    const prior = pairPrint(input);
    for (const level of LEVELS) {
      const { strip, paired } = print[level];
      expect(strip.warnings).toEqual([rear]);
      expect(strip.removals.filter((r) => r.openings)).toEqual(
        prior[level].strip.removals,
      );
      expect(paired.filter((r) => r.openings)).toEqual(prior[level].paired);
      expect(print[level].cutPlan).toEqual(
        galleryCutPlan(prior[level].strip.surfaces, print.geometry),
      );
      expect(stripMesh(strip.surfaces, G.Upper).shells).toHaveLength(5);
      for (const [location, , , sign] of arms) {
        const root = paired.find((r) => r.location === location)!;
        expect(root.kind).toBe('trim');
        expect(root.stockPiece).toBeUndefined();
        expect(root.capTriangles).toBeGreaterThan(0);
        const { frame, width, height, reach } = root.axis!;
        expect(frame.forward[0]).toBeCloseTo(sign * 0.29289, 4);
        expect(frame.forward[2]).toBeCloseTo(-0.2077, 4);
        expect(frame.up[0] * sign).toBeCloseTo(0.028, 2);
        expect(frame.origin[0]).toBeCloseTo(sign * 20.574, 2);
        expect(frame.origin[1]).toBeCloseTo(sign < 0 ? 9.73529 : 9.74637, 3);
        expect(frame.origin[2]).toBeCloseTo(26.309, 2);
        expect(width).toBeCloseTo(1.9984, 3);
        expect(height).toBeCloseTo(2.46026, 3);
        expect(reach).toBeCloseTo(2.534, 3);
      }
    }
  },
  90000,
);

itWithModels(
  'retains the unresolved arm evidence if one Archer rim is lost or the requested pair changes',
  async () => {
    const { input } = await source();
    for (const level of LEVELS) {
      let count = 0;
      const damaged = input[level].map((surface) => {
        if (surface.group !== G.Upper) return surface;
        const positions = surface.positions.slice();
        for (let i = 0; i < positions.length; i += 3)
          if (
            positions[i] < -20.9 &&
            positions[i + 1] > 9.2 &&
            positions[i + 2] < 27.55
          ) {
            positions[i + 1] -= 0.3;
            count++;
          }
        return { ...surface, positions };
      });
      expect(count).toBeGreaterThan(0);
      const scenario = { ...input, [level]: damaged };
      const before = pairPrint(scenario),
        after = pairPrint({ ...scenario, stockId: ARCHER });
      for (const side of LEVELS) {
        expect(after[side].strip.warnings).toEqual(before[side].strip.warnings);
        expect(after[side].paired).toEqual(before[side].paired);
        expect(surfaceDigest(after[side].strip.surfaces)).toBe(
          surfaceDigest(before[side].strip.surfaces),
        );
      }
    }
    const weapons = input.status.weapons.map((w) =>
      w.location === L.LEFT_ARM ? { ...w, isRearMounted: true } : w,
    );
    const other = pairPrint({
      ...input,
      stockId: ARCHER,
      status: { ...input.status, weapons },
    });
    expect(other.studio.paired.some((r) => r.location === L.RIGHT_ARM)).toBe(
      false,
    );
  },
  90000,
);

itWithModels(
  'stops when a confirmed Archer arm cannot be capped on either mesh',
  async () => {
    const { input } = await source();
    const caps = jest.mocked(capArcherArms);
    const real = jest.requireActual<typeof import('../gallery/archerArmCaps')>(
      '../gallery/archerArmCaps',
    ).capArcherArms;
    const stock = { ...input, stockId: ARCHER };
    // No known damage passes the strip and then fails the cap, so stub it.
    // The studio mesh is capped first, then the board mesh.
    caps.mockClear();
    caps.mockReturnValueOnce(undefined);
    expect(() => pairPrint(stock)).toThrow('Archer arm caps');
    expect(caps).toHaveBeenCalledTimes(1);
    caps.mockClear();
    caps.mockImplementationOnce(real).mockReturnValueOnce(undefined);
    expect(() => pairPrint(stock)).toThrow('Archer arm caps');
    expect(caps).toHaveBeenCalledTimes(2);
  },
  90000,
);

itWithModels(
  'keeps all six classic Archer fits clear and drops only the attached forearm hardware',
  async () => {
    const { print, job, recipes, directory, input } = await source();
    const narrowed = {
      ...job,
      body: {
        ...job.body,
        variantIds: job.body.variantIds.filter((v) => variants.includes(v)),
      },
    };
    expect(narrowed.body.variantIds).toHaveLength(6);
    const { record } = await prepareBody(narrowed, recipes, directory, false);
    expect(record.approved).toBe(false);
    await expectListedGaps(record);
    expect(record.variants).toHaveLength(6);
    expect(record.variants.filter((v) => v.clear)).toHaveLength(
      6 - listedVariants(record).length,
    );
    expect(record.checks).toMatchObject({
      removals: false,
      sections: true,
      custom: true,
      registration: true,
      paired: 4,
      requested: 6,
    });
    for (const level of LEVELS) {
      const { table, stockPlacements, sectionIssues } = record.levels[level];
      expect(sectionIssues).toEqual([]);
      const source = print[level];
      const bodySurfaces = source.strip.surfaces;
      expect(surfaceDigest(bodySurfaces)).toBe(
        record.levels[level].surfaceHash,
      );
      const request = {
        tonnage: job.body.tonnage,
        assetId: model,
        level,
        table,
        bodySurfaces,
        loadout: input.roster.loadout,
      };
      for (const [location, section, key] of arms) {
        const seat = table.hardpoints.find((s) => s.id === key)!;
        const root = source.paired.find((r) => r.location === location)!;
        expect(seat.section).toBe(section);
        // The forward-facing saddle keeps the measured wrist and muzzle reach.
        const original = seat.moved!.was as ISeatHardpoint;
        expect(matchesBarrel(original, root.axis!)).toBe(true);
        expect(seat.muzzle).toBeCloseTo(
          original.anchor.rest.scale * original.barrelFit!.front,
          5,
        );
        const end = applyFrame(original.anchor.rest, [
          0,
          original.barrelFit!.front,
          0,
        ]);
        expect(end[2]).toBeCloseTo(root.axis!.frame.origin[2], 5);
        const lost = assembleCustomMount({
          ...request,
          omittedSections: sectionSubtree(section, C.BIPED),
        });
        expect(lost.placements).toEqual(
          stockPlacements.filter((p) => p.hardpointId !== key),
        );
      }
    }
  },
  120000,
);
