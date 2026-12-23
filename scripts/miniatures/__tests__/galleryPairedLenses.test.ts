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
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IProtrusion } from '../gallery/stripCandidates';

import { inboardLenses } from '../gallery/inboardLenses';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { stripGalleryWeapons } from '../gallery/strip';
import { barrelShells, supported } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { pairedArmLenses } from '../gallery/stripPairedLenses';
import { physicalSectionsForBody } from '../mounts/hardpoints';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function stack(change = '') {
  const original: IMiniatureSurface[] = [];
  const add = (g: BufferGeometry, material = M.Armor) => {
    original.push({
      group: G.Upper,
      material,
      positions: Float32Array.from(g.getAttribute('position').array),
      normals: Float32Array.from(g.getAttribute('normal').array),
      indices: Uint32Array.from(g.getIndex()!.array),
    });
    return original.length - 1;
  };
  const roles: number[] = [];
  const arms = [L.LEFT_ARM, L.RIGHT_ARM];
  const loadout = arms.flatMap((location) =>
    ['a', 'b'].map((id) => ({
      location,
      instanceId: location + id,
      equipmentId: 'medium-laser',
      name: 'Medium Laser',
    })),
  );
  if (change === 'mixed')
    loadout[0] = {
      ...loadout[0],
      name: 'Small Laser',
      equipmentId: 'small-laser',
    };
  for (const side of [-1, 1]) {
    const x = 18 * side;
    if (change === 'single' && side === 1) continue;
    add(new BoxGeometry(6, 11, 8).translate(13.9 * side, 2.5, 30));
    const shell = new BoxGeometry(3, 8, 4.8, 4, 1, 4);
    const v = shell.getAttribute('position');
    for (let i = 0; i < v.count; i++) {
      if (v.getY(i) > 0 && Math.abs(v.getX(i)) === 1.5) v.setY(i, 4.6);
    }
    add(shell.translate(x, 7.5, 30));
    for (const dz of [-0.95, 0.95]) {
      const profile = [
        [0, 6],
        [0.85, 6],
        [0.85, 11.8],
      ];
      if (change !== 'flat' && !(change === 'simplified' && side === -1))
        profile.push([0.45, 11.8], [0.45, 11.68]);
      profile.push([0, profile.at(-1)![1]]);
      const shifted = change === 'shifted' && side === -1 && dz > 0;
      const lens =
        change === 'box' && side === -1 && dz > 0
          ? new BoxGeometry(1.7, 5.8, 1.7).translate(x, 8.9, 30 + dz)
          : new LatheGeometry(
              profile.map(([r, y]) => new Vector2(r, y)),
              24,
            ).translate(x + (shifted ? 0.52 : 0), 0, 30 + dz);
      const id = add(
        lens,
        change === 'shield' && dz > 0 && side === -1 ? M.Eye : M.Armor,
      );
      if (side === -1) roles.push(id);
    }
    if (change === 'blocked' && side === -1)
      add(new BoxGeometry(1, 1, 1).translate(x, 14, 30.95));
    if (change === 'link' && side === -1)
      add(new BoxGeometry(0.3, 2, 0.3).translate(x + 0.8, 9, 30.95));
  }
  const mesh = stripMesh(original, G.Upper);
  const shells = mesh.shells
    .filter((s) => !s.triangles.some((t) => mesh.protectedFaces.has(t)))
    .map(
      ({ lo, hi, id }): IProtrusion => ({ lo, hi, shell: id, kind: 'shell' }),
    );
  const barrels = barrelShells(mesh, shells, 1, 54);
  const first = supported(
    mesh,
    barrels.find((p) => p.shell === roles[0])!,
    1,
    54,
    true,
  )!;
  const accepts = (p: IProtrusion) =>
    p.hi[0] < 0 && (change !== 'wrong-arm' || p.shell !== roles[1]);
  const pair = pairedArmLenses(mesh, [first], barrels, 54, loadout, accepts);
  return { pair, roles, mesh, original };
}

it.each(['', 'simplified'])(
  'finds matched stacked lenses without extracting the housing (%s)',
  (change) => {
    const { pair, roles, mesh, original } = stack(change);
    expect(pair?.map((p) => p.shell)).toEqual(roles);
    const edits = new StripEdits(mesh);
    expect(
      edits.remove(pair!.flatMap((p) => mesh.shells[p.shell].triangles)),
    ).toBe(true);
    expect(edits.apply(original)).toEqual(
      original.filter((_, id) => !roles.includes(id)),
    );
  },
);

it.each([
  'blocked',
  'box',
  'flat',
  'link',
  'mixed',
  'shield',
  'shifted',
  'single',
  'wrong-arm',
])('rejects an unproven stacked pair (%s)', (change) => {
  expect(stack(change).pair).toBeUndefined();
});

itWithModels(
  'uses a separate supported socket for every Titan laser without touching the fists',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['titan-ti-1a']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('titan-ti-1aj');
    expect(record.variants.map((v) => v.stockId).sort()).toEqual([
      'titan-ti-1a',
      'titan-ti-1aj',
      'titan-ti-1ak-highshooter',
      'titan-ti-1ar',
    ]);
    await expectListedGaps(record);
    // At table size the custom guns on the inboard bores are blocked.
    expect(record.checks.custom).toBe(false);
    expect(record.levels.studio.customIssues).toEqual([
      'blocked:la-front[0]',
      'blocked:ra-front[0]',
    ]);
    expect(record.levels.board.customIssues).toEqual(['blocked:la-front[0]']);
    expect(record.checks.removals).toBe(true);
    expect(record.checks.registration).toBe(true);
    expect(record.checks.sections).toBe(true);
    expect(record.review).toEqual([]);
    expect(record.checks.paired).toBe(14);
    expect(record.checks.requested).toBe(14);
    expect(record.approved).toBe(false);
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const fit = record.levels[level];
      for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const guns = fit.stockPlacements.filter((p) =>
          p.instanceId.includes(':' + arm + ':'),
        );
        expect(guns).toHaveLength(3);
        const seats = fit.table.hardpoints.filter(
          (s) => s.location === arm && !s.id.includes('rear'),
        );
        expect(seats).toHaveLength(3);
        expect(new Set(guns.map((p) => p.hardpointId))).toEqual(
          new Set(seats.map((s) => s.id)),
        );
        for (const seat of seats) {
          expect(seat.anchor.rest.forward[2]).toBeCloseTo(-0.084, 2);
          expect(seat.barrelFit).toBeDefined();
          expect(seat.barrelFit?.estimated).toBeFalsy();
        }
        // The inboard bore is the one wider printed barrel. Every laser is
        // drawn at the same table width.
        const wide = seats.filter(
          (s) => s.barrelFit!.width * s.anchor.rest.scale > 1.85,
        );
        expect(wide).toHaveLength(1);
        const inside = record.alignment.filter(
          (p) => p.level === level && p.seat === wide[0].id,
        );
        expect(inside).toHaveLength(1);
        expect(inside[0].width).toBeCloseTo(
          gunExtents('laser.s2', level, { tonnage: job.body.tonnage }).width,
          4,
        );
        expect(inside[0].depth).toBeCloseTo(0.254, 3);
        expect(inside[0].pitch).toBeCloseTo(
          arm === L.LEFT_ARM ? -4.8303 : -4.8114,
          2,
        );
        if (level === 'board')
          expect(inside[0].issue).toContain(
            arm === L.LEFT_ARM ? '0.277 model units' : '0.150 model units',
          );
        else expect(inside[0].issue).toBeUndefined();
      }
    }
  },
  60000,
);

itWithModels(
  'keeps the Beowulf wrist rails and Titan thumbs, removing only the visible laser inserts',
  async () => {
    const { jobs, recipes, directory } = readGalleryJobs([
      'beowulf-beo-12',
      'titan-ti-1a',
    ]);
    for (const [ref, id] of [
      ['beowulf-beo-12', 'beowulf-beo-14'],
      ['titan-ti-1a', 'titan-ti-1aj'],
    ]) {
      const job = jobs.find((j) => j.body.referenceId === ref)!;
      const asset = job.body.models.find((m) => m.id === id)!;
      const recipe = recipes.find((r) => r.models.some((m) => m.id === id))!;
      const entry = recipe.models.find((m) => m.id === id)!;
      const { waist, cockpit, rigid } = {
        ...recipe.treatment,
        ...entry.alignment,
      };
      const configuration = C.BIPED;
      const geometry = {
        configuration,
        waist,
        cockpit,
        rigid: !!rigid,
        sections: physicalSectionsForBody(id, configuration),
      };
      const { loadout } = await readGalleryRoster(id, configuration);
      const titan = id === 'titan-ti-1aj';
      const arms = loadout.filter(
        (m) =>
          m.location === L.LEFT_ARM || (titan && m.location === L.RIGHT_ARM),
      );
      const levels = [];
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const original = readGalleryLevel(asset, level, directory);
        const result = stripGalleryWeapons(original, geometry, arms);
        levels.push(result);
        const mesh = stripMesh(original, G.Upper);
        const expected = new StripEdits(mesh);
        if (titan) {
          // The four outboard lenses share a housing in pairs. The inboard
          // muzzle beside each fist is obscured on the simplified mesh.
          const inserts = mesh.shells.filter(
            (s) =>
              Math.abs(s.lo[0]) > 19 &&
              s.lo[1] > 6 &&
              s.hi[1] < 12.3 &&
              s.hi[1] - s.lo[1] > 5,
          );
          expect(inserts).toHaveLength(4);
          expect(expected.remove(inserts.flatMap((s) => s.triangles))).toBe(
            true,
          );
          for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
            const pair = result.removals.filter((m) => m.location === arm);
            expect(pair).toHaveLength(2);
            expect(
              pair.every((m) => m.kind === 'shell' && m.reach! < 0.4),
            ).toBe(true);
            if (level === 'studio')
              expect(pair.every((m) => m.axis)).toBe(true);
            expect(result.warnings).toContain(
              'strip-unresolved:' + arm + ':front:2/3',
            );
          }
        } else {
          expect(result.removals).toHaveLength(0);
          expect(result.warnings).toContain(
            'strip-unresolved:Left Arm:front:0/2',
          );
        }
        expect(surfaceDigest(result.surfaces)).toEqual(
          surfaceDigest(expected.apply(original)),
        );
      }
      if (!titan) continue;
      const [high, low] = levels;
      const recovered = inboardLenses(high, low)!;
      expect(recovered).toBeDefined();
      for (const [source, complete] of [
        [high, recovered.high],
        [low, recovered.low],
      ]) {
        const mesh = stripMesh(source.surfaces, G.Upper);
        const inner = mesh.shells.filter(
          (s) =>
            s.lo[1] > 7 &&
            s.hi[1] < 13 &&
            s.hi[1] - s.lo[1] > 5 &&
            Math.abs(s.hi[0]) > 14 &&
            Math.abs(s.lo[0]) < 18,
        );
        expect(inner).toHaveLength(2);
        const edit = new StripEdits(mesh);
        expect(edit.remove(inner.flatMap((s) => s.triangles))).toBe(true);
        // Compare every surviving triangle, normal and material, including
        // both thumbs, the two housings and the palm behind each optic.
        expect(surfaceDigest(complete.surfaces)).toEqual(
          surfaceDigest(edit.apply(source.surfaces)),
        );
        expect(complete.removals).toHaveLength(6);
        expect(complete.warnings).toEqual([]);
      }
      const missing = new StripEdits(stripMesh(low.surfaces, G.Upper));
      const shaft = stripMesh(low.surfaces, G.Upper).shells.find(
        (s) =>
          s.lo[1] > 7 &&
          s.hi[1] < 13 &&
          s.hi[1] - s.lo[1] > 5 &&
          s.lo[0] > 15 &&
          s.hi[0] < 18,
      )!;
      expect(missing.remove(shaft.triangles)).toBe(true);
      expect(
        inboardLenses(high, { ...low, surfaces: missing.apply(low.surfaces) }),
      ).toBeUndefined();
      expect(inboardLenses(low, high)).toBeUndefined();
      expect(inboardLenses(high, high)).toBeUndefined();
      expect(
        inboardLenses({ ...high, removals: high.removals.slice(1) }, low),
      ).toBeUndefined();
    }
  },
  30000,
);
