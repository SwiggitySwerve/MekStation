/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { selectsExactly } from '../gallery/cutsShell';
import { prepareBody } from '../gallery/prepare';
import { stripMesh } from '../gallery/stripMesh';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';
import { meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 80;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'neanderthal-ntl-ug';
const read = galleryPrintFixture(ref);

itWithModels(
  'takes the complete curled fist including the separate thumb without cutting the wrist or laser socket',
  async () => {
    const print = await read();
    for (const level of LEVELS) {
      const { strip, cutPlan } = print[level];
      const body = strip.surfaces;
      const mesh = stripMesh(body, G.Upper);
      // Independently measured volume of the thirty finger shells and palm.
      const fist = mesh.shells.filter(
        (s) => s.hi[0] < -12 && s.lo[1] > 10 && s.hi[2] < 27,
      );
      expect(fist).toHaveLength(31);
      const hand = cutPlan!.refined.find((c) => c.section === S.LEFT_HAND)!;
      expect(selectsExactly(body, mesh, hand, fist)).toBe(true);
      const damage = segmentBodySurfaces(body, [S.LEFT_HAND], cutPlan!.refined);
      expect(damage.removedTriangles).toBe(
        fist.reduce((n, s) => n + s.triangles.length, 0),
      );
      expect(damage.capTriangles).toBe(0);
      // The forearm, socket and wrist ball leave as a group. Its upper
      // edge overlaps a separate bearing that must stay with the elbow.
      const distal = mesh.shells.filter(
        (s) => s.hi[0] < -12 && s.lo[2] < 28 && s.hi[2] < 33,
      );
      expect(distal).toHaveLength(34);
      const arm = cutPlan!.refined.find((c) => c.section === S.LEFT_FOREARM)!;
      expect(selectsExactly(body, mesh, arm, distal)).toBe(true);
    }
  },
  120000,
);

itWithModels(
  'keeps the underslung laser until forearm loss and preserves the opposite hatchet through every left-arm cascade',
  async () => {
    const print = await read();
    const { job, recipes, directory } = exactGalleryPrint(ref);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.checks.geometry).toBe(true);
    const loadout = print.stock.find((s) => s.id === ref)!.roster.loadout;
    for (const level of LEVELS) {
      const { table, stockPlacements, surfaceHash } = record.levels[level];
      const body = print[level].strip.surfaces;
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const input = {
        tonnage: TONNAGE,
        bodySurfaces: body,
        table,
        assetId: ref,
        level,
        loadout,
      };
      expect(assembleCustomMount(input).placements).toEqual(stockPlacements);
      expect(
        stockPlacements.find((p) => p.hardpointId === 'la-front')?.section,
      ).toBe(S.LEFT_FOREARM);
      const axe = meshTree(print[level].heldTool!.tool);
      const cuts = table.sectionCuts!;
      for (const section of [
        S.LEFT_HAND,
        S.LEFT_FOREARM,
        S.LEFT_UPPER_ARM,
        S.LEFT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(section, table.configuration);
        const damage = segmentBodySurfaces(body, omittedSections, cuts);
        const { placements } = assembleCustomMount({
          ...input,
          omittedSections,
        });
        expect(placements.some((p) => p.hardpointId === 'la-front')).toBe(
          section === S.LEFT_HAND,
        );
        expect(attached(axe, G.Upper, damage.surfaces)).toBe(true);
        expect(
          countOpenSeams(
            body,
            damage.surfaces,
            cuts.filter((c) => omittedSections.includes(c.section)),
          ),
        ).toBe(0);
      }
    }
  },
  180000,
);
