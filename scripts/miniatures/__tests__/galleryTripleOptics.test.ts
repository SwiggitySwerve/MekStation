/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedHeadLaser } from '../gallery/headLaser';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { pairedRecessedArms } from '../gallery/recessedArms';
import { retainedHeadOptic } from '../gallery/retainedHeadOptic';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { pairedTwinPlates } from '../gallery/twinPlates';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'whitworth-wth-1s';
const arms = [
  {
    location: L.LEFT_ARM,
    center: [-13.36, 14.48, 28.91],
    forward: [-0.058, 0.995, 0.075],
    cant: 0.3,
  },
  {
    location: L.RIGHT_ARM,
    center: [16.44, 18.12, 34.31],
    forward: [0.185, 0.982, -0.022],
    cant: -0.25,
  },
] as const;
itWithModels(
  'registers each Whitworth laser inside its own rolled aperture without losing either rack',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([ref]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('whitworth-wth-1');
    expect(record.approved).toBe(false);
    expect(record.variants).toHaveLength(10);
    await expectListedGaps(record);
    expect(record.checks).toMatchObject({
      paired: 5,
      requested: 5,
      removals: true,
      sections: true,
      custom: true,
      registration: true,
    });
    expect(record.review).toEqual([]);
    for (const level of [record.levels.studio, record.levels.board]) {
      for (const { location, center, forward, cant } of arms) {
        const root = level.removals.find((r) => r.location === location);
        expect(root?.kind).toBe('wells');
        expect(root!.capTriangles).toBeGreaterThan(0);
        const seat = level.table.hardpoints.find(
          (s) => s.location === location,
        )!;
        const frame = seat.anchor.rest;
        const tip = applyFrame(frame, [0, seat.barrelFit!.front, 0]);
        for (const i of [0, 1, 2]) {
          expect(Math.abs(tip[i] - center[i])).toBeLessThan(0.025);
          expect(Math.abs(frame.forward[i] - forward[i])).toBeLessThan(0.015);
        }
        expect(Math.abs(frame.up[0] - cant)).toBeLessThan(0.04);
        const width = seat.barrelFit!.width * frame.scale;
        expect(width).toBeGreaterThan(1.1);
        expect(width).toBeLessThan(1.82);
        expect(root!.reach).toBeGreaterThan(0.3);
        expect(root!.reach).toBeLessThan(0.95);
        expect(
          level.stockPlacements
            .filter((p) => p.hardpointId === seat.id)
            .map((p) => p.style),
        ).toEqual(['laser.s2']);
      }
      expect(
        level.removals.filter((r) => r.face?.wells?.length === 10),
      ).toHaveLength(2);
      expect(level.sectionIssues).toEqual([]);
      expect(level.registrationIssues).toEqual([]);
      expect(level.probeIssues).toEqual([]);
      expect(level.customIssues).toEqual([]);
      const head = level.table.hardpoints.find((s) => s.location === L.HEAD)!;
      const dome = level.removals.find((r) => r.location === L.HEAD);
      expect(dome).toMatchObject({
        kind: 'wells',
        removedTriangles: level === record.levels.studio ? 138 : 52,
        capTriangles: level === record.levels.studio ? 132 : 48,
      });
      expect(level.warnings).toEqual([]);
      expect(head.barrelFit?.estimated).toBeUndefined();
      const { rest } = head.anchor;
      const heel = applyFrame(rest, [0, HEEL_INSET, 0]);
      expect(heel[0]).toBeCloseTo(0.357, 2);
      expect(heel[1]).toBeCloseTo(0.925, 2);
      expect(heel[2]).toBeCloseTo(46.104, 2);
      expect(rest.forward[0]).toBeCloseTo(0.174, 2);
      expect(rest.forward[2]).toBeCloseTo(0, 3);
      expect(head.barrelFit!.width * rest.scale).toBeCloseTo(0.609, 2);
      const tip = applyFrame(rest, [0, head.barrelFit!.front, 0]);
      expect(tip[0]).toBeCloseTo(0.399, 2);
      expect(tip[1]).toBeCloseTo(1.16, 2);
      expect(tip[2]).toBeCloseTo(46.104, 2);
    }
  },
  90000,
);

itWithModels(
  'rejects an altered board floor with identical arm lips and a filled helmet lens',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([ref]);
    const rows = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rows.set(id, await readGalleryRoster(id, C.BIPED));
    const choice = selectGalleryPrint(job, recipes, rows, directory);
    const { geometry } = choice;
    const { roster, status } = choice.stock.find(
      (s) => s.id === choice.stockId,
    )!;
    const raw = [choice.studio, choice.board].map(({ original }) =>
      stripGalleryWeapons(original, geometry, roster.loadout),
    );
    const { high, low } = pairedTwinPlates(raw[0], raw[1], geometry, status)!;
    const before = [high, low].map((s) => surfaceDigest(s.surfaces));
    const paired = pairedRecessedArms(high, low, geometry, status)!;
    for (const [input, output] of [
      [high, paired.high],
      [low, paired.low],
    ] as const) {
      expect(output.removals.slice(0, input.removals.length)).toEqual(
        input.removals,
      );
      for (const surface of input.surfaces.filter(
        (s) => s.material === M.Helmet || s.material === M.Eye,
      ))
        expect(output.surfaces).toContain(surface);
    }
    const incomplete = {
      ...status,
      weapons: status.weapons.filter((w) => w.location !== L.LEFT_ARM),
    };
    expect(pairedRecessedArms(high, low, geometry, incomplete)).toBeUndefined();
    let moved = 0;
    const surfaces = low.surfaces.map((s) => {
      if (s.material !== M.Weapon) return s;
      const p = s.positions.slice();
      for (let i = 0; i < p.length; i += 3) {
        if (
          Math.hypot(p[i] - 16.12, p[i + 2] - 34.29) < 1.1 &&
          Math.abs(p[i + 1] - 16.31) < 0.18
        ) {
          p[i + 1] -= 0.15;
          moved++;
        }
      }
      return { ...s, positions: p };
    });
    expect(moved).toBeGreaterThan(0);
    expect(
      pairedRecessedArms(high, { ...low, surfaces }, geometry, status),
    ).toBeUndefined();
    expect([high, low].map((s) => surfaceDigest(s.surfaces))).toEqual(before);
    const complete = pairedHeadLaser(paired, roster.loadout)!;
    expect(complete).toBeDefined();
    for (const strip of [paired.high, paired.low]) {
      const next = strip === paired.high ? complete.high : complete.low;
      const glass = (s: typeof strip) =>
        surfaceDigest(
          s.surfaces.filter(
            (p) => p.material === M.Eye || p.material === M.Glint,
          ),
        );
      expect(glass(next)).toBe(glass(strip));
      expect(next.removals.slice(0, -1)).toEqual(strip.removals);
      expect(
        retainedHeadOptic({
          ...next,
          warnings: strip.warnings,
          removals: strip.removals,
        }),
      ).toBeUndefined();
      // Repaint one lip support as armor. The central bore and sight line
      // still measure correctly, but its boundary no longer isolates a lens.
      const targets =
        strip === paired.high
          ? [
              [0.487, 0.8962, 46.5138],
              [0.81, 0.6834, 46.6887],
              [0.5099, 0.8983, 46.5024],
            ]
          : [
              [0.7145, 0.9487, 46.3572],
              [0.6111, 0.9074, 46.4526],
              [0.81, 0.6834, 46.6887],
            ];
      let repainted = 0;
      const altered = strip.surfaces.flatMap((s) => {
        if (s.material !== M.Helmet) return [s];
        const p = s.positions;
        const edge = s.indices.findIndex(
          (_, i) =>
            i % 3 === 0 &&
            targets.every(([x, y, z], j) => {
              const k = s.indices[i + j] * 3;
              return Math.hypot(p[k] - x, p[k + 1] - y, p[k + 2] - z) < 0.0001;
            }),
        );
        if (edge < 0) return [s];
        repainted++;
        return [
          {
            ...s,
            indices: s.indices.filter((_, i) => i < edge || i >= edge + 3),
          },
          { ...s, material: M.Armor, indices: s.indices.slice(edge, edge + 3) },
        ];
      });
      expect(repainted).toBe(1);
      const armor = { ...strip, surfaces: altered };
      expect(retainedHeadOptic(armor)).toBeDefined();
      expect(
        pairedHeadLaser(
          strip === paired.high
            ? { ...paired, high: armor }
            : { ...paired, low: armor },
          roster.loadout,
        ),
      ).toBeUndefined();
      const optic = retainedHeadOptic(strip);
      expect(optic?.recessed).toBe(true);
      expect(optic!.reach).toBeCloseTo(0.24, 2);
      // A conical cap reaches the center while obscuring the lower half
      // of a laser on the sloped lip. Require a clear, flat seating area.
      const body = stripMesh(next.surfaces, optic!.group);
      const offset = optic!.width * 0.3;
      for (const [x, z] of [
        [-offset, 0],
        [offset, 0],
        [0, -offset],
        [0, offset],
      ]) {
        const [px, py, pz] = applyFrame(optic!.frame, [x, -optic!.reach, z]);
        expect(frontFace(body, undefined, px, pz, 1).depth).toBeCloseTo(py, 4);
      }
      let changed = 0;
      const covered = strip.surfaces.map((s) => {
        if (s.material !== M.Helmet) return s;
        const p = s.positions.slice();
        for (let i = 0; i < p.length; i += 3) {
          if (
            Math.hypot(p[i] - 0.3783, p[i + 1] - 1.0406, p[i + 2] - 45.9364) <
            0.001
          ) {
            p[i + 1] += 0.32;
            changed++;
          }
        }
        return { ...s, positions: p };
      });
      expect(changed).toBeGreaterThan(0);
      expect(
        retainedHeadOptic({ ...strip, surfaces: covered }),
      ).toBeUndefined();
      const changedStrip = { ...strip, surfaces: covered };
      expect(
        pairedHeadLaser(
          strip === paired.high
            ? { ...paired, high: changedStrip }
            : { ...paired, low: changedStrip },
          roster.loadout,
        ),
      ).toBeUndefined();
    }
  },
  90000,
);
