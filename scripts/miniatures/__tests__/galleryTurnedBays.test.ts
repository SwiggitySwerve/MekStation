/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { clusterScale } from '../gallery/gunCluster';
import { heldAssembly } from '../gallery/heldAssembly';
import { readGalleryJobs } from '../gallery/inputs';
import { pairObservedSword } from '../gallery/observedSword';
import { pairPrint } from '../gallery/pairedPrint';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { fitGallerySeats } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { uprightSlices } from '../gallery/shoulderContacts';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { continuousToolClearance } from '../gallery/toolClearance';
import { createGalleryVerifier } from '../gallery/verify';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import { expectListedGaps } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'keeps Surtur’s shoulder SRM-6s on the turned torso, separately from all six waist flamers, and leaves the sword unsupported',
  async () => {
    const id = 'surtur-sur-t1';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { configuration } = checkedGalleryUnit(id);
    const roster = await readGalleryRoster(id, configuration);
    const print = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    expect(print.score).toMatchObject({
      identified: false,
      modelId: 'surtur-standard',
      requested: 10,
      paired: 9,
    });
    const result = await prepareBody(job, recipes, directory, false);
    const { record, row } = result;
    verifyGalleryResult(job, result, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 9,
      requested: 10,
      removals: false,
      registration: true,
      sections: true,
      custom: true,
      geometry: false,
    });
    await expectListedGaps(record);
    expect(row.clear).toBe(0);
    expect(row.removed).toBe(9);
    expect(record.variants[0].heldTool).toBeUndefined();
    expect(record.variants[0].warnings).toEqual([
      expect.stringContaining('missing-style:mount:recovered:sword:Right Arm'),
    ]);
    const stockStatus = rosterStatus(roster, false);
    const base = {
      asset: print.asset,
      studio: print.studio.original,
      board: print.board.original,
      geometry: print.geometry,
      identified: false,
      roster,
      status: stockStatus,
      variants: [stockStatus.weapons],
    };
    const ranged = pairPrint(base);
    expect(
      pairObservedSword({ ...base, identified: true }, ranged),
    ).toBeUndefined();
    expect(
      pairObservedSword(
        { ...base, roster: { ...roster, warnings: [] } },
        ranged,
      ),
    ).toBeUndefined();
    expect(
      pairObservedSword(base, {
        ...ranged,
        board: { ...ranged.board, strip: print.board.strip },
      }),
    ).toBeUndefined();
    const remainingRoofs: string[] = [];
    for (const level of LEVELS) {
      const { original, strip, paired } = print[level];
      const { table, customLoadout } = record.levels[level];
      const glass = (parts: typeof original) =>
        surfaceDigest(parts.filter((s) => s.material === M.Eye));
      expect(glass(strip.surfaces)).toBe(glass(original));
      const sword = (parts: typeof original) =>
        stripMesh(parts, G.Upper).shells.filter((s) => s.hi[2] > 49);
      expect(sword(original)).toHaveLength(1);
      expect(sword(strip.surfaces)).toHaveLength(0);
      const before = ranged[level].strip.surfaces;
      const blade = sword(before)[0];
      const edits = new StripEdits(stripMesh(before, G.Upper));
      expect(edits.remove(blade.triangles)).toBe(true);
      expect(surfaceDigest(strip.surfaces)).toBe(
        surfaceDigest(edits.apply(before)),
      );
      const tool = print[level].observedTool!;
      expect(print[level].heldTool).toBeUndefined();
      expect(record.levels[level].heldTool).toBeUndefined();
      expect(surfaceDigest(tool.tool)).toBe(
        surfaceDigest(edits.removed(before)),
      );
      expect(
        continuousToolClearance(strip.surfaces, tool.tool),
      ).toBeGreaterThan(0);
      expect(record.levels[level].observedTool).toMatchObject({
        modelId: print.asset.id,
        level,
        equipmentId: 'sword',
        inputHash: print.asset[level].sha256,
        owner: S.RIGHT_HAND,
        surfaceHash: surfaceDigest(tool.tool),
      });
      expect(record.levels[level].warnings).toContain(
        'source-preview:unlabelled-sword',
      );
      expect(paired.some((r) => r.location === L.RIGHT_ARM)).toBe(false);
      const input = {
        tonnage: TONNAGE,
        bodySurfaces: strip.surfaces,
        assetId: print.asset.id,
        level,
        table,
      };
      const stock = assembleCustomMount({ ...input, loadout: roster.loadout });
      const empty = assembleCustomMount({ ...input, loadout: [] });
      const custom = assembleCustomMount({ ...input, loadout: customLoadout });
      const clearance = createGalleryVerifier(
        strip.surfaces,
        table,
        level,
        TONNAGE,
      );
      // Only the listed flamer collisions on the two waist clusters.
      const baseline = clearance.checkLoadout(roster.loadout);
      expect([...baseline].sort()).toEqual(
        [...record.variants[0][level]].sort(),
      );
      expect(baseline).toHaveLength(6);
      for (const issue of baseline) expect(issue).toMatch(/^collision:/);
      expect(clearance.checkLoadout(customLoadout)).toEqual([]);
      expect(sword(empty.surfaces)).toHaveLength(0);
      expect(sword(custom.surfaces)).toHaveLength(0);
      const grip = heldAssembly(tool, table, strip.surfaces);
      expect(grip.lostWith).toEqual(
        expect.arrayContaining([S.RIGHT_HAND, S.RIGHT_FOREARM, S.RIGHT_TORSO]),
      );
      expect(grip.lostWith).not.toContain(S.LEFT_TORSO);
      const displayed = grip.attach(stock.surfaces);
      expect(sword(displayed)[0].triangles.length).toBe(
        sword(original)[0].triangles.length,
      );
      expect(record.levels[level].observedTool?.stockHash).toBe(
        surfaceDigest(displayed),
      );
      expect(
        grip.attach(
          stock.surfaces,
          sectionSubtree(S.RIGHT_TORSO, configuration),
        ),
      ).toBe(stock.surfaces);
      for (const [side, part, other] of [
        [L.LEFT_TORSO, S.LEFT_TORSO, S.RIGHT_TORSO],
        [L.RIGHT_TORSO, S.RIGHT_TORSO, S.LEFT_TORSO],
      ] as const) {
        const rack = paired.find(
          (r) => r.location === side && r.openings === 6,
        )!;
        const face = rack.face!;
        expect(face.wells).toHaveLength(6);
        expect(face.width).toBeCloseTo(2.797, 2);
        expect(face.height).toBeCloseTo(3.948, 2);
        expect(face.frame.forward[0]).toBeCloseTo(Math.sin(Math.PI / 9), 4);
        expect(rack.reach).toBeCloseTo(0.5537, 3);
        const mount = table.hardpoints.find(
          (s) => s.location === side && s.podFace,
        )!;
        expect(mount.podFace?.profile?.wells).toHaveLength(6);
        expect(mount.anchor.rest.forward).toEqual(face.frame.forward);
        expect(empty.emptyCovers).toContain(mount.id);
        expect(
          custom.placements
            .filter((p) => p.hardpointId === mount.id)
            .map((p) => p.style),
        ).toEqual(['missile.lrm.s3.r20']);
        const housings = table.hardpoints.filter(
          (s) => s.location === side && s.barrelFit,
        );
        expect(housings).toHaveLength(3);
        for (const seat of housings) {
          expect(clusterScale(seat, housings)).toBe(1);
          // The staggered casting envelopes overlap on the left, but the
          // actual flamer nozzles clear the armor and each other at full size.
          if (side === L.LEFT_TORSO) {
            expect(clusterScale(seat, housings, table.hardpoints)).toBeCloseTo(
              0.813,
              3,
            );
          }
        }
        // The flamers of one side already collide, so the new overlap
        // puts one of them onto a flamer of the other side.
        const [first] = housings;
        const facing = side === L.LEFT_TORSO ? L.RIGHT_TORSO : L.LEFT_TORSO;
        const across = table.hardpoints.find(
          (s) => s.location === facing && s.barrelFit,
        )!;
        const overlap = table.hardpoints.map((s) =>
          s === first ? { ...first, anchor: across.anchor } : s,
        );
        expect(
          clearance
            .checkLoadout(roster.loadout, { ...table, hardpoints: overlap })
            .filter((issue) => !baseline.includes(issue)),
        ).toContainEqual(expect.stringMatching(/^collision:/));
        const fired = stock.placements.filter((p) => p.section === part);
        expect(new Set(fired.map((p) => p.hardpointId)).size).toBe(4);
        expect(
          fired.filter((p) => p.hardpointId === mount.id).map((p) => p.style),
        ).toEqual(['missile.srm.s1.r6']);
        const view = (body: typeof original) =>
          stripMesh(transformByFrame(body, invertFrame(face.frame)), G.Upper);
        const raw = view(original),
          bare = view(strip.surfaces);
        const damage = (section: S) =>
          view(
            segmentBodySurfaces(
              strip.surfaces,
              sectionSubtree(section, configuration),
              table.sectionCuts!,
            ).surfaces,
          );
        const lost = damage(part),
          kept = damage(other),
          head = damage(S.HEAD);
        const omittedSections = sectionSubtree(part, configuration);
        for (const [loadout, intact] of [
          [roster.loadout, stock],
          [customLoadout, custom],
        ] as const) {
          const after = assembleCustomMount({
            ...input,
            loadout,
            omittedSections,
          });
          expect(after.placements).toEqual(
            intact.placements.filter(
              (p) => !omittedSections.includes(p.section),
            ),
          );
        }
        if (part === S.LEFT_TORSO) {
          // A damage-only wall must not move the unused rear mount.
          const originalSeats = fitGallerySeats(
            strip.surfaces,
            print.geometry,
            table.sectionCuts!.filter(
              (c) => c.section !== part || !c.clipBounds,
            ),
            strip.removals,
            level === 'board' ? record.levels.studio.table.hardpoints : [],
          );
          const rear = (seats: typeof table.hardpoints) =>
            seats.find((s) => s.id === 'lt-rear')!.anchor;
          expect(rear(table.hardpoints)).toEqual(rear(originalSeats));
          // The six tube centers can all disappear while the high inner
          // wall of the launcher still stands beside the cockpit.
          const helmet = (m: typeof raw) =>
            m.shells.find((s) =>
              s.triangles.some((t) => m.materialByTriangle[t] === M.Eye),
            )!;
          const roof = (m: typeof raw) => {
            const cockpit = helmet(m);
            return uprightSlices(m)(face.height / 8).filter(
              (p) =>
                p.shell !== cockpit.id &&
                p.lo[0] < face.width &&
                p.hi[0] > -face.width,
            );
          };
          expect(roof(bare)).toHaveLength(1);
          expect(roof(kept)).toHaveLength(1);
          expect(roof(damage(S.LEFT_UPPER_ARM))).toHaveLength(1);
          expect(helmet(lost).triangles).toHaveLength(
            helmet(bare).triangles.length,
          );
          if (roof(lost).length) remainingRoofs.push(level);
        }
        for (const { x, z } of face.wells!) {
          const front = (m: typeof raw) =>
            frontFace(m, undefined, x, z, 1).depth;
          expect(front(raw)).toBeLessThan(-0.25);
          expect(front(raw)).toBeGreaterThan(front(bare));
          expect(front(bare)).toBeCloseTo(-rack.reach!, 3);
          expect(front(kept)).toBeCloseTo(front(bare), 3);
          expect(front(head)).toBeCloseTo(front(bare), 3);
          expect(front(lost)).not.toBeCloseTo(front(bare), 3);
        }
        const guns = paired.filter((r) => r.location === side && r.axis);
        expect(guns).toHaveLength(3);
        for (const gun of guns) {
          const [x, y, z] = applyFrame(invertFrame(face.frame), gun.center);
          expect(z).toBeLessThan(-face.height);
          expect(frontFace(bare, undefined, x, z, 1).depth).toBeCloseTo(y, 2);
          expect(frontFace(lost, undefined, x, z, 1).depth).not.toBeCloseTo(
            y,
            2,
          );
        }
      }
    }
    expect(remainingRoofs).toEqual([]);
    const checkBad = (change: Partial<typeof record>) => {
      const altered = { ...record, ...change };
      expect(() =>
        verifyGalleryResult(
          job,
          {
            ...result,
            record: altered,
            row: { ...row, checks: altered.checks },
          },
          false,
        ),
      ).toThrow(/gallery tool/);
    };
    const { studio, board } = record.levels;
    checkBad({
      levels: { studio, board: { ...board, observedTool: undefined } },
    });
    checkBad({
      levels: {
        studio: {
          ...studio,
          observedTool: { ...studio.observedTool!, inputHash: '0'.repeat(64) },
        },
        board,
      },
    });
    checkBad({ variants: [{ ...record.variants[0], warnings: [] }] });
    checkBad({ checks: { ...record.checks, removals: true, geometry: true } });
    const contender = {
      ...roster,
      loadout: roster.loadout.filter(
        (m) => !(m.location === L.LEFT_TORSO && m.equipmentId === 'srm-6'),
      ),
    };
    const status = rosterStatus(contender, false);
    const other = pairPrint({
      studio: print.studio.original,
      board: print.board.original,
      geometry: print.geometry,
      identified: false,
      roster: contender,
      status,
      variants: [status.weapons],
    });
    expect(other.studio.paired.some((r) => r.openings === 6)).toBe(false);
  },
  150000,
);
