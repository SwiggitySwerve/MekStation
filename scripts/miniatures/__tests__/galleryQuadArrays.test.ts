/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBarrels, matchesBarrel } from '../gallery/barrels';
import { readGalleryJobs } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { checkRegistration, detailComparison } from '../gallery/registration';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { addSocketSeats } from '../gallery/sockets';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { createSectionGeometryCheck } from '../gallery/verifySections';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 35;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function pick() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs(['jaguar-unknown']);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.QUAD));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  return {
    ...print,
    source: print.stock.find((row) => row.id === print.stockId)!,
  };
}
let selected: ReturnType<typeof pick> | undefined;
const jaguar = () => (selected ??= pick());

const sides = [
  [L.LEFT_TORSO, S.LEFT_TORSO],
  [L.RIGHT_TORSO, S.RIGHT_TORSO],
] as const;

itWithModels(
  'seats both Jaguar flanks and strips each diamond as a single gun, with no sixth removal',
  async () => {
    const print = await jaguar();
    expect(print.score).toMatchObject({
      identified: true,
      paired: 10,
      requested: 12,
    });
    const { geometry, source } = print;
    let prior: readonly ISeatHardpoint[] | undefined;
    for (const level of ['studio', 'board'] as const) {
      const { original, strip, paired, cutPlan } = print[level];
      const artist = stripMesh(original, G.Lower);
      const bare = stripMesh(strip.surfaces, G.Lower);
      expect(artist.shells.length - bare.shells.length).toBe(34);
      expect(paired.reduce((n, r) => n + r.removedTriangles, 0)).toBe(
        (artist.indices.length - bare.indices.length) / 3,
      );
      const cuts = cutPlan!.refined;
      const primary = fitGallerySeats(
        strip.surfaces,
        geometry,
        cuts,
        strip.removals,
        prior,
      );
      const hardpoints = fitBarrels(
        paired,
        addSocketSeats(strip.surfaces, geometry, cuts, paired, primary, prior),
      );
      const input = {
        tonnage: TONNAGE,
        level,
        bodySurfaces: strip.surfaces,
        assetId: print.asset.id,
        table: {
          version: 1 as const,
          source: ChassisSource.GALLERY_CANDIDATE,
          chassisId: print.asset.id,
          configuration: geometry.configuration,
          sections: geometry.sections,
          rigid: true as const,
          joints: [],
          sectionCuts: cuts,
          hardpoints,
        },
        loadout: source.roster.loadout,
      };
      const whole = assembleCustomMount(input);
      expect(whole.placements).toHaveLength(12);
      expect(checkRegistration(paired, hardpoints, whole.placements)).toEqual(
        [],
      );
      const extras = whole.placements
        .filter((p) => p.style === 'machine-gun.array.s2')
        .map((p) => hardpoints.find((s) => s.id === p.hardpointId)!);
      expect(extras).toHaveLength(2);
      expect(extras.some((s) => s.barrelFit)).toBe(false);
      const [a, b] = extras.map(seatContact);
      expect(Math.hypot(a[0] + b[0], a[2] - b[2])).toBeLessThan(0.35);
      for (const [location, section] of sides) {
        const matches = paired.filter((r) => r.location === location);
        expect(matches).toHaveLength(5);
        expect(strip.warnings).toContain(
          'strip-unresolved:' + location + ':front:5/6',
        );
        const local = whole.placements.filter((p) => p.section === section);
        expect(new Set(local.map((p) => p.hardpointId)).size).toBe(6);
        for (const r of matches) {
          const axis = r.axis!;
          const nose = Math.abs(r.center[0]) < 8;
          expect(Math.abs(r.center[0])).toBeCloseTo(nose ? 4.33 : 12.475, 1);
          expect(axis.frame.forward[2]).toBeCloseTo(Math.sin(Math.PI / 36), 3);
          expect(axis.reach).toBeCloseTo(nose ? 4.53 : 3.15, 1);
          expect(r.sleeveWells).toBe(nose ? 4 : undefined);
          const [x, y, z] = applyFrame(axis.frame, [0, -axis.reach, 0]);
          expect(
            Math.abs(frontFace(bare, undefined, x, z, 1).depth - y),
          ).toBeLessThan(0.12);
          const seat = hardpoints.find((s) => matchesBarrel(s, axis))!;
          const style = local.find((p) => p.hardpointId === seat.id)!.style;
          if (nose) expect(style).toBe('machine-gun.s1');
          else expect(['laser.er.s2', 'pulse.s2']).toContain(style);
        }
        const cut = cuts.find((c) => c.section === section)!;
        expect(createSectionGeometryCheck(strip.surfaces)(cut)).toEqual([]);
        const damaged = assembleCustomMount({
          ...input,
          omittedSections: [section],
        });
        expect(damaged.placements).toEqual(
          whole.placements.filter((p) => p.section !== section),
        );
      }
      if (prior)
        expect(
          detailComparison(prior, hardpoints).filter(
            (row) => row.issue && /^(lt|rt)-front/.test(row.id),
          ),
        ).toEqual([]);
      prior = hardpoints;
    }
  },
  90000,
);

itWithModels(
  'requires both intact Jaguar arrays and the matching stock order on the two meshes',
  async () => {
    const print = await jaguar();
    expect(print.score.paired).toBe(10);
    const {
      studio,
      board,
      geometry,
      source: { roster },
    } = print;
    let changed = 0;
    const missing = board.original.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.abs(positions[i] + 4.334) < 0.23 &&
          positions[i + 1] > 17.26 &&
          positions[i + 2] > 26.95
        ) {
          positions[i + 1] += 0.5;
          changed++;
        }
      }
      return { ...s, positions };
    });
    expect(changed).toBeGreaterThan(0);
    const reversed = { ...roster, loadout: [...roster.loadout].reverse() };
    for (const [low, rows] of [
      [missing, roster],
      [board.original, reversed],
    ] as const) {
      const status = rosterStatus(rows, false);
      const result = pairPrint({
        studio: studio.original,
        board: low,
        geometry,
        identified: true,
        roster: rows,
        status,
        variants: [status.weapons],
      });
      expect(result.studio.paired).toHaveLength(0);
      expect(result.board.paired).toHaveLength(0);
    }
  },
  90000,
);
