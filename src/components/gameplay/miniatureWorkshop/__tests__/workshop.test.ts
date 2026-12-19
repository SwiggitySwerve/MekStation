/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { miniaturePalette } from '@/components/gameplay/sprites/mechMiniatureProfiles';
import {
  MechPosture,
  projectMechModel,
} from '@/components/gameplay/tabletop/mechMesh';
import { placeOnGround } from '@/components/gameplay/tabletop/mechMeshGround';
import { mechMaterialPalette } from '@/components/gameplay/tabletop/mechPalette';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { GameSide } from '@/types/gameplay';

import { buildWorkshopModel } from '../buildModel';
import { modelConfiguration, workshopRoster, indexWorkshop } from '../catalog';

const units = getNodeCanonicalUnitService().getIndexSync({
  family: 'battlemechs',
  strict: true,
});
const colors = mechMaterialPalette(
  miniaturePalette({
    side: GameSide.Player,
    isDestroyed: false,
    hasTintOverride: false,
  }),
);

it('gives each stock weight of a chassis its own body and differentiates core shapes', () => {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const identity = (u: (typeof units)[number]) => u.chassis + '|' + u.tonnage;
  const bodyIds = new Set(
    workshopRoster.map((r) => identity(byId.get(r.referenceId)!)),
  );
  expect(new Set(units.map(identity))).toEqual(bodyIds);
  const parts = new Map<string, string>();
  const collisions: string[] = [];
  for (const { referenceId, accents: _, ...body } of workshopRoster) {
    const k = JSON.stringify(body);
    if (parts.has(k)) collisions.push(parts.get(k) + ' and ' + referenceId);
    parts.set(k, referenceId);
  }
  expect(collisions).toEqual([]);
});

it('covers every exact stock chassis, tonnage and layout with one independent sculpt', () => {
  const index = indexWorkshop(units);
  const expected = new Set<string>();
  const represented = new Set<string>();
  const errors: string[] = [];
  for (const unit of units) {
    const definition = JSON.parse(
      readFileSync(path.join(process.cwd(), 'public', unit.filePath), 'utf8'),
    );
    const key =
      unit.chassis + '|' + unit.tonnage + '|' + definition.configuration;
    expected.add(key);
    const recipe = index.get(unit.chassis)?.get(unit.tonnage);
    if (
      !recipe ||
      modelConfiguration(recipe.stance) !== definition.configuration
    )
      errors.push(unit.id);
    else represented.add(recipe.referenceId);
  }
  expect(errors).toEqual([]);
  expect(represented.size).toEqual(expected.size);
  expect(represented.size).toBe(workshopRoster.length);
  expect(index.get('Daedalus')?.get(60)).not.toEqual(
    index.get('Daedalus')?.get(45),
  );
  expect(index.get('Atlas II')?.get(100)).not.toEqual(
    index.get('Atlas')?.get(100),
  );
  expect(index.has('Hidden contact')).toBe(false);
});

it('builds a distinct physical shape for each reference, independent of color and part labels', () => {
  const shapes = new Map<string, string>();
  const errors: string[] = [];
  for (const recipe of workshopRoster) {
    const parts = buildWorkshopModel(recipe);
    const shape = JSON.stringify(
      parts
        .map(({ center, size, pitch, roll, yaw, bevel }) => [
          center,
          size,
          pitch ?? 0,
          roll ?? 0,
          yaw ?? 0,
          bevel,
        ])
        .sort(),
    );
    if (shapes.has(shape))
      errors.push(shapes.get(shape) + ' = ' + recipe.referenceId);
    shapes.set(shape, recipe.referenceId);
    if (new Set(parts.map((p) => p.id)).size !== parts.length)
      errors.push('repeated part ' + recipe.referenceId);
    if (
      parts.some(
        (p) =>
          !p.size.every((v) => Number.isFinite(v) && v > 0) ||
          !p.center.every(Number.isFinite) ||
          !Number.isFinite(p.bevel),
      )
    )
      errors.push('invalid geometry ' + recipe.referenceId);
    const layout = modelConfiguration(recipe.stance);
    const footCount =
      layout === 'Tripod'
        ? 3
        : layout === 'Quad' || layout === 'QuadVee'
          ? 4
          : 2;
    if (parts.filter((p) => p.id.startsWith('foot-')).length !== footCount)
      errors.push('legs ' + recipe.referenceId);
    if (layout === 'LAM' && !parts.some((p) => p.id.startsWith('wing-')))
      errors.push('wings ' + recipe.referenceId);
    if (!parts.some((p) => p.id === 'eye'))
      errors.push('cockpit ' + recipe.referenceId);
  }
  expect(errors).toEqual([]);
  expect(shapes.size).toBeGreaterThan(0);
});

it('projects classic families, shared-name layouts, and LAMs in every posture without losing the silhouette', () => {
  const index = indexWorkshop(units);
  const outlines = new Set<string>();
  for (const chassis of [
    'Atlas',
    'Atlas II',
    'Stinger',
    'Wasp',
    'Locust',
    'Marauder',
    'Rifleman',
    'Warhammer',
    'Archer',
    'Catapult',
    'King Crab',
    'Daedalus',
    'Ares',
    'Stinger LAM',
  ]) {
    for (const entry of index.get(chassis)!.values()) {
      const parts = buildWorkshopModel(entry);
      expect(parts).toEqual(buildWorkshopModel(entry));
      for (const posture of Object.values(MechPosture)) {
        const mesh = projectMechModel(
          parts,
          { headingSteps: 2.5, twistSteps: 0, posture },
          colors,
          projectTabletopVertex,
        );
        expect(mesh.faces.length).toBeGreaterThan(0);
        expect(mesh.outline).not.toMatch(/NaN|Infinity/);
        expect(outlines.has(mesh.outline)).toBe(false);
        outlines.add(mesh.outline);
      }
    }
  }
});

it('refuses missing reference IDs and duplicate chassis and tonnage pairs', () => {
  expect(() => indexWorkshop([])).toThrow(/reference/i);
  expect(() =>
    indexWorkshop(units, [workshopRoster[0], workshopRoster[0]]),
  ).toThrow(/duplicate/i);
});

it('keeps all accents joined to the sculpt at the part bounds', () => {
  const detached: string[] = [];
  for (const recipe of workshopRoster) {
    const model = placeOnGround(
      buildWorkshopModel(recipe),
      { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
      projectTabletopVertex,
    );
    const boxes = model.parts.map(({ part, verts }) => ({
      id: part.id,
      low: [0, 1, 2].map((i) => Math.min(...verts.map((v) => v[i]))),
      high: [0, 1, 2].map((i) => Math.max(...verts.map((v) => v[i]))),
    }));
    const connected = new Set([boxes.find((b) => b.id === 'torso')!]);
    for (const box of connected) {
      for (const other of boxes) {
        if (
          !connected.has(other) &&
          box.low.every(
            (lo, i) =>
              lo <= other.high[i] + 0.1 && other.low[i] <= box.high[i] + 0.1,
          )
        )
          connected.add(other);
      }
    }
    if (connected.size !== boxes.length) detached.push(recipe.referenceId);
  }
  expect(detached).toEqual([]);
});

it('mounts flush chest plates directly without bars crossing the armor', () => {
  const atlas = indexWorkshop(units).get('Atlas')!.get(100)!;
  const parts = buildWorkshopModel(atlas);
  expect(parts.some((part) => part.id === 'accent-2')).toBe(true);
  expect(parts.map((part) => part.id)).not.toContain('socket-2');
});
