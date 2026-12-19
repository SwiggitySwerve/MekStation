/**
 * Machined fittings on the workshop's stock weapon solids.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IMechPart } from '@/components/gameplay/tabletop/mechKitParts';

import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { workshopItems } from '@/components/gameplay/miniatureWorkshop/catalog';
import { buildEquippedModel } from '@/components/gameplay/miniatureWorkshop/loadout/equippedModel';
import { loadedMounts } from '@/components/gameplay/miniatureWorkshop/loadout/stock/loadedMounts';
import {
  MechPosture,
  normalize,
  placeOnGround,
  type V3,
} from '@/components/gameplay/tabletop/mechMeshGround';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';

import { machinedMeshes } from '../machinedSurface';
import { roundedSurfaces, type IRoundedSurface } from '../roundedSurface';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

function fitted(id: string, empty = false) {
  const item = workshopItems(workshopEntries()).find((i) =>
    i.variantIds?.includes(id),
  )!;
  const unit = getNodeCanonicalUnitService().getByIdSync(id, {
    family: 'battlemechs',
    strict: true,
  });
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(unit, id),
    true,
  );
  const equipment = empty ? [] : loadedMounts(state.equipment);
  return {
    equipment,
    parts: buildEquippedModel(item.model, { equipment, detail: 4 }),
  };
}
const pose = { headingSteps: 2, twistSteps: 1, posture: MechPosture.Standing };
const local = (p: IMechPart) => p.id.slice(p.id.lastIndexOf('/') + 1);
const instance = (p: IMechPart) => p.id.slice(4, p.id.lastIndexOf('/'));
const FLOATING = /^(?:facet|highlight|insignia|core|stud-[lr]|pin-[lr])$/;
const MECHS = [
  'atlas-as7-d',
  'marauder-mad-3r',
  'king-crab-kgc-0000',
  'rifleman-rfl-3n',
];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

it.each(MECHS)(
  '%s: machined meshes stay inside the fitting, with floaters turned into their host',
  (id) => {
    const { parts } = fitted(id);
    const before = JSON.stringify(parts);
    const meshes = machinedMeshes(parts, true);
    const surfaces = roundedSurfaces(
      placeOnGround(parts, pose, projectTabletopVertex),
      true,
    );
    expect(JSON.stringify(parts)).toBe(before);
    expect(surfaces.length).toBe(parts.length);
    surfaces.forEach((s) =>
      expect(s.indices === meshes.get(s.part)?.indices).toBe(
        meshes.has(s.part),
      ),
    );
    const solids = parts.filter(
      (p) => p.id.startsWith('fit/') && !FLOATING.test(local(p)),
    );
    let moved = 0;
    for (const [part, mesh] of meshes) {
      moved += FLOATING.test(local(part)) ? 1 : 0;
      const own = solids.filter((p) => instance(p) === instance(part));
      for (let k = 0; k < mesh.positions.length; k += 3) {
        const v = [0, 1, 2].map(
          (j) => part.center[j]! + mesh.positions[k + j]!,
        );
        const inside = own.some((b) =>
          [0, 1, 2].every(
            (j) => Math.abs(v[j]! - b.center[j]!) <= b.size[j]! / 2 + 1e-4,
          ),
        );
        if (!inside)
          throw new Error(
            `${part.id} leaves its fitting at ${v.map((x) => x.toFixed(3))}`,
          );
      }
      expect(Math.max(...mesh.indices)).toBeLessThan(mesh.positions.length / 3);
    }
    expect(moved).toBeGreaterThan(0);
  },
);

/** Mean offset of inward-facing (bore or well wall) vertices from the host centre. */
function mouth(s: IRoundedSurface, centre: V3, axis: V3): V3 {
  const sum: V3 = [0, 0, 0];
  let count = 0;
  for (let k = 0; k < s.positions.length; k += 3) {
    const d: V3 = [0, 1, 2].map((j) => s.positions[k + j]! - centre[j]!) as V3;
    const along = dot(d, axis),
      n = s.normals.subarray(k, k + 3);
    const radial: V3 = [0, 1, 2].map((j) => d[j]! - along * axis[j]!) as V3;
    if (Math.abs(dot(n, axis)) > 0.2 || dot(radial, n) >= 0) continue;
    d.forEach((x, j) => (sum[j] += x));
    count++;
  }
  return sum.map((x) => x / Math.max(1, count)) as V3;
}

it.each(MECHS)(
  '%s: every bore, bezel and launch tube opens away from its own join, rear mounts included',
  (id) => {
    const { parts, equipment } = fitted(id);
    const model = placeOnGround(parts, pose, projectTabletopVertex);
    const surfaces = roundedSurfaces(model, true);
    const at = new Map(model.parts.map((g) => [g.part.id, g.centre]));
    const meshes = machinedMeshes(parts, true);
    let checked = 0;
    for (const s of surfaces) {
      const name = local(s.part),
        fit = 'fit/' + instance(s.part) + '/';
      // The bezel and the bore liner are walled; the tube wells and the spar's own bore too.
      const host =
        name === 'facet'
          ? ['spar', 'lens', 'glass'].find((h) => at.has(fit + h))
          : name === 'spar' || /^tile-\d+$/.test(name)
            ? name
            : undefined;
      if (!meshes.has(s.part) || !host) continue;
      const centre = at.get(fit + host)!,
        join = at.get(fit + 'join')!;
      const out = normalize([0, 1, 2].map((j) => centre[j]! - join[j]!) as V3);
      const axis = normalize(model.axesOf(s.part)[1]);
      expect(dot(mouth(s, centre, axis), out)).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
    const rear = equipment.filter((m) => m.isRearMounted);
    for (const m of rear)
      if (at.has(`fit/${m.instanceId}/lens`))
        expect(
          meshes.has(parts.find((p) => p.id === `fit/${m.instanceId}/facet`)!),
        ).toBe(true);
    if (id === 'atlas-as7-d') expect(rear.length).toBeGreaterThanOrEqual(2);
  },
);

/** Fraction of triangles whose winding agrees with their vertex normals. */
function agreement(s: IRoundedSurface): number {
  let agree = 0,
    total = 0;
  const p = s.positions,
    n = s.normals,
    at = (i: number, j: number) => p[3 * i + j]!;
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [s.indices[t]!, s.indices[t + 1]!, s.indices[t + 2]!];
    const u = [0, 1, 2].map((j) => at(b, j) - at(a, j)),
      v = [0, 1, 2].map((j) => at(c, j) - at(a, j));
    const g = [
      u[1]! * v[2]! - u[2]! * v[1]!,
      u[2]! * v[0]! - u[0]! * v[2]!,
      u[0]! * v[1]! - u[1]! * v[0]!,
    ];
    if (Math.hypot(g[0]!, g[1]!, g[2]!) < 1e-9) continue;
    const m = [0, 1, 2].map(
      (j) => n[3 * a + j]! + n[3 * b + j]! + n[3 * c + j]!,
    );
    total++;
    if (dot(g, m) > 0) agree++;
  }
  return agree / total;
}

it('winds every machined surface like the loft, front and rear mounts alike', () => {
  const { parts } = fitted('atlas-as7-d');
  const meshes = machinedMeshes(parts, true);
  const surfaces = roundedSurfaces(
    placeOnGround(parts, pose, projectTabletopVertex),
    true,
  );
  const loft = agreement(
    surfaces.find(
      (s) =>
        !meshes.has(s.part) &&
        s.part.id.startsWith('fit/') &&
        local(s.part) === 'join',
    )!,
  );
  for (const s of surfaces.filter((x) => meshes.has(x.part))) {
    const a = agreement(s);
    if (loft > 0.5 ? a < 0.97 : a > 0.03)
      throw new Error(`${s.part.id} winding ${a} vs loft ${loft}`);
  }
});

it('repeated and mirrored fittings each get their own lens, bore and tubes', () => {
  const count = (id: string, name: RegExp) => {
    const { parts } = fitted(id);
    const meshes = machinedMeshes(parts, true);
    return new Set(
      [...meshes.keys()].filter((p) => name.test(local(p))).map(instance),
    ).size;
  };
  expect(count('atlas-as7-d', /^lens$/)).toBe(4);
  expect(count('rifleman-rfl-3n', /^lens$/)).toBe(4);
  expect(count('rifleman-rfl-3n', /^spar$/)).toBe(2);
  expect(count('marauder-mad-3r', /^crystal$/)).toBe(2);
  expect(count('king-crab-kgc-0000', /^spar$/)).toBe(2);
  expect(count('king-crab-kgc-0000', /^tile-\d+$/)).toBe(1);
});

it('a long autocannon keeps its narrow ribs in the rear third and tapers to the brake', () => {
  const { parts } = fitted('marauder-mad-3r');
  const spar = parts.find((p) => local(p) === 'spar')!;
  const mesh = machinedMeshes(parts, true).get(spar)!;
  const join = parts.find((p) => p.id === 'fit/' + instance(spar) + '/join')!;
  const out = Math.sign(spar.center[1] - join.center[1]);
  const R = spar.size[0] / 2,
    L = spar.size[1] / 2;
  expect(L / R).toBeGreaterThan(3);
  for (let k = 0; k < mesh.positions.length; k += 3) {
    const r = Math.hypot(mesh.positions[k]!, mesh.positions[k + 2]!),
      y = (out * mesh.positions[k + 1]!) / L;
    if (r > 0.915 * R) expect(y).toBeLessThan(-0.33);
    if (y > -0.2 && y < 0.6) expect(r).toBeLessThan(0.8 * R);
  }
});

it('keeps the loft at board level and for an empty body', () => {
  const { parts } = fitted('atlas-as7-d');
  expect(machinedMeshes(parts, false).size).toBe(0);
  expect(machinedMeshes(fitted('atlas-as7-d', true).parts, true).size).toBe(0);
  const model = placeOnGround(parts, pose, projectTabletopVertex);
  const tri = (list: readonly IRoundedSurface[]) =>
    list.reduce((n, s) => n + s.indices.length / 3, 0);
  expect(tri(roundedSurfaces(model, false))).toBeLessThan(
    tri(roundedSurfaces(model, true)),
  );
});
