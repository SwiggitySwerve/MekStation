/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { printedPart } from '../gallery/printedInsert';
import { seatContact } from '../gallery/seats';
import { pairedStockProfiles } from '../gallery/stockProfiles';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { tableSized } from '../gallery/tableSized';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedBuild } from './listedBuild.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 45;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'preta-c-prt-o-invictus';
const model = 'preta-c-prt-oc-comminus';
const read = galleryPrintFixture(ref, undefined, model);

itWithModels(
  'replays the artist plasma sleeve and keeps a replacement at the same downward, inward angle and depth',
  async () => {
    const print = await read();
    const { job } = exactGalleryPrint(ref, model);
    const { asset, geometry, stock, stockId } = print;
    const loadouts = stock.map((row) => row.roster.loadout);
    const loadout = stock.find((row) => row.id === stockId)!.roster.loadout;
    const replacement = stock.find(
      (row) => row.id === 'preta-c-prt-ob-infernus',
    )!.roster.loadout;
    for (const level of LEVELS) {
      const { original, paired } = print[level];
      const gun = paired.find((r) => r.location === L.RIGHT_ARM)!;
      expect(gun.stockPiece?.style).toBe('ppc.plasma.s2');
      const { record, artistStock, stockIssues, stockBacks, surfaces } =
        await measureLevel(
          { asset, body: job.body, geometry, stockId, loadouts, views: false },
          level,
          print[level],
        );
      await expectListedBuild(
        model,
        TONNAGE,
        stock.map(({ id }) => id),
        { record, stockIssues, stockBacks },
        // The O and U hold the blade of the print, fitted as a tool.
        ['mount:recovered:retractable-blade:Left Arm@4,5,6,7'],
      );
      expect(record.registrationIssues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      const { table } = record;
      const seat = table.hardpoints.find((s) => s.id === 'ra-front')!;
      expect(seat.section).toBe(S.RIGHT_FOREARM);
      expect(seat.barrelFit).toBeDefined();
      expect(seat.barrelFit!.estimated).toBeUndefined();
      const { forward, scale } = seat.anchor.rest;
      expect(forward[0]).toBeCloseTo(-0.12279, 4);
      expect(forward[1]).toBeCloseTo(0.98929, 4);
      expect(forward[2]).toBeCloseTo(-0.07893, 4);
      const tip = applyFrame(seat.anchor.rest, [0, seat.barrelFit!.front, 0]);
      expect(
        Math.hypot(tip[0] - 18.973, tip[1] - 20.058, tip[2] - 28.283),
      ).toBeLessThan(0.02);
      const base = seatContact(seat);
      expect(
        Math.hypot(base[0] - 19.906, base[1] - 12.543, base[2] - 28.882),
      ).toBeLessThan(0.02);
      expect(seat.barrelFit!.width * scale).toBeCloseTo(2.466, 2);
      expect(seat.barrelFit!.height * scale).toBeCloseTo(2.402, 2);
      const source = stripMesh(original, G.Upper),
        shell = printedPart(source, gun)!;
      expect(shell.triangles).toHaveLength(level === 'studio' ? 908 : 104);
      expect(
        witnessedShell(stripMesh(surfaces, G.Upper), shellWitness(shell)),
      ).toBeUndefined();
      const edit = new StripEdits(source);
      expect(edit.remove(shell.triangles)).toBe(true);
      const piece = artistStock!.hardware(
        seat,
        ['ppc.plasma.s2'],
        level,
        SIZING,
      ).weapons[0];
      // The artist's cut-out gun, at its table size.
      const cut = tableSized(
        { surfaces: edit.removed(original) },
        seat,
        'ppc.plasma.s2',
        level,
        { tonnage: TONNAGE, chassisId: table.chassisId },
      );
      expect(surfaceDigest(piece)).toBe(surfaceDigest(cut.surfaces));
      const swapped = artistStock!.hardware(
        seat,
        ['ppc.heavy.s3'],
        level,
        SIZING,
      ).weapons[0];
      expect(surfaceDigest(swapped)).toBe(
        surfaceDigest(
          seatHardware(seat, ['ppc.heavy.s3'], level, SIZING).weapons[0],
        ),
      );
      const local = transformByFrame(swapped, invertFrame(seat.anchor.rest));
      const { lo, hi } = groupBounds(local, G.Upper);
      expect(hi[1]).toBeCloseTo(seat.barrelFit!.front, 4);
      // The replacement keeps the artist's muzzle plane, at the table thickness.
      const box = gunExtents('ppc.heavy.s3', level, SIZING);
      expect(hi[0] - lo[0]).toBeCloseTo(box.width / scale, 4);
      expect(hi[2] - lo[2]).toBeCloseTo(box.height / scale, 4);
      const request = {
        tonnage: TONNAGE,
        assetId: model,
        bodySurfaces: surfaces,
        level,
        table,
        loadout,
      };
      const empty = assembleCustomMount(
        { ...request, loadout: [] },
        artistStock!.hardware,
      );
      expect(empty.placements).toEqual([]);
      expect(surfaceDigest(empty.surfaces)).toBe(surfaceDigest(surfaces));
      for (const section of [
        S.RIGHT_FOREARM,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_TORSO,
        S.LEFT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(section, geometry.configuration);
        for (const mounts of [loadout, replacement]) {
          const loss = assembleCustomMount(
            { ...request, loadout: mounts, omittedSections },
            artistStock!.hardware,
          );
          expect(loss.placements.some((p) => p.hardpointId === seat.id)).toBe(
            section === S.LEFT_TORSO,
          );
        }
      }
    }
  },
  180000,
);

itWithModels(
  'requires both original shells and a corroborating plate for the flared plasma sleeve',
  async () => {
    const { studio, board, geometry, stockId, stock } = await read();
    const { roster, status } = stock.find((row) => row.id === stockId)!;
    const input = {
      studio: studio.original,
      board: board.original,
      geometry,
      status,
      stockId,
    };
    const high = stripGalleryWeapons(input.studio, geometry, roster.loadout);
    const low = stripGalleryWeapons(input.board, geometry, roster.loadout);
    expect(pairedStockProfiles(input, { high, low })).toBeDefined();
    expect(
      pairedStockProfiles({ ...input, board: low.surfaces }, { high, low }),
    ).toBeUndefined();
    const removed = low.removals.find((r) => r.location === L.RIGHT_ARM)!;
    const shifted = {
      ...removed,
      center: [
        removed.center[0],
        removed.center[1] + 0.2,
        removed.center[2],
      ] as const,
      reach: removed.reach! - 0.2,
    };
    const change = {
      ...low,
      removals: low.removals.map((r) => (r === removed ? shifted : r)),
    };
    expect(pairedStockProfiles(input, { high, low: change })).toBeUndefined();
  },
  60000,
);
