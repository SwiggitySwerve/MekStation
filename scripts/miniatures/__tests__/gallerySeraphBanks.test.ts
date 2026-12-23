/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { confirmedPitchedBanks } from '../gallery/pitchedBanks';
import { prepareBody } from '../gallery/prepare';
import { printedInsert } from '../gallery/printedInsert';
import { detailComparison, pairedRemovals } from '../gallery/registration';
import { verifyGalleryResult } from '../gallery/results';
import { stripMesh } from '../gallery/stripMesh';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 85;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'seraph-c-srp-o-invictus';
const fixture = galleryPrintFixture(id, undefined, id);
itWithModels(
  'keeps both pitched MML banks registered and the custom left launcher above the six-tube bay on both Seraph meshes',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(id, id);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const { record } = result;
    expect(record.modelId).toBe(id);
    const { studio, board } = record.levels;
    expect(board.registrationIssues).toEqual([]);
    expect(
      detailComparison(studio.table.hardpoints, board.table.hardpoints).filter(
        (d) => d.issue,
      ),
    ).toEqual([]);
    const print = await fixture();
    for (const level of ['studio', 'board'] as const) {
      const {
        table,
        customLoadout,
        stockPlacements,
        customIssues,
        probeIssues,
        sectionIssues,
      } = record.levels[level];
      expect([...sectionIssues, ...customIssues, ...probeIssues]).toEqual([]);
      const request = {
        tonnage: TONNAGE,
        table,
        loadout: customLoadout,
        assetId: id,
        level,
        bodySurfaces: print[level].strip.surfaces,
      };
      const custom = assembleCustomMount(request);
      const damaged = assembleCustomMount({
        ...request,
        omittedSections: sectionSubtree(S.LEFT_TORSO, table.configuration),
      });
      for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const sockets = table.hardpoints.filter(
          (s) => s.location === location && s.podFace,
        );
        const bank = sockets.find(
          (s) => s.podFace!.profile?.wells?.length === 5,
        )!;
        expect(bank.anchor.rest.forward[2]).toBeGreaterThan(0.3);
        expect(bank.anchor.rest.origin[2]).toBeGreaterThan(38);
        expect(
          stockPlacements.find((p) => p.hardpointId === bank.id)?.instanceId,
        ).toContain('mml-5');
        expect(custom.placements.some((p) => p.hardpointId === bank.id)).toBe(
          true,
        );
        expect(damaged.placements.some((p) => p.hardpointId === bank.id)).toBe(
          location === L.RIGHT_TORSO,
        );
        if (location === L.LEFT_TORSO) {
          const lower = sockets.find(
            (s) => s.podFace!.profile?.wells?.length === 6,
          )!;
          expect(
            stockPlacements.find((p) => p.hardpointId === lower.id)?.instanceId,
          ).toContain('streak-srm-6');
          expect(
            custom.placements.some((p) => p.hardpointId === lower.id),
          ).toBe(false);
        }
      }
    }
  },
  180000,
);

itWithModels(
  'rejects both upper banks when one board bore is filled inside the same printed rim',
  async () => {
    const { studio, board } = await fixture();
    const pairs = pairedRemovals(studio.strip.removals, board.strip.removals);
    const coarse = board.strip.removals.find(
      (r) => r.openings === 5 && r.location === L.LEFT_TORSO,
    )!;
    const lip = pairs.get(coarse)!.face!;
    const well = lip.wells!.find((w) => Math.abs(w.z) < w.radius)!;
    expect(
      confirmedPitchedBanks(studio.original, board.original, pairs)?.size,
    ).toBe(2);
    const inv = invertFrame(lip.frame);
    const blocked = board.original.map((s) => {
      const positions = s.positions.slice();
      for (let j = 0; j < positions.length; j += 3) {
        const [x, y, z] = applyFrame(inv, [
          positions[j],
          positions[j + 1],
          positions[j + 2],
        ]);
        if (
          y < 0 &&
          y > -2 * well.radius &&
          Math.hypot(x - well.x, z - well.z) < well.radius
        )
          positions.set(applyFrame(lip.frame, [x, 0, z]), j);
      }
      return { ...s, positions };
    });
    expect(
      printedInsert(stripMesh(blocked, G.Upper), coarse, lip)?.open(well),
    ).toBe(false);
    expect(
      confirmedPitchedBanks(studio.original, blocked, pairs),
    ).toBeUndefined();
  },
  90000,
);
