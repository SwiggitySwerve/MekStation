/**
 * Exercise real artist miniature loads through both client renderers and verify
 * zero blocky procedural fallback when models or disclosures are absent.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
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
import { resolveBody, resolveCustomBody } from '../resolveBody';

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

it('returns undefined (tactical token) for missing, empty, unmappable or revoked equipment authorizations', async () => {
  for (const weapons of [
    undefined,
    [],
    [{ ...weapon, location: undefined }],
    [{ ...weapon, location: 'unknown' }],
  ]) {
    const parts = await loadBattleParts({ ...request, weapons }, signal);
    expect(parts).toBeUndefined();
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
    expect(await loadBattleParts(visible, signal)).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
    const parts = await loadBattleParts({ ...visible, weapons: [] }, signal);
    expect(parts?.[0]?.assetId).toBe(asset.id);
    expect(get).toHaveBeenCalledTimes(1);
    expect(loadStockMounts).not.toHaveBeenCalled();
  },
);

it('never falls back to procedural sculpture for custom snapshots or retired fitted preferences when artist files cannot be fetched', async () => {
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
  get.mockResolvedValue({ ok: false });
  const custom = {
    chassis: 'Atlas',
    tonnage: 100,
    configuration: 'Biped' as const,
    equipment: [],
  };
  const unavailable = jest.fn();
  const bare = await loadBattleParts(
    { ...request, custom },
    signal,
    unavailable,
  );
  expect(bare).toBeUndefined();
  expect(unavailable).toHaveBeenCalledTimes(1);
  // Retired 'fitted' preference resolves Automatic artist asset, never procedural.
  const fitted = await loadBattleParts(
    { ...request, appearance: 'fitted' },
    signal,
    unavailable,
  );
  expect(fitted).toBeUndefined();
  expect(unavailable).toHaveBeenCalledTimes(2);
  expect(get).toHaveBeenCalledTimes(2);
});

it('returns undefined and signals retry when the artist model file cannot be fetched', async () => {
  get.mockResolvedValueOnce({ ok: false });
  const unavailable = jest.fn();
  const fallback = await loadBattleParts(request, signal, unavailable);
  expect(unavailable).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
  expect(fallback).toBeUndefined();
});

itWithModels(
  'returns undefined for unavailable assets and renders the real artist model once available',
  async () => {
    get.mockResolvedValueOnce({ ok: false });
    const unavailable = jest.fn();
    const fallback = await loadBattleParts(request, signal, unavailable);
    expect(unavailable).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(1);
    expect(fallback).toBeUndefined();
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
