/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import { projectStockSeat } from '../gallery/alignment';
import { armLauncherBlocks } from '../gallery/armLauncherBlocks';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { witnessedShell } from '../gallery/stripShellGeometry';
import { fitVariantArmLaunchers } from '../gallery/variantArmLaunchers';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 90;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
const single = 'viking-vkg-2f';
const carrier = 'viking-vkg-2g';
const paired = 'viking-vkg-3w';
const original = galleryPrintFixture(single, undefined, carrier);

itWithModels(
  'replaces only the 2G sleeves for centered 2F and equal 3W racks on both real meshes',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(single);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record).toMatchObject({
      modelId: carrier,
      stockId: carrier,
      approved: false,
    });
    expect(record.checks).toMatchObject({
      paired: 6,
      requested: 6,
      removals: true,
      geometry: false,
    });
    expect(
      record.variants.filter((v) => v.armLaunchers).map((v) => v.stockId),
    ).toEqual([single, paired]);
    verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
    const source = await original();
    const item = source.stock.find((s) => s.id === paired)!;
    const { status } = item;
    for (const weapons of [
      status.weapons.filter((m) => m.location !== L.RIGHT_ARM),
      status.weapons.map((m) =>
        m.location === L.LEFT_ARM ? { ...m, isRearMounted: true } : m,
      ),
      status.weapons.map((m) =>
        m.location === L.RIGHT_ARM ? { ...m, style: 'laser.s1' as const } : m,
      ),
    ]) {
      expect(
        fitVariantArmLaunchers(
          job.body,
          source,
          { ...item, status: { ...status, weapons } },
          record.levels,
        ),
      ).toBeUndefined();
    }
    for (const level of LEVELS) {
      const fit = record.levels[level];
      const bare = source[level].strip.surfaces;
      expect(surfaceDigest(bare)).toBe(fit.surfaceHash);
      expect(fit.removals).toHaveLength(6);
      const arms = fit.table.hardpoints.filter((s) =>
        isArmLocation(s.location),
      );
      expect(arms).toHaveLength(4);
      expect(arms.every((s) => s.barrelFit)).toBe(true);
      const missing = fit.removals.map((r) =>
        isArmLocation(r.location) ? { ...r, axis: undefined } : r,
      );
      expect(
        armLauncherBlocks(
          source[level].original,
          { ...fit, removals: missing },
          { pair: true, scale: 1.1 },
        ),
      ).toBeUndefined();
      const left = arms
        .filter((s) => s.location === L.LEFT_ARM)
        .map(seatContact)
        .sort((a, b) => a[2] - b[2]);
      const right = seatContact(arms.find((s) => s.location === L.RIGHT_ARM)!);
      for (const id of [single, paired]) {
        const variant = record.variants.find((v) => v.stockId === id)!;
        const alternate = variant.armLaunchers!;
        const proof = alternate[level],
          n = id === single ? 1 : 2;
        // The 2F keeps its arm racks although its leg machine guns and
        // torso racks have no point.
        const gaps =
          id === single
            ? [
                'missing:mount:Left Leg:machine-gun:1',
                'missing:mount:Right Leg:machine-gun:1',
                'missing:mount:Left Torso:lrm-15:0',
                'missing:mount:Right Torso:lrm-15:0',
              ]
            : [];
        expect(variant).toMatchObject({
          clear: !gaps.length,
          studio: gaps,
          board: gaps,
        });
        expect(proof.carrierHash).toBe(fit.surfaceHash);
        expect(proof.sleeves).toHaveLength(5);
        expect(proof.seats).toHaveLength(2 * n);
        expect(proof.seats).toEqual(alternate.studio.seats);
        const mesh = stripMesh(bare, G.Upper),
          edits = new StripEdits(mesh);
        const dropped = proof.sleeves.map(
          (part) => witnessedShell(mesh, part)!,
        );
        expect(edits.remove(dropped.flatMap((shell) => shell.triangles))).toBe(
          true,
        );
        const bodySurfaces = edits.apply(bare);
        expect(surfaceDigest(bodySurfaces)).toBe(proof.bodyHash);
        expect(proof.bodyHash).not.toBe(fit.surfaceHash);
        const table = {
          ...fit.table,
          hardpoints: [
            ...fit.table.hardpoints.filter((s) => !isArmLocation(s.location)),
            ...proof.seats,
          ],
        };
        const { loadout } = await readGalleryRoster(id, record.configuration);
        const input = {
          tonnage: TONNAGE,
          assetId: carrier,
          table,
          loadout,
          level,
          bodySurfaces,
        };
        const assembled = assembleCustomMount(input);
        expect(assembled.placements).toEqual(proof.placements);
        expect(surfaceDigest(assembled.surfaces)).toBe(proof.stockHash);
        expect(proof.losses).toHaveLength(2);
        for (const [i, section] of [
          S.LEFT_UPPER_ARM,
          S.RIGHT_UPPER_ARM,
        ].entries()) {
          const relevant = proof.seats.filter((s) => s.section === section);
          expect(relevant).toHaveLength(n);
          const center = i === 0 ? left[1] : right;
          const stack = relevant.map(seatContact);
          expect(stack.reduce((sum, p) => sum + p[2] / n, 0)).toBeCloseTo(
            center[2] + 0.1,
            1,
          );
          for (const seat of relevant) {
            const contact = seatContact(seat);
            expect(contact[1]).toBeCloseTo(5.32, 1);
            const placements = proof.placements.filter(
              (p) => p.hardpointId === seat.id,
            );
            expect(placements).toHaveLength(1);
            const [mount] = seatHardware(
              seat,
              [placements[0].style],
              level,
              SIZING,
            ).weapons;
            const { extent, orientation } = projectStockSeat(seat, mount);
            expect(
              proof.alignment.find((row) => row.seat === seat.id),
            ).toMatchObject({
              instanceId: placements[0].instanceId,
              ...orientation,
              ...extent,
            });
            expect(orientation.roll).toBeCloseTo(5, 2);
            expect(orientation.pitch).toBeCloseTo(-0.74, 2);
            // The rack has its table size. Depth is measured from the
            // armour contact, ahead of the heel.
            const box = gunExtents(placements[0].style, level, SIZING);
            expect(extent!.width).toBeCloseTo(box.width, 3);
            expect(extent!.depth).toBeCloseTo(
              box.length - HEEL_INSET * seat.anchor.rest.scale,
              3,
            );
          }
          const omittedSections = sectionSubtree(section, record.configuration);
          const damaged = assembleCustomMount({ ...input, omittedSections });
          expect(damaged.placements).toEqual(
            assembled.placements.filter((p) => p.section !== section),
          );
          expect(proof.losses[i]).toEqual({
            section,
            stockHash: surfaceDigest(damaged.surfaces),
          });
        }
        for (const change of [
          { carrierHash: proof.bodyHash },
          { sleeves: proof.sleeves.slice(1) },
          { seats: proof.seats.slice(1) },
          { placements: proof.placements.slice(1) },
          { losses: proof.losses.slice(1) },
          { stockHash: proof.bodyHash },
          { alignment: proof.alignment.map((row) => ({ ...row, roll: 0 })) },
        ]) {
          const variants = record.variants.map((v) =>
            v !== variant
              ? v
              : {
                  ...v,
                  armLaunchers: {
                    ...alternate,
                    [level]: { ...proof, ...change },
                  },
                },
          );
          expect(() =>
            verifyGalleryResult(
              job,
              { ...result, record: { ...record, variants } },
              false,
            ),
          ).toThrow(/arm launcher/i);
        }
      }
    }
    await expectListedGaps(record);
    expect(record.review).toEqual([]);
    expect(result.row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
  },
  120_000,
);
