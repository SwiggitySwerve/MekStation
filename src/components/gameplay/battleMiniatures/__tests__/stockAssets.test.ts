/**
 * Exercise real artist miniature loads through both client renderers and verify
 * zero blocky procedural fallback when models or disclosures are absent.
 */
import { readFileSync } from 'node:fs';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { WeightClass } from '@/types/enums/WeightClass';
import { GameSide, FiringArc } from '@/types/gameplay';

import type { IMechPart } from '../../tabletop/mechKitParts';
import type { IBodyRequest } from '../requests';

import {
  buildSculptLocalMesh,
  TABLETOP_UNITS_PER_ORBIT,
} from '../../BattleView3D/BattleView3D.sculptGeometry';
import { projectTabletopVertex } from '../../HexMapDisplay/tabletopProjection';
import { itWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import {
  availableModels,
  modelBody,
  stockModel,
} from '../../miniatureAssets/catalog';
import { assetFile, assetUrl } from '../../miniatureAssets/pack';
import { omittedSectionsForLocations } from '../../miniatureHierarchy/sectionHierarchy';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { loadStockMounts } from '../../miniatureWorkshop/stockLoadout';
import { measureMechModelBounds } from '../../tabletop/mechMesh';
import { MechPosture, placeOnGround } from '../../tabletop/mechMeshGround';
import { sculptPalette } from '../../tabletop/mechPalette';
import { paintMiniature } from '../../tabletop/miniatureRendering/paintMiniature';
import { roundedSurfaces } from '../../tabletop/miniatureRendering/roundedSurface';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts } from '../omittedParts';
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
  expect(unavailable).toHaveBeenCalled();
  unavailable.mockClear();
  // Retired 'fitted' preference resolves Automatic artist asset, never procedural.
  const fitted = await loadBattleParts(
    { ...request, appearance: 'fitted' },
    signal,
    unavailable,
  );
  expect(fitted).toBeUndefined();
  expect(unavailable).toHaveBeenCalled();
  for (const [url] of get.mock.calls)
    expect(url).toMatch(/^\/miniature(s\/atlas-original|-weapons\/)/);
});

it('returns undefined and signals retry when the artist model file cannot be fetched', async () => {
  get.mockResolvedValueOnce({ ok: false });
  const unavailable = jest.fn();
  const bare = { ...request, appearance: 'atlas-original' };
  const fallback = await loadBattleParts(bare, signal, unavailable);
  expect(unavailable).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
  expect(fallback).toBeUndefined();
});

itWithModels(
  'returns undefined for unavailable assets and renders the real artist model once available',
  async () => {
    get.mockResolvedValueOnce({ ok: false });
    const unavailable = jest.fn();
    // The body alone: its separate weapons have tests of their own.
    const bare = { ...request, appearance: 'atlas-original' };
    const fallback = await loadBattleParts(bare, signal, unavailable);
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
      { ...bare, fittings: hardware },
      signal,
    ))!;
    expect(get.mock.calls[1][0]).toBe(assetUrl(model, 'board'));
    expect(
      parts.every(
        (p) =>
          p.skin && p.id.startsWith('model/atlas-original/') && !('mount' in p),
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

/** Names every corner by where it is on the board, so that the same corner
 * keeps its name after a cut, whose parts store it with other rounding. */
function cornerNames() {
  const cells = new Map<string, { at: number[]; name: number }[]>();
  let count = 0;
  return (at: number[]): number => {
    const cell = at.map((v) => Math.floor(v * 10));
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1])
        for (const dz of [-1, 0, 1]) {
          const near = cells
            .get([cell[0] + dx, cell[1] + dy, cell[2] + dz].join())
            ?.find((c) => c.at.every((v, j) => Math.abs(v - at[j]) < 1e-3));
          if (near) return near.name;
        }
    const key = cell.join();
    cells.set(key, [...(cells.get(key) ?? []), { at, name: count }]);
    return count++;
  };
}

/** Every triangle of the parts, by the names of its corners. */
function faces(
  parts: readonly IMechPart[],
  name: (at: number[]) => number,
): Set<string> {
  const out = new Set<string>();
  for (const { skin, center, size } of parts) {
    const { positions, indices } = skin!;
    const corner = (i: number) =>
      name([0, 1, 2].map((j) => positions[3 * i + j] * size[j] + center[j]));
    for (let i = 0; i < indices.length; i += 3)
      out.add(
        [indices[i], indices[i + 1], indices[i + 2]].map(corner).sort().join(),
      );
  }
  return out;
}

// One version of each 'Mech with a body modelled for MekStation.
itWithModels.each([
  ['awesome-aws-8q', 'awesome-original', 80],
  ['banshee-bnc-3e', 'banshee-original', 95],
  ['battlemaster-blr-1g', 'battlemaster-original', 85],
  ['centurion-cn9-a', 'centurion-original', 50],
  ['cicada-cda-2a', 'cicada-original', 40],
  ['commando-com-2d', 'commando-original', 25],
  ['crusader-crd-3r', 'crusader-original', 65],
  ['dragon-drg-1n', 'dragon-original', 60],
  ['enforcer-enf-4r', 'enforcer-original', 50],
  ['grasshopper-ghr-5h', 'grasshopper-original', 70],
  ['griffin-grf-1n', 'griffin-original', 55],
  ['hatchetman-hct-3f', 'hatchetman-original', 45],
  ['hunchback-hbk-4g', 'hunchback-original', 50],
  ['phoenix-hawk-pxh-1', 'phoenix-hawk-original', 45],
  ['quickdraw-qkd-4g', 'quickdraw-original', 60],
  ['rifleman-rfl-3n', 'rifleman-original', 60],
  ['spider-sdr-5v', 'spider-original', 30],
  ['stalker-stk-3f', 'stalker-original', 85],
  ['valkyrie-vlk-qa', 'valkyrie-original', 30],
  ['vindicator-vnd-1r', 'vindicator-original', 45],
  ['zeus-zeu-6s', 'zeus-original', 80],
] as const)(
  'takes a lost arm, leg, torso side or head off %s in whole parts',
  async (design, body, tonnage) => {
    const asset = availableModels(design, tonnage).find((m) => m.id === body)!;
    const data = readFileSync('public/miniatures/' + assetFile(body, 'board'));
    get.mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array(data).buffer,
    });
    jest.mocked(resolveBody).mockResolvedValue({
      id: design,
      tonnage,
      recipe: workshopRoster.find(
        (r) => r.referenceId === modelBody(design)!.referenceId,
      )!,
    });
    const parts = (await loadBattleParts(
      {
        reference: design,
        tonnage,
        weapons: [weapon],
        appearance: asset.id,
        sectionLoss: true,
      },
      signal,
    ))!;
    const name = cornerNames();
    const intact = faces(parts, name);
    // A side torso takes its arm with it, so it has to leave less than the
    // arm alone does, or the torso itself stayed.
    const left = new Map<string, number>();
    for (const lost of [
      'left_arm',
      'right_arm',
      'left_leg',
      'right_leg',
      'left_torso',
      'right_torso',
      'head',
    ]) {
      const rest = faces(
        omittedParts(parts, omittedSectionsForLocations([lost])),
        name,
      );
      const whole = left.get(lost.replace('torso', 'arm')) ?? intact.size;
      expect([lost, rest.size < whole]).toEqual([lost, true]);
      left.set(lost, rest.size);
      // A plain plane slices a fitting and draws a cut face over the slice.
      const made = [...rest].filter((face) => !intact.has(face));
      expect([lost, made.length]).toEqual([lost, 0]);
    }
  },
  30000,
);

// A design of the player's own has no print, so it takes the default model of
// its chassis and weight.
itWithModels.each([
  ['Zeus', 80, 'zeus-zeu-6s', 'zeus-original'],
  ['Centurion', 50, 'centurion-cn9-a', 'centurion-original'],
] as const)(
  'stands a custom %s on the unarmed body',
  async (chassis, tonnage, referenceId, body) => {
    const data = readFileSync('public/miniatures/' + assetFile(body, 'board'));
    get.mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array(data).buffer,
    });
    jest
      .mocked(resolveCustomBody)
      .mockResolvedValue(
        workshopRoster.find((r) => r.referenceId === referenceId)!,
      );
    const parts = await loadBattleParts(
      {
        reference: 'custom-design',
        custom: { chassis, tonnage, configuration: 'Biped', equipment: [] },
      },
      signal,
    );
    expect([...new Set(parts?.map((part) => part.assetId))]).toEqual([body]);
  },
);
