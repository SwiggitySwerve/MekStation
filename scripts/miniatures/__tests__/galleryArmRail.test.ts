/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { measureLevel } from '../gallery/measure';
import { seatContact } from '../gallery/seats';
import { stripMesh } from '../gallery/stripMesh';
import { fragmentTree } from '../gallery/stripShellGeometry';
import { crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 25;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const referenceId = 'crimson-hawk-unknown';
const hawk = galleryPrintFixture(referenceId);

itWithModels(
  'aims the Crimson Hawk forearm laser along the lowered outer rail and retains it through hand loss',
  async () => {
    const { job } = exactGalleryPrint(referenceId);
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
      for (const style of [
        'laser.er.s2',
        'laser.heavy.s3',
        'flamer.s1',
        'missile.mrm.s3.r40',
        'missile.lrm.s3.r20',
      ] as const) {
        const gun = meshTree(
          seatHardware(arm, [style], level, SIZING).weapons[0],
        );
        expect(crosses(gun, fragmentTree(mesh, rail))).toBe(true);
        expect(crosses(gun, fragmentTree(mesh, hand))).toBe(false);
      }
      for (const section of [
        S.RIGHT_HAND,
        S.RIGHT_FOREARM,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(section, geometry.configuration);
        const { placements } = assembleCustomMount({
          tonnage: TONNAGE,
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
      expect(stockIssues).toEqual(stock.map(() => []));
      expect(record.sectionIssues).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      expect(record.probeIssues).toEqual([]);
      reference = table.hardpoints;
    }
  },
  90000,
);
