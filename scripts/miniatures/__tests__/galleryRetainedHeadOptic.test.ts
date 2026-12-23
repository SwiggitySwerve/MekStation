/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  LatheGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { barrelAxis, barrelFaces, barrelSupport } from '../gallery/barrelAxis';
import { pairedHeadLaser } from '../gallery/headLaser';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { retainedHeadOptic } from '../gallery/retainedHeadOptic';
import { seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace, supported } from '../gallery/stripCandidates';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { tableSized } from '../gallery/tableSized';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function part(geometry: BufferGeometry, material = M.Armor): IMiniatureSurface {
  return {
    group: G.Lower,
    material,
    indices: Uint32Array.from(geometry.getIndex()!.array),
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
  };
}

const armor = part(new BoxGeometry(8, 6, 75).translate(0, -3, 37.5));
const visor = part(new BoxGeometry(8, 1, 1).translate(0, -5.5, 75.5), M.Eye);
function optic(z = 71, material = M.Helmet) {
  const rings = [
    [0, -5.5],
    [1.5, -5.5],
    [1.5, 1.25],
    [1, 1.25],
    [1, 0.85],
    [0, 0.85],
  ];
  return part(
    new LatheGeometry(
      rings.map(([r, y]) => new Vector2(r, y)),
      16,
    ).translate(0, 0, z),
    material,
  );
}

const strip = (surfaces: readonly IMiniatureSurface[]) => ({
  surfaces,
  warnings: ['strip-unresolved:Head:front:0/1'],
  removals: [],
});

const glass = ({ surfaces }: { surfaces: readonly IMiniatureSurface[] }) =>
  surfaceDigest(
    surfaces.filter((p) => p.material === M.Eye || p.material === M.Glint),
  );

describe('retained head optics', () => {
  it('observes the intact lens without exposing it to the removal path', () => {
    const surfaces = [armor, visor, optic()];
    const before = surfaceDigest(surfaces);
    const mesh = stripMesh(surfaces, G.Lower);
    const shell = mesh.shells.find((s) => s.hi[1] > 0)!;
    const candidate = supported(
      mesh,
      { kind: 'shell', shell: shell.id, lo: shell.lo, hi: shell.hi },
      1,
      76,
    )!;
    expect(retainedHeadOptic(strip(surfaces))).toMatchObject({
      width: 3,
      height: 3,
      reach: 1.25,
      frame: { origin: [0, 1.25, 71] },
    });
    expect(barrelFaces(mesh, candidate, 1)).toEqual([]);
    expect(barrelAxis(mesh, candidate, 1)).toBeUndefined();
    expect(barrelSupport(mesh, candidate, 1)).toBeUndefined();
    expect(new StripEdits(mesh).remove(shell.triangles)).toBe(false);
    expect(surfaceDigest(surfaces)).toBe(before);
  });

  it('rejects ambiguous, misplaced, obstructed and unprotected optics', () => {
    const housing = [armor, visor];
    const lens = optic();
    const obstruction = (x: number) =>
      part(new BoxGeometry(0.15, 0.2, 0.15).translate(x, 1.75, 71));
    const body = strip([...housing, lens]);
    expect(
      retainedHeadOptic({
        ...body,
        warnings: ['strip-ambiguous:Head:front:2/1'],
      }),
    ).toBeUndefined();
    for (const surfaces of [
      [armor, lens],
      [...housing, optic(74)],
      [...housing, optic(71, M.Armor)],
      [...housing, optic(71, M.Glint)],
      [...housing, lens, optic(67)],
      [...housing, lens, obstruction(0)],
      [...housing, lens, obstruction(1.05)],
    ])
      expect(retainedHeadOptic(strip(surfaces))).toBeUndefined();
  });

  itWithModels(
    'fits the Malak snub PPC inside the two concentric chin rings and leaves the helmet intact',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['malak-c-mk-o-invictus']);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe('malak-c-mk-ob-infernus');
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        paired: 2,
        requested: 3,
        geometry: false,
        sections: true,
        registration: true,
        custom: true,
      });
      expect(
        record.variants.find((v) => v.stockId === record.stockId)?.clear,
      ).toBe(true);
      for (const level of LEVELS) {
        const { table, warnings, removals } = record.levels[level];
        expect(removals.some((r) => r.location === L.HEAD)).toBe(false);
        expect(warnings).toContain('strip-unresolved:Head:front:0/1');
        const seat = table.hardpoints.find((s) => s.id === 'hd-front')!;
        const [x, y, z] = seatContact(seat);
        expect(x).toBeCloseTo(0, 2);
        expect(y).toBeCloseTo(11.123, 2);
        expect(z).toBeCloseTo(35.77, 2);
        expect(seat.barrelFit?.estimated).toBe(true);
        const fit = record.alignment.find(
          (a) => a.level === level && a.seat === seat.id,
        )!;
        expect(fit).toMatchObject({
          yaw: 0,
          pitch: 0,
          issue: 'Original axis unmeasured',
        });
        const { width } = gunExtents('ppc.snub.s2', level, {
          tonnage: job.body.tonnage,
          chassisId: table.chassisId,
        });
        expect(fit.width).toBeCloseTo(width, 2);
        // The lens is flush: the gun ends where the print does.
        expect(fit.depth).toBeCloseTo(0.513, 2);
      }
    },
    90000,
  );

  itWithModels(
    'rejects an obstructed, glint-painted or off-axis recessed socket on either print',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['malak-c-mk-o-invictus']);
      const asset = job.body.models.find(
        (m) => m.id === 'malak-c-mk-ob-infernus',
      )!;
      for (const level of ['board', 'studio'] as const) {
        const artist = readGalleryLevel(asset, level, directory);
        const before = surfaceDigest(artist);
        const lens = retainedHeadOptic(strip(artist), 'ppc')!;
        const [x, y, z] = lens.frame.origin;
        expect(retainedHeadOptic(strip(artist))).toBeUndefined();
        for (const offset of [0, (lens.width * Math.SQRT1_2) / 2]) {
          const obstruction = {
            ...part(
              new BoxGeometry(0.12, 0.12, 0.12).translate(x + offset, y + 1, z),
            ),
            group: G.Upper,
          };
          expect(
            retainedHeadOptic(strip([...artist, obstruction]), 'ppc'),
          ).toBeUndefined();
        }
        const shifted = artist.map((s) => {
          const positions = s.positions.slice();
          for (let i = 0; i < positions.length; i += 3)
            if (Math.abs(positions[i + 1] - (y - lens.reach)) < 0.0001)
              positions[i] += lens.width * 0.05;
          return { ...s, positions };
        });
        expect(retainedHeadOptic(strip(shifted), 'ppc')).toBeUndefined();
        const glint = artist.map((s) =>
          s.material === M.Helmet ? { ...s, material: M.Glint } : s,
        );
        expect(retainedHeadOptic(strip(glint), 'ppc')).toBeUndefined();
        expect(surfaceDigest(artist)).toBe(before);
      }
    },
    90000,
  );

  itWithModels(
    'keeps the Hatamoto-Suna helmet fin and seats its laser on the yawed forehead optic',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['hatamoto-suna-htm-30s']);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe(job.asset.id);
      expect(record.approved).toBe(false);
      expect(record.checks.geometry).toBe(false);
      expect(record.variants.map((v) => v.clear)).toEqual([true]);
      for (const level of LEVELS) {
        const { table, warnings, removals, surfaceHash } = record.levels[level];
        const sizing = {
          tonnage: job.body.tonnage,
          chassisId: table.chassisId,
        };
        expect(removals.some((r) => r.location === L.HEAD)).toBe(false);
        expect(warnings).toContain('strip-unresolved:Head:front:0/1');
        const artist = readGalleryLevel(job.asset, level, directory);
        // The two MRM housings cross the centerline just below the visor.
        // The long left Gauss barrel, lower rail and back plate share
        // one stock piece. Identify them independently of the fitter.
        // Compare the entire remaining print, including the unpainted fin.
        const mesh = stripMesh(artist, G.Upper);
        const racks = mesh.shells.filter(
          ({ lo, hi }) => lo[0] < 0 && hi[0] > 0 && hi[1] > 9 && hi[2] < 37,
        );
        expect(racks).toHaveLength(2);
        const gauss = mesh.shells.filter(
          ({ lo, hi }) => hi[0] < -10 && lo[1] > 16 && hi[1] > 18,
        );
        expect(gauss).toHaveLength(3);
        const piece = new StripEdits(mesh);
        expect(piece.remove(gauss.flatMap((s) => s.triangles))).toBe(true);
        const retained = record.levels[level].stockPieces?.find(
          (p) => p.style === 'gauss.s2',
        );
        const sized = tableSized(
          { surfaces: piece.removed(artist) },
          table.hardpoints.find((s) => s.id === retained!.hardpointId)!,
          'gauss.s2',
          level,
          sizing,
        );
        expect(retained?.surfaceHash).toBe(surfaceDigest(sized.surfaces));
        const edits = new StripEdits(mesh);
        for (const rack of racks)
          expect(edits.remove(rack.triangles)).toBe(true);
        expect(edits.remove(gauss.flatMap((s) => s.triangles))).toBe(true);
        expect(surfaceHash).toBe(surfaceDigest(edits.apply(artist)));
        const head = table.hardpoints.find((s) => s.id === 'hd-front')!;
        const [x, y, z] = seatContact(head);
        expect(x).toBeCloseTo(-0.43, 2);
        expect(y).toBeCloseTo(4.731, 2);
        expect(z).toBeCloseTo(42.179, 2);
        const fit = record.alignment.find(
          (a) => a.level === level && a.seat === head.id,
        )!;
        expect(fit.yaw).toBeCloseTo(-5, 2);
        const { width } = gunExtents('laser.er.s2', level, sizing);
        expect(fit.width).toBeCloseTo(width, 2);
        // The optic is flush: the laser ends where the print does.
        expect(fit.depth).toBeCloseTo(0.321, 2);
        expect(fit.issue).toBe('Original axis unmeasured');
      }
    },
    90000,
  );

  itWithModels(
    'keeps the Wendigo VP Prime roof collar on the head and fits the laser above the canopy',
    async () => {
      const id = 'wendigo-vp-prime';
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe(id);
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        paired: 5,
        requested: 5,
        sections: true,
        registration: true,
        custom: true,
        geometry: listedVariants(record).length === 0,
      });
      expect(record.variants).toHaveLength(2);
      await expectListedGaps(record);
      for (const level of ['studio', 'board'] as const) {
        const { table, removals, stockPlacements } = record.levels[level];
        const seat = table.hardpoints.find((s) => s.location === L.HEAD)!;
        const root = removals.find((r) => r.location === L.HEAD)!;
        expect(root.kind).toBe('trim');
        expect(root.capTriangles).toBeGreaterThan(0);
        expect(seat.barrelFit?.estimated).toBeUndefined();
        const { rest } = seat.anchor;
        const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
        expect(tip[0]).toBeCloseTo(0, 3);
        expect(tip[1]).toBeCloseTo(3.8702, 3);
        expect(tip[2]).toBeCloseTo(44.1953, 3);
        expect(rest.forward[1]).toBeCloseTo(1, 6);
        expect(seatContact(seat)[1]).toBeCloseTo(3.2409, 3);
        expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(1.7697, 3);
        expect(
          stockPlacements.find((p) => p.hardpointId === seat.id)?.style,
        ).toBe('laser.er.s1');
        expect(
          record.alignment.find((a) => a.level === level && a.seat === seat.id)
            ?.source,
        ).toBe('Measured barrel');
      }
    },
    90000,
  );

  itWithModels(
    'preserves Wendigo VP glass and rejects a missing or displaced roof shaft on the board print',
    async () => {
      const pick = await galleryPrintFixture('wendigo-vp-prime')();
      const { roster } = pick.stock.find((s) => s.id === pick.stockId)!;
      const [high, low] = [pick.studio, pick.board].map(({ original }) =>
        stripGalleryWeapons(original, pick.geometry, roster.loadout),
      );
      const pair = pairedHeadLaser({ high, low }, roster.loadout);
      expect(pair).toBeDefined();
      for (const [before, after, actual] of [
        [high, pair!.high, pick.studio],
        [low, pair!.low, pick.board],
      ] as const) {
        expect(glass(after)).toBe(glass(before));
        expect(after.removals.slice(0, -1)).toEqual(before.removals);
        expect(surfaceDigest(actual.strip.surfaces)).toBe(
          surfaceDigest(after.surfaces),
        );
        const front = (s: typeof high) =>
          frontFace(stripMesh(s.surfaces, G.Upper), undefined, 0, 44.195, 1)
            .depth;
        expect(front(before)).toBeGreaterThan(3.7);
        expect(front(after)).toBeCloseTo(3.2409, 3);
      }
      const m = stripMesh(low.surfaces, G.Upper);
      const at = frontFace(m, undefined, 0, 44.195, 1);
      const shaft = new StripEdits(m);
      expect(shaft.remove(m.shells[at.shell!].triangles)).toBe(true);
      const bare = shaft.apply(low.surfaces);
      const moved = shaft.removed(low.surfaces).map((s) => {
        const positions = s.positions.slice();
        for (let i = 0; i < positions.length; i += 3) positions[i + 1] += 0.45;
        return { ...s, positions };
      });
      for (const surfaces of [bare, [...bare, ...moved]]) {
        expect(
          pairedHeadLaser({ high, low: { ...low, surfaces } }, roster.loadout),
        ).toBeUndefined();
      }
    },
    90000,
  );

  itWithModels(
    'preserves all Thorn glass and rejects an open board collar even with a measurable lens',
    async () => {
      const choice = await galleryPrintFixture('thorn-the-f')();
      const { roster } = choice.stock.find((s) => s.id === choice.stockId)!;
      const [high, low] = [choice.studio, choice.board].map(({ original }) =>
        stripGalleryWeapons(original, choice.geometry, roster.loadout),
      );
      const applied = pairedHeadLaser({ high, low }, roster.loadout)!;
      for (const [before, after] of [
        [high, applied.high],
        [low, applied.low],
      ]) {
        expect(glass(after)).toBe(glass(before));
        expect(after.removals.slice(0, -1)).toEqual(before.removals);
        const root = after.removals.at(-1)!;
        expect(root.removedTriangles).toBe(before === high ? 712 : 131);
        expect(root.capTriangles).toBe(before === high ? 114 : 61);
      }
      // The sole board T-junction has an artist vertex on the long
      // edge. Move that vertex off the edge without changing the muzzle.
      let moved = 0;
      const surfaces = low.surfaces.map((s) => {
        if (s.material !== M.Helmet) return s;
        const p = s.positions.slice();
        for (let i = 0; i < p.length; i += 3) {
          if (
            Math.hypot(p[i] + 0.55272, p[i + 1] - 0.23, p[i + 2] - 38.9149) <
            0.0001
          ) {
            p[i] += 0.001;
            moved++;
          }
        }
        return { ...s, positions: p };
      });
      expect(moved).toBe(1);
      const changed = { ...low, surfaces };
      expect(retainedHeadOptic(changed)).toBeDefined();
      expect(
        pairedHeadLaser({ high, low: changed }, roster.loadout),
      ).toBeUndefined();
    },
    90000,
  );

  itWithModels(
    'trims the projecting Thorn chin sleeve while keeping the visor and the measured pitch',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['thorn-the-f']);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe('thorn-the-t');
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        requested: 3,
        paired: 3,
        removals: true,
        geometry: listedVariants(record).length === 0,
        sections: true,
        registration: true,
        custom: true,
      });
      expect(record.review).toEqual([]);
      expect(record.variants).toHaveLength(7);
      await expectListedGaps(record);
      for (const level of LEVELS) {
        const { table, warnings, removals } = record.levels[level];
        expect(warnings).toEqual([]);
        const sleeve = removals.find((r) => r.location === L.HEAD);
        expect(sleeve?.kind).toBe('trim');
        expect(sleeve!.capTriangles).toBeGreaterThan(0);
        const head = table.hardpoints.find((s) => s.id === 'hd-front')!;
        const [x, y, z] = seatContact(head);
        expect(z).toBeCloseTo(37.825, 2);
        expect(x).toBeCloseTo(0.289, 2);
        expect(y).toBeCloseTo(2.861, 2);
        expect(head.barrelFit?.estimated).toBeUndefined();
        const alignment = record.alignment.find(
          (a) => a.level === level && a.seat === head.id,
        )!;
        expect(alignment).toMatchObject({
          style: 'Medium Laser',
          source: 'Measured barrel',
        });
        expect(alignment.issue).toBeFalsy();
        expect(alignment.pitch).toBeCloseTo(-5, 2);
        const box = gunExtents('laser.s2', level, {
          tonnage: job.body.tonnage,
          chassisId: table.chassisId,
        });
        expect(alignment.width).toBeCloseTo(box.width, 2);
        expect(alignment.height).toBeCloseTo(box.height, 2);
        expect(alignment.depth).toBeCloseTo(0.758, 2);
      }
    },
    90000,
  );
});
