/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { selectedShells } from '../gallery/cutsShell';
import { measureLevel } from '../gallery/measure';
import { pairPrint } from '../gallery/pairedPrint';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'bakeneko-bkn-1k';
const source = galleryPrintFixture(id);
itWithModels(
  'replaces the Bakeneko PPC below the fist at the artist pitch and depth',
  async () => {
    const { job } = exactGalleryPrint(id);
    const print = await source();
    const { score, asset, geometry, stockId, stock } = print;
    expect(score).toMatchObject({ paired: 4, requested: 5 });
    const loadouts = stock.map((v) => v.roster.loadout);
    for (const detail of [MountLevel.Studio, MountLevel.Board]) {
      const {
        record: level,
        surfaces,
        stockIssues,
      } = await measureLevel(
        { asset, body: job.body, geometry, stockId, loadouts, views: false },
        detail,
        print[detail],
      );
      expect(stockIssues).toEqual([[]]);
      expect(level.registrationIssues).toEqual([]);
      expect(level.customIssues).toEqual([]);
      expect(level.sectionIssues).toEqual([]);
      expect(level.warnings).toEqual(['strip-unresolved:Head:front:0/1']);
      expect(level.removals.filter((r) => r.openings === 3)).toHaveLength(2);
      const seats = level.table.hardpoints;
      const right = seats.find((s) => s.id === 'ra-front')!;
      expect(right.section).toBe(S.RIGHT_FOREARM);
      expect(right.barrelFit).toBeDefined();
      expect(right.barrelFit!.estimated).toBeUndefined();
      const { forward, scale } = right.anchor.rest;
      expect(forward[0]).toBeCloseTo(0.053, 2);
      expect(forward[1]).toBeCloseTo(0.816, 2);
      expect(forward[2]).toBeCloseTo(-0.576, 2);
      const at = applyFrame(right.anchor.rest, [0, right.barrelFit!.front, 0]);
      expect(
        Math.hypot(at[0] - 15.085, at[1] - 12.694, at[2] - 17.317),
      ).toBeLessThan(0.05);
      expect(right.barrelFit!.width * scale).toBeCloseTo(1.545, 1);
      const left = seats.find((s) => s.id === 'la-front')!;
      expect(left.barrelFit?.estimated).toBeUndefined();
      expect(left.barrelFit!.width * left.anchor.rest.scale).toBeCloseTo(
        1.763,
        2,
      );
      expect(left.anchor.rest.forward[1]).toBeCloseTo(1, 4);
      const mesh = stripMesh(surfaces, G.Upper);
      const cuts = level.table.sectionCuts!;
      const chain = [S.RIGHT_HAND, S.RIGHT_FOREARM, S.RIGHT_UPPER_ARM];
      for (const [index, section] of chain.entries()) {
        const cut = cuts.find((c) => c.section === section)!;
        expect(cut.mode).toBe(SectionCutMode.REMOVE_SHELLS);
        expect(selectedShells(surfaces, mesh, cut)).toHaveLength(
          [11, 16, 18][index],
        );
        const result = assembleCustomMount({
          tonnage: TONNAGE,
          assetId: asset.id,
          bodySurfaces: surfaces,
          level: detail,
          table: level.table,
          loadout: loadouts[0],
          omittedSections: sectionSubtree(section, geometry.configuration),
        });
        expect(result.placements.some((p) => p.hardpointId === right.id)).toBe(
          section === S.RIGHT_HAND,
        );
        expect(result.placements.some((p) => p.hardpointId === left.id)).toBe(
          true,
        );
      }
    }
  },
  120000,
);

itWithModels(
  'does not borrow the downward muzzle from studio when the board arm is missing it',
  async () => {
    const { studio, board, geometry, stock, stockId } = await source();
    const { roster, status } = stock.find((v) => v.id === stockId)!;
    const mesh = stripMesh(board.original, G.Upper);
    const barrels = mesh.shells.filter(
      (s) => s.lo[0] > 13.5 && s.hi[1] > 12.5 && s.lo[2] < 17 && s.hi[2] < 22.3,
    );
    expect(barrels).toHaveLength(1);
    const edit = new StripEdits(mesh);
    expect(edit.remove(barrels[0].triangles)).toBe(true);
    const pair = pairPrint({
      studio: studio.original,
      board: edit.apply(board.original),
      geometry,
      identified: true,
      status,
      roster,
      variants: [status.weapons],
    });
    for (const data of [pair.studio, pair.board]) {
      expect(data.paired.some((r) => r.location === L.RIGHT_ARM)).toBe(false);
      expect(data.strip.warnings).toContain(
        'strip-unresolved:Right Arm:front:0/1',
      );
      expect(data.paired.filter((r) => r.openings === 3)).toHaveLength(2);
    }
  },
  90000,
);
