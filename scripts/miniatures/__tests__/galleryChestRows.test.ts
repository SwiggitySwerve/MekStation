/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedChestRows, registerChestRows } from '../gallery/chestRows';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { meshTree } from '../mounts/checks';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'shiro-sh-1v';
const pick = galleryPrintFixture(id);

// A blade can clip an outer tube without crossing its center ray. Check
// every face and its edges within the swept radius of this opening.
function blocksTube(
  tree: ReturnType<typeof meshTree>,
  axis: Ray,
  radius: number,
): boolean {
  if (!axis.intersectsBox(tree.box.clone().expandByScalar(radius)))
    return false;
  if (!tree.items)
    return (
      blocksTube(tree.l!, axis, radius) || blocksTube(tree.r!, axis, radius)
    );
  return tree.items.some(
    ({ pts: [a, b, c] }) =>
      !!axis.intersectTriangle(a, b, c, false, new Vector3()) ||
      axis.distanceSqToSegment(a, b) <= radius * radius ||
      axis.distanceSqToSegment(b, c) <= radius * radius ||
      axis.distanceSqToSegment(c, a) <= radius * radius,
  );
}

itWithModels(
  'removes both mirrored pairs of Shiro launchers, including the two beside the bearing',
  async () => {
    const print = await pick();
    expect(print.asset.id).toBe('shiro-sh-2p');
    const { asset, stockId, geometry, stock } = print;
    const { body } = readGalleryJobs([id]).jobs[0];
    expect(stock.map((r) => r.id)).toEqual(body.variantIds);
    const loadouts = stock.map((r) => r.roster.loadout);
    const heldInstances = stock.map((r) => r.roster.heldTool);
    let previous: readonly ISeatHardpoint[] | undefined;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { strip, paired } = print[level];
      const { surfaces } = strip;
      const bank = paired.filter((r) => r.openings);
      expect(bank).toHaveLength(4);
      const bare = stripMesh(surfaces, G.Upper);
      const { record, stockIssues } = await measureLevel(
        {
          asset,
          geometry,
          stockId,
          loadouts,
          heldInstances,
          body,
          views: false,
        },
        level,
        print[level],
        previous,
      );
      expect(record.surfaceHash).toBe(surfaceDigest(surfaces));
      expect(record.heldTool?.owner).toBe(S.RIGHT_HAND);
      expect(record.heldTool?.lostWith).toContain(S.RIGHT_TORSO);
      const sword = meshTree(print[level].heldTool!.tool);
      expect(sword.box.isEmpty()).toBe(false);
      expect([
        ...record.issues,
        ...record.registrationIssues,
        ...record.customIssues,
        ...record.probeIssues,
        ...record.sectionIssues,
        ...stockIssues.flat(),
      ]).toEqual([]);
      const { hardpoints, sectionCuts: cuts = [] } = record.table;
      previous = hardpoints;
      const blocked = [...paired, { ...paired[0], location: L.CENTER_TORSO }];
      expect(
        registerChestRows(
          surfaces,
          cuts,
          blocked,
          geometry.configuration,
          cuts.find((c) => c.section === S.HEAD)!,
        ),
      ).toBe(cuts);
      expect(strip.warnings.filter((w) => w.includes('Torso'))).toEqual([]);
      for (const [sign, location, section] of [
        [-1, L.LEFT_TORSO, S.LEFT_TORSO],
        [1, L.RIGHT_TORSO, S.RIGHT_TORSO],
      ] as const) {
        const omit = sectionSubtree(section, print.geometry.configuration);
        const loss = segmentBodySurfaces(surfaces, omit, cuts);
        const gone = stripMesh(loss.surfaces, G.Upper);
        const seats = hardpoints.filter(
          (s) => s.section === section && s.podFace,
        );
        expect(seats).toHaveLength(2);
        expect(
          record.stockPlacements
            .filter((p) => p.section === section)
            .map((p) => p.hardpointId)
            .sort(),
        ).toEqual(seats.map((s) => s.id).sort());
        expect(
          countOpenSeams(
            surfaces,
            loss.surfaces,
            cuts.filter((c) => omit.includes(c.section)),
          ),
        ).toBe(0);
        for (const [x, z] of [
          [6.26, 34.22],
          [2.85, 29.67],
        ]) {
          const root = bank.find(
            (r) => r.location === location && Math.abs(r.center[2] - z) < 0.06,
          );
          expect(root?.openings).toBe(10);
          expect(root?.face?.wells).toHaveLength(10);
          expect(root!.face!.frame.forward[1]).toBeGreaterThan(0.999);
          const seat = seats.find(
            (s) => Math.abs(s.anchor.rest.origin[2] - z) < 0.2,
          )!;
          const face = root!.face!;
          const pod = seat.podFace!;
          expect(pod.profile?.wells).toHaveLength(10);
          const { forward, scale } = seat.anchor.rest;
          for (const [i, well] of face.wells!.entries()) {
            const other = pod.profile!.wells![i];
            const source = applyFrame(face.frame, [well.x, 0, well.z]);
            const target = applyFrame(seat.anchor.rest, [
              other.x,
              pod.front,
              other.z,
            ]);
            target.forEach((n, k) => expect(n).toBeCloseTo(source[k], 5));
            const axis = new Ray(
              new Vector3(...target),
              new Vector3(...forward),
            );
            expect(blocksTube(sword, axis, other.radius * scale)).toBe(false);
          }
          expect(Math.abs(root!.center[0] - sign * x)).toBeLessThan(0.04);
          expect(frontFace(bare, undefined, sign * x, z, 1).depth).toBeCloseTo(
            4.557,
            2,
          );
          expect(frontFace(gone, undefined, sign * x, z, 1).depth).toBeLessThan(
            4.4,
          );
          expect(frontFace(gone, undefined, -sign * x, z, 1).depth).toBeCloseTo(
            4.557,
            2,
          );
        }
      }
    }
  },
  180000,
);

itWithModels(
  'withholds the extra pair for rear weapons or inconsistent chest depths',
  async () => {
    const print = await pick();
    const { geometry } = print;
    const { status, roster } = print.stock.find((r) => r.id === print.stockId)!;
    const studio = print.studio.original;
    const board = print.board.original;
    const strip = (surfaces: typeof board) =>
      stripGalleryWeapons(surfaces, geometry, roster.loadout);
    const high = strip(studio),
      low = strip(board);
    expect(
      pairedChestRows(studio, board, { high, low }, geometry, status)?.faces
        .size,
    ).toBe(4);
    const weapons = status.weapons.map((w) =>
      w.location === L.RIGHT_TORSO ? { ...w, isRearMounted: true } : w,
    );
    expect(
      pairedChestRows(studio, board, { high, low }, geometry, {
        ...status,
        weapons,
      }),
    ).toBeUndefined();
    // A whole board mesh can provide four valid local measurements yet be
    // shifted by more than a mouth radius relative to the studio plate.
    const shifted = board.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) => (i % 3 === 1 ? v + 0.55 : v)),
    }));
    expect(
      Boolean(
        pairedChestRows(
          studio,
          shifted,
          { high, low: strip(shifted) },
          geometry,
          status,
        ),
      ),
    ).toBe(false);
  },
  60000,
);
