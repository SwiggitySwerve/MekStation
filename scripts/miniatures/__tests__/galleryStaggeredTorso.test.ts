/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { distance, fitGallerySeats, seatContact } from '../gallery/seats';
import { recoverShoulderShroud } from '../gallery/shoulderShroud';
import { pairedStaggeredTorso } from '../gallery/staggeredTorso';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { tableSized } from '../gallery/tableSized';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const print = galleryPrintFixture('uraeus-uae-7r');

itWithModels(
  'removes the entire Uraeus cannon shaft and restores its four inserts only with the matching stock casing',
  async () => {
    const p = await print();
    const { body } = readGalleryJobs(['uraeus-uae-7r']).jobs[0];
    const input = {
      asset: p.asset,
      geometry: p.geometry,
      stockId: p.stockId,
      loadouts: p.stock.map((s) => s.roster.loadout),
      heldInstances: p.stock.map((s) => s.roster.heldTool),
      body,
      views: false,
    };
    let reference: Parameters<typeof measureLevel>[3];
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const view = p[level];
      const root = view.paired.find((r) => r.location === L.RIGHT_ARM)!;
      const source = stripMesh(view.original, G.Upper);
      const [x, y, z] = root.center;
      const inserts = source.shells
        .filter(
          (s) =>
            s.lo[1] > y &&
            s.hi[1] < y + root.reach! &&
            s.lo[0] > x - root.width / 2 &&
            s.hi[0] < x + root.width / 2 &&
            s.lo[2] > z - root.height / 2 &&
            s.hi[2] < z + root.height / 2,
        )
        .map(shellWitness);
      expect(inserts).toHaveLength(4);
      const bare = stripMesh(view.strip.surfaces, G.Upper);
      expect(inserts.filter((s) => witnessedShell(bare, s))).toHaveLength(0);
      const { record, artistStock } = await measureLevel(
        input,
        level,
        view,
        reference,
      );
      reference = record.table.hardpoints;
      const seat = reference.find(
        (s) => s.location === L.RIGHT_ARM && s.facing === 'front',
      )!;
      const gun = record.stockPlacements.find(
        (m) => m.hardpointId === seat.id,
      )!;
      expect(seat.barrelFit?.estimated).toBe(true);
      expect(
        record.stockPieces?.some((p) => p.instanceId === gun.instanceId),
      ).toBe(true);
      const restored = artistStock!.hardware(seat, [gun.style], level, SIZING)
        .weapons[0];
      const recovered = recoverShoulderShroud(
        root,
        seat,
        source,
        view.original,
      )!;
      const artist = stripMesh(recovered.surfaces, G.Upper);
      expect(inserts.every((s) => witnessedShell(artist, s))).toBe(true);
      // The restored cannon is that artist cannon at its table size.
      expect(surfaceDigest(restored)).toBe(
        surfaceDigest(
          tableSized(recovered, seat, gun.style, level, {
            tonnage: TONNAGE,
            chassisId: record.table.chassisId,
          }).surfaces,
        ),
      );
      expect(stripMesh(restored, G.Upper).shells).toHaveLength(5);
      expect(
        surfaceDigest(
          artistStock!.hardware(seat, ['machine-gun.s1'], level, SIZING)
            .weapons[0],
        ),
      ).toBe(
        surfaceDigest(
          seatHardware(seat, ['machine-gun.s1'], level, SIZING).weapons[0],
        ),
      );
      const rest = seat.anchor.rest;
      const shifted = {
        ...seat,
        anchor: {
          ...seat.anchor,
          rest: { ...rest, origin: [x + 1, y, z] as const },
        },
      };
      expect(
        recoverShoulderShroud(root, shifted, source, view.original),
      ).toBeUndefined();
      const stock = root.stockPiece!;
      if (!('cut' in stock) || !stock.shroud)
        throw Error('Missing cannon assembly');
      const altered = {
        ...root,
        stockPiece: {
          ...stock,
          shroud: {
            ...stock.shroud,
            inserts: [...inserts.slice(0, 3), inserts[0]],
          },
        },
      };
      expect(
        recoverShoulderShroud(altered, seat, source, view.original),
      ).toBeUndefined();
    }
  },
  90000,
);

itWithModels(
  'keeps the Uraeus roof laser and chest Streak registered after removing the wrist blade',
  async () => {
    const p = await print();
    expect(p.score).toMatchObject({ paired: 4, requested: 4, issues: 0 });
    for (const level of [p.studio, p.board]) {
      const { strip, paired } = level;
      expect(paired).toHaveLength(3);
      expect(level.heldTool?.owner).toBe(S.LEFT_FOREARM);
      const cuts = (level.cutPlan ?? galleryCutPlan(strip.surfaces, p.geometry))
        .refined;
      const seats = fitGallerySeats(
        strip.surfaces,
        p.geometry,
        cuts,
        strip.removals,
      );
      const roots = [L.LEFT_TORSO, L.RIGHT_TORSO].map(
        (location) => paired.find((r) => r.location === location)!,
      );
      for (const r of roots) {
        const seat = seats.find(
          (s) => s.location === r.location && s.facing === 'front',
        )!;
        expect(distance(seatContact(seat), r.center)).toBeLessThan(0.5);
      }
      for (const section of [
        S.HEAD,
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
        S.LEFT_UPPER_ARM,
        S.RIGHT_UPPER_ARM,
      ]) {
        const lost = sectionSubtree(section, p.geometry.configuration);
        const damage = segmentBodySurfaces(strip.surfaces, lost, cuts);
        const after = stripMesh(damage.surfaces, G.Upper);
        expect(
          countOpenSeams(
            strip.surfaces,
            damage.surfaces,
            cuts.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
        for (const [i, r] of roots.entries()) {
          const [x, y, z] = r.center;
          const here = frontFace(after, undefined, x, z, 1);
          if (section === [S.LEFT_TORSO, S.RIGHT_TORSO][i])
            expect(here.depth).toBeLessThan(y - r.width / 2);
          else expect(here.depth).toBeCloseTo(y, 3);
        }
      }
    }
  },
  60000,
);

itWithModels(
  'leaves the original cuts intact if the coarse chest lacks the matching rack face',
  async () => {
    const p = await print();
    const { status } = p.stock.find((s) => s.id === p.stockId)!;
    const board = p.board.strip;
    const missing = board.removals.map((r) =>
      r.location === L.RIGHT_TORSO ? { ...r, face: undefined } : r,
    );
    expect(
      pairedStaggeredTorso(p.studio.strip, board, p.geometry, status),
    ).toBeDefined();
    expect(
      pairedStaggeredTorso(
        p.studio.strip,
        { ...board, removals: missing },
        p.geometry,
        status,
      )?.studio,
    ).toBeUndefined();
  },
  60000,
);
