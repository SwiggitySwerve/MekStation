/**
 * Exercise a real conversion through both client renderers using local bytes.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { WeightClass } from '@/types/enums/WeightClass';
import { GameSide, FiringArc } from '@/types/gameplay';

import type { IBodyRequest } from '../requests';

import {
  buildSculptLocalMesh,
  TABLETOP_UNITS_PER_ORBIT,
} from '../../BattleView3D/BattleView3D.sculptGeometry';
import { projectTabletopVertex } from '../../HexMapDisplay/tabletopProjection';
import { itWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import { stockModel } from '../../miniatureAssets/catalog';
import { assetFile, assetUrl } from '../../miniatureAssets/pack';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { loadStockMounts } from '../../miniatureWorkshop/stockLoadout';
import { measureMechModelBounds } from '../../tabletop/mechMesh';
import { MechPosture, placeOnGround } from '../../tabletop/mechMeshGround';
import { sculptPalette } from '../../tabletop/mechPalette';
import { paintMiniature } from '../../tabletop/miniatureRendering/paintMiniature';
import { roundedSurfaces } from '../../tabletop/miniatureRendering/roundedSurface';
import { loadBattleParts } from '../loadBattleParts';
import { recordedMounts } from '../recordedFittings';
import { resolveBody, resolveCustomBody } from '../resolveBody';

jest.mock('../recordedFittings', () => {
  const actual = jest.requireActual<typeof import('../recordedFittings')>(
    '../recordedFittings',
  );
  return { ...actual, recordedMounts: jest.fn(actual.recordedMounts) };
});
jest.mock('../resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureWorkshop/stockLoadout', () => ({
  loadStockMounts: jest.fn(),
}));
const weapon = {
  id: 'one',
  name: 'Medium Laser',
  location: 'CT',
  mountingArc: FiringArc.Front,
};
const disclosedFitting = expect.objectContaining({
  mount: expect.objectContaining({ instanceId: weapon.id }),
});
const signal = new AbortController().signal;
const id = 'atlas-as7-d';
const recipe = workshopRoster.find((r) => r.referenceId === id)!;
const request: IBodyRequest = {
  reference: id,
  tonnage: 100,
  weapons: [weapon],
};
const hardware = [4, 5, 6].map((slotIndex) => ({
  location: MechLocation.RIGHT_ARM,
  slotIndex,
  name: 'Hatchet',
}));
const pose = { headingSteps: 1, twistSteps: -1, posture: MechPosture.Standing };
const oldFetch = global.fetch;
const get = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  get.mockReset();
  global.fetch = get;
  jest.mocked(resolveBody).mockResolvedValue({ id, recipe, tonnage: 100 });
});
afterEach(() => {
  global.fetch = oldFetch;
});

it('keeps missing, empty, unmappable and revoked equipment authorizations off the fixed model path', async () => {
  for (const weapons of [
    undefined,
    [],
    [{ ...weapon, location: undefined }],
    [{ ...weapon, location: 'unknown' }],
  ]) {
    const parts = await loadBattleParts({ ...request, weapons }, signal);
    expect(parts?.length).toBeGreaterThan(0);
    expect(parts?.some((p) => p.id.startsWith('model/'))).toBe(false);
  }
  expect(
    await loadBattleParts({ ...request, weight: WeightClass.LIGHT }, signal),
  ).toBeUndefined();
  const controller = new AbortController();
  controller.abort();
  expect(await loadBattleParts(request, controller.signal)).toBeUndefined();
  jest.mocked(resolveBody).mockResolvedValueOnce(undefined);
  expect(await loadBattleParts(request, signal)).toBeUndefined();
  expect(get).not.toHaveBeenCalled();
  expect(loadStockMounts).not.toHaveBeenCalled();
});
itWithModels(
  'accepts a disclosed empty roster only when the stock combat profile is itself unarmed',
  async () => {
    const design = 'powerman-sc-xi-loadermech';
    const asset = stockModel(design)!;
    const raw = readFileSync(
      'public/miniatures/' + assetFile(asset.id, 'board'),
    );
    get.mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array(raw).buffer,
    });
    const ref = workshopRoster.find((r) => r.referenceId === design)!;
    jest
      .mocked(resolveBody)
      .mockResolvedValue({ id: design, recipe: ref, tonnage: 35 });
    const visible = { reference: design, tonnage: 35 };
    await loadBattleParts(visible, signal);
    expect(get).not.toHaveBeenCalled();
    const parts = await loadBattleParts({ ...visible, weapons: [] }, signal);
    expect(parts?.[0]?.assetId).toBe(asset.id);
    expect(get).toHaveBeenCalledTimes(1);
    expect(loadStockMounts).not.toHaveBeenCalled();
  },
);
it('keeps custom snapshots and the explicit fitted preference in the equipment renderer', async () => {
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
  const custom = {
    chassis: 'Atlas',
    tonnage: 100,
    configuration: 'Biped' as const,
    equipment: [],
  };
  const bare = await loadBattleParts({ ...request, custom }, signal);
  const fitted = await loadBattleParts(
    { ...request, appearance: 'fitted' },
    signal,
  );
  expect(bare?.some((p) => p.id.startsWith('model/'))).toBe(false);
  expect(fitted).toContainEqual(disclosedFitting);
  expect(get).not.toHaveBeenCalled();
});
it('uses the same placement rule for recorded jets in both board views and drops an incomplete pair', async () => {
  const fittings = [2, 3, 4, 5].map((slotIndex) => ({
    location: MechLocation.RIGHT_TORSO,
    slotIndex,
    name: 'Improved Jump Jet',
  }));
  const fitted = { ...request, appearance: 'fitted', fittings };
  const parts = await loadBattleParts(fitted, signal);
  const jets = new Set(
    parts?.flatMap((part) =>
      'mount' in part && part.id.startsWith('fit/source:') ? [part.mount] : [],
    ),
  );
  expect(jets.size).toBe(2);
  expect([...jets]).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ slots: [2, 3] }),
      expect.objectContaining({ slots: [4, 5] }),
    ]),
  );
  const odd = await loadBattleParts(
    { ...fitted, fittings: fittings.slice(1) },
    signal,
  );
  expect(odd?.some((part) => part.id.startsWith('fit/source:'))).toBe(false);
  expect(loadStockMounts).not.toHaveBeenCalled();
});
it('keeps the disclosed weapon model and offers retry when an optional fitting cannot load', async () => {
  jest.mocked(recordedMounts).mockRejectedValueOnce(new Error('offline'));
  const unavailable = jest.fn();
  const parts = await loadBattleParts(
    { ...request, appearance: 'fitted', fittings: hardware },
    signal,
    unavailable,
  );
  expect(parts).toContainEqual(disclosedFitting);
  expect(unavailable).toHaveBeenCalledTimes(1);
  expect(get).not.toHaveBeenCalled();
});
it('adds a single recorded hatchet to the fitted model and no other stock equipment', async () => {
  const parts = await loadBattleParts(
    {
      ...request,
      appearance: 'fitted',
      fittings: [
        ...hardware,
        { location: MechLocation.HEAD, slotIndex: 0, name: 'CASE' },
        { location: MechLocation.RIGHT_ARM, slotIndex: 7, name: 'AC/20' },
      ],
    },
    signal,
  );
  const mounts =
    parts?.flatMap((part) => ('mount' in part ? [part.mount] : [])) ?? [];
  expect(mounts).toContainEqual(
    expect.objectContaining({
      name: 'Hatchet',
      location: MechLocation.RIGHT_ARM,
      slots: [4, 5, 6],
    }),
  );
  expect(new Set(mounts).size).toBe(2);
  expect(loadStockMounts).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
  const hidden = await loadBattleParts(
    { reference: id, fittings: hardware },
    signal,
  );
  expect(hidden?.some((part) => 'mount' in part)).toBe(false);
});
// Needs no model files: this is the state of a checkout or an install where
// the model pack has not been downloaded.
it('draws the built-in model with the disclosed fittings when the model file cannot be fetched', async () => {
  get.mockResolvedValueOnce({ ok: false });
  const unavailable = jest.fn();
  const fallback = await loadBattleParts(request, signal, unavailable);
  expect(unavailable).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
  expect(fallback?.length).toBeGreaterThan(0);
  expect(fallback?.some((part) => part.id.startsWith('model/'))).toBe(false);
  expect(fallback).toContainEqual(disclosedFitting);
});
itWithModels(
  'falls back to disclosed fittings for unavailable assets and never draws additional procedural weapons',
  async () => {
    get.mockResolvedValueOnce({ ok: false });
    const unavailable = jest.fn();
    const fallback = await loadBattleParts(request, signal, unavailable);
    expect(unavailable).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(1);
    expect(fallback).toContainEqual(disclosedFitting);
    const model = stockModel(id)!;
    const data = readFileSync(
      'public/miniatures/' + assetFile(model.id, 'board'),
    );
    get.mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array(data).buffer,
    });
    const parts = (await loadBattleParts(
      { ...request, fittings: hardware },
      signal,
    ))!;
    expect(get.mock.calls[1][0]).toBe(assetUrl(model, 'board'));
    expect(
      parts.every(
        (p) => p.skin && p.id.startsWith('model/atlas-r3/') && !('mount' in p),
      ),
    ).toBe(true);
    expect(loadStockMounts).not.toHaveBeenCalled();
    const mesh = buildSculptLocalMesh(parts, pose);
    const triangles = Object.values(mesh.buckets).reduce(
      (n, m) => n + m.indices.length / 3,
      0,
    );
    expect(triangles).toBe(model.board.triangles);
    expect(mesh.top * TABLETOP_UNITS_PER_ORBIT).toBeCloseTo(54 * 1.02, 3);
    const ground = placeOnGround(parts, pose, projectTabletopVertex);
    const paint = paintMiniature(
      ground,
      sculptPalette(GameSide.Player, false),
      2,
    );
    expect(paint.rgba.some((v, i) => i % 4 === 3 && v === 255)).toBe(true);
    for (const posture of Object.values(MechPosture)) {
      const p = { ...pose, posture };
      const m = placeOnGround(parts, p, projectTabletopVertex);
      const expected = {
        minX: Infinity,
        minY: Infinity,
        maxX: -Infinity,
        maxY: -Infinity,
      };
      for (const s of roundedSurfaces(m, false)) {
        const points = s.positions;
        for (let i = 0; i < points.length; i += 3) {
          const [x, y] = m.toScreen([points[i], points[i + 1], points[i + 2]]);
          expected.minX = Math.min(expected.minX, x);
          expected.maxX = Math.max(expected.maxX, x);
          expected.minY = Math.min(expected.minY, y);
          expected.maxY = Math.max(expected.maxY, y);
        }
      }
      expect(measureMechModelBounds(parts, p, projectTabletopVertex)).toEqual(
        expected,
      );
    }
  },
);
