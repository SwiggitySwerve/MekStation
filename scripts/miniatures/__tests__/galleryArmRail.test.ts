/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunBox } from '@/components/gameplay/miniatureAssets/weaponSize';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { printedPartCheck, shellsWithin } from '../gallery/printedParts';
import { seatContact } from '../gallery/seats';
import { stripMesh } from '../gallery/stripMesh';
import { fragmentTree } from '../gallery/stripShellGeometry';
import { crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const referenceId = 'crimson-hawk-unknown';
const hawk = galleryPrintFixture(referenceId);

itWithModels(
  'aims the Crimson Hawk forearm laser along the lowered outer rail and retains it through hand loss',
  async () => {
    const { job } = exactGalleryPrint(referenceId);
    // The mech's tonnage sets every gun's size.
    const sizing = { tonnage: job.body.tonnage };
    const choice = await hawk();
    expect(choice.score).toMatchObject({
      modelId: 'crimson-hawk-3',
      paired: 1,
      requested: 2,
    });
    const { asset, geometry, stock, stockId } = choice;
    const loadout = stock.find((v) => v.id === stockId)!.roster.loadout;
    expect(stock).toHaveLength(4);
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { record, stockIssues } = await measureLevel(
        {
          body: job.body,
          asset,
          geometry,
          stockId,
          views: false,
          loadouts: stock.map((v) => v.roster.loadout),
        },
        level,
        choice[level],
        reference,
      );
      const { table } = record;
      const { surfaces } = choice[level].strip;
      expect(record.warnings).toContain('strip-unresolved:Right Arm:front:0/1');
      const arm = table.hardpoints.find((s) => s.id === 'ra-front')!;
      const { forward, scale } = arm.anchor.rest;
      // The tangent of the printed side rails has a forward component,
      // but runs almost straight down to a circular inset beside the palm.
      expect(forward[2]).toBeCloseTo(-0.948, 3);
      expect(forward[1]).toBeCloseTo(0.271, 3);
      expect(forward[0]).toBeCloseTo(0.166, 3);
      if (reference)
        expect(forward).toEqual(
          reference.find((s) => s.id === arm.id)!.anchor.rest.forward,
        );
      const [x, y, z] = seatContact(arm);
      expect(x).toBeCloseTo(20.2, 1);
      expect(y).toBeCloseTo(-0.3, 1);
      expect(z).toBeCloseTo(level === MountLevel.Studio ? 18.32 : 18.42, 1);
      expect(arm.barrelFit?.estimated).toBe(true);
      const fit = arm.barrelFit!;
      expect(fit.width * scale).toBeCloseTo(2.232 * Math.SQRT1_2, 2);
      expect(fit.width).toEqual(fit.height);
      const tip = applyFrame(arm.anchor.rest, [0, fit.front, 0]);
      expect(tip[2]).toBeLessThan(z - 1);
      expect((fit.front - HEEL_INSET) * scale).toBeLessThan(2.24);
      const mesh = stripMesh(surfaces, G.Upper);
      const hand = mesh.shells.filter((s) => s.lo[0] > 12 && s.hi[2] < 19.3);
      const rail = mesh.shells.filter(
        (s) => s.lo[0] > 17 && s.lo[2] > 17 && s.hi[2] < 29,
      );
      expect(rail).toHaveLength(2);
      expect(hand.length).toBeGreaterThan(10);
      // A bar of the printed gun's size, from the lens to its tip, lies
      // along the rail and clear of the hand.
      const length = fit.front - HEEL_INSET;
      const bar = new BoxGeometry(fit.width, length, fit.height);
      bar.translate(0, HEEL_INSET + length / 2, 0);
      const points = bar.getAttribute('position');
      const printed = meshTree([
        {
          positions: Array.from({ length: points.count }, (_, i) =>
            applyFrame(arm.anchor.rest, [
              points.getX(i),
              points.getY(i),
              points.getZ(i),
            ]),
          ).flat(),
          indices: bar.getIndex()!.array,
        },
      ]);
      expect(crosses(printed, fragmentTree(mesh, rail))).toBe(true);
      expect(crosses(printed, fragmentTree(mesh, hand))).toBe(false);
      // The fist the check knows is the one the arm rail cuts at the wrist.
      const { bounds } = table.sectionCuts!.find(
        (c) => c.section === S.RIGHT_HAND,
      )!;
      expect(shellsWithin(mesh, bounds!)).toEqual(hand);
      const inHand = printedPartCheck(table.chassisId, surfaces);
      const through = `collision:${arm.id}[0]/printed-hand`;
      const fist = fragmentTree(mesh, hand);
      /** Whether a gun runs through the hand. The check names exactly those. */
      const inFist = (gun: ReturnType<typeof meshTree>) => {
        const into = crosses(gun, fist);
        expect(inHand([{ id: `${arm.id}[0]`, tree: gun }])).toEqual(
          into ? [through] : [],
        );
        return into;
      };
      const drawn = (style: Parameters<typeof gunBox>[0]) =>
        meshTree(seatHardware(arm, [style], level, sizing).weapons[0]);
      expect(inFist(printed)).toBe(false);
      for (const style of [
        'laser.er.s2',
        'laser.heavy.s3',
        'flamer.s1',
        'missile.mrm.s3.r40',
        'missile.lrm.s3.r20',
      ] as const) {
        const gun = drawn(style);
        expect(crosses(gun, fragmentTree(mesh, rail))).toBe(true);
        // Each table size here is wider than the printed gun, and the seat
        // stays on the lens, so the gun reaches into the hand.
        expect(gunBox(style, sizing).width).toBeGreaterThan(fit.width * scale);
        expect(inFist(gun)).toBe(true);
      }
      for (const section of [
        S.RIGHT_HAND,
        S.RIGHT_FOREARM,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(section, geometry.configuration);
        const { placements } = assembleCustomMount({
          ...sizing,
          assetId: asset.id,
          table,
          bodySurfaces: surfaces,
          loadout,
          level,
          omittedSections,
        });
        const has = (id: string) =>
          placements.some((p) => p.hardpointId === id);
        expect(has(arm.id)).toBe(section === S.RIGHT_HAND);
        expect(has('rt-front')).toBe(section !== S.RIGHT_TORSO);
        if (section === S.RIGHT_TORSO) continue;
        const lost = segmentBodySurfaces(
          surfaces,
          omittedSections,
          table.sectionCuts,
        );
        expect(lost.capTriangles).toBe(0);
        const remainder = stripMesh(lost.surfaces, G.Upper);
        const remaining = remainder.shells.filter(
          (s) => s.lo[0] > 17 && s.lo[2] > 17 && s.hi[2] < 29,
        );
        expect(remaining).toHaveLength(section === S.RIGHT_HAND ? 2 : 0);
      }
      // Only one variant wants a second left-arm laser, and has no place for
      // it. Every variant whose right-arm gun runs through the hand says so.
      const found = stock.map((v) => [
        ...(v.id === 'crimson-hawk-4'
          ? ['missing:mount:Left Arm:er-medium-laser:1']
          : []),
        ...v.roster.loadout
          .filter((m) => m.location === L.RIGHT_ARM && weaponModuleStyle(m))
          .flatMap((m) =>
            inFist(drawn(weaponModuleStyle(m)!)) ? [through] : [],
          ),
      ]);
      expect(found.filter((i) => i.includes(through))).toHaveLength(4);
      expect(stockIssues).toEqual(found);
      // The list holds every variant with an issue.
      expect(
        listedVariants({
          modelId: choice.score.modelId,
          variants: stock.map((v) => ({ stockId: v.id })),
        } as Parameters<typeof listedVariants>[0]),
      ).toEqual(
        stock
          .filter((_, i) => found[i].length)
          .map((v) => v.id)
          .sort(),
      );
      expect(record.sectionIssues).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      expect(record.customIssues).toEqual([through]);
      expect(record.probeIssues).toEqual([through]);
      reference = table.hardpoints;
    }
  },
  90000,
);
