/**
 * Exercise the map's real construction flags, shape lookup and damage cuts.
 * @spec docs/miniature-weapon-mounts.md
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { weaponStatusFromEngineWeapon } from '@/stores/weaponStatus';
import { FiringArc, GameSide } from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';

import { itWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import { stockModel } from '../../miniatureAssets/catalog';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { loadFitter } from '../../miniatureSwaps/fitter';
import { loadStockMounts } from '../../miniatureWorkshop/stockLoadout';
import { loadBattleParts, rosterMounts } from '../loadBattleParts';
import { omittedParts } from '../omittedParts';
import { displayModels } from '../requests';
import { createBodyResolver, resolveBody } from '../resolveBody';
import { STOCK_WEAPON_POINTS } from '../stockWeaponPoints';
import { publicFileFetch } from './serviceMocks.test-support';

jest.mock('../resolveBody', () => ({
  ...jest.requireActual('../resolveBody'),
  resolveBody: jest.fn(),
}));
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest
    .requireActual<typeof import('./serviceMocks.test-support')>(
      './serviceMocks.test-support',
    )
    .equipmentFileReaderMock(),
);
jest.mock('@/services/units/CanonicalUnitService', () =>
  jest
    .requireActual<typeof import('./serviceMocks.test-support')>(
      './serviceMocks.test-support',
    )
    .canonicalUnitServiceMock(),
);

const service = getNodeCanonicalUnitService();
const options = { family: 'battlemechs' as const, strict: true };
const originalFetch = global.fetch;
const get = publicFileFetch();
const signal = new AbortController().signal;

beforeAll(() => {
  const resolver = createBodyResolver({
    load: async () => service.getIndexSync(options),
  });
  jest.mocked(resolveBody).mockImplementation(resolver.resolveBody);
  global.fetch = get;
});
afterAll(() => {
  global.fetch = originalFetch;
});

function project(
  id: string,
  loss: string[],
  appearance?: string,
  shapes?: Readonly<Record<string, string>>,
) {
  const stock = service.getByIdSync(id, options)!;
  const adapted = adaptUnitFromData(stock, options);
  const [unit] = gameUnitsWithAdaptedCombatSeeds(
    [
      {
        id,
        name: stock.chassis,
        tonnage: stock.tonnage,
        unitRef: id,
        side: GameSide.Player,
        pilotRef: 'pilot',
        gunnery: 4,
        piloting: 5,
      },
    ],
    [adapted],
    [],
  );
  const state = createInitialUnitState(unit, { q: 2, r: 1 });
  const token = unitStateToToken(id, state, unit);
  const rows = adapted.weapons.map((w) =>
    weaponStatusFromEngineWeapon(w, 'unknown'),
  );
  const [model] = displayModels(
    [token],
    {
      units: [unit],
      playerSide: GameSide.Player,
      fogOfWar: false,
      weapons: { [id]: rows },
      destroyedLocations: { [id]: loss },
    },
    appearance ? new Map([[id, appearance]]) : undefined,
    shapes ? new Map([[id, shapes]]) : undefined,
  );
  return model;
}

itWithModels.each([
  [
    'cyllaros-unknown',
    MechConfiguration.QUADVEE,
    'cyllaros-original',
    'left_arm',
    SectionId.FRONT_LEFT_THIGH,
  ],
  [
    'rhino-unknown',
    MechConfiguration.QUAD,
    'rhino-original',
    'left_arm',
    SectionId.FRONT_LEFT_THIGH,
  ],
  [
    'thunder-fox-tft-f11',
    MechConfiguration.QUAD,
    'thunder-fox-torso-mounted-original',
    'head',
    SectionId.HEAD,
  ],
  [
    'ares-ars-v1a-hera',
    MechConfiguration.TRIPOD,
    'ares-l4r2-original',
    'center_leg',
    SectionId.CENTER_THIGH,
  ],
] as const)(
  'draws %s and removes only its disclosed chain',
  async (id, layout, asset, loss, root) => {
    const { request, omitted } = project(id, [loss]);
    expect(request.configuration).toBe(layout);
    expect(request.sectionLoss).toBe(true);
    expect(omitted[0]).toBe(root);
    expect(omitted).toHaveLength(root === SectionId.HEAD ? 1 : 3);
    const parts = (await loadBattleParts(request, signal))!;
    expect(new Set(parts.map((p) => p.assetId))).toEqual(new Set([asset]));
    const triangles = (items: typeof parts) =>
      items.reduce((sum, p) => sum + p.skin!.indices.length / 3, 0);
    const reads = get.mock.calls.length;
    const remainder = omittedParts(parts, omitted);
    expect(triangles(remainder)).toBeGreaterThan(0);
    expect(triangles(remainder)).toBeLessThan(triangles(parts));
    expect(omittedParts(parts, omitted)).toBe(remainder);
    expect(get.mock.calls).toHaveLength(reads);
  },
);

itWithModels.each([
  ['cyllaros-unknown', 'cyllaros-walker-configuration', 1],
  ['ares-ars-v1a-hera', 'ares-ars-v1a-hera', 5],
] as const)(
  'keeps the saved %s print intact without calibrated cuts',
  async (id, appearance, count) => {
    for (const loss of [[], ['left_torso']]) {
      const { request, omitted } = project(id, loss, appearance);
      expect(omitted).toHaveLength(loss.length ? count : 0);
      const parts = (await loadBattleParts(request, signal))!;
      expect(parts).toBeDefined();
      expect(new Set(parts.map((p) => p.assetId))).toEqual(
        new Set([appearance]),
      );
      expect(omittedParts(parts, omitted) === parts).toBe(true);
    }
  },
);

itWithModels(
  'still cuts a saved unarmed quad with measured sections',
  async () => {
    const asset = 'rhino-original';
    const { request, omitted } = project('rhino-unknown', ['right_leg'], asset);
    expect(omitted[0]).toBe(SectionId.REAR_RIGHT_THIGH);
    const parts = (await loadBattleParts(request, signal))!;
    expect(new Set(parts.map((p) => p.assetId))).toEqual(new Set([asset]));
    expect(omittedParts(parts, omitted) === parts).toBe(false);
  },
);

it('only gives an unambiguous front weapon its own Workshop point', () => {
  const design = 'malak-c-mk-oc-comminus';
  const row = {
    id: design + '-er-medium-laser-2',
    name: 'ER Medium Laser',
    location: 'RT',
    mountingArc: FiringArc.Front,
  };
  const [known] = rosterMounts([row], [], design);
  expect(known.preferredPoint).toBe('right-torso-x2');
  expect(rosterMounts([], [known], design)).toEqual([]);
  for (const other of [
    { ...row, id: row.id + '0' },
    { ...row, name: 'Small Laser' },
    { ...row, location: 'LT' },
    { ...row, mountingArc: FiringArc.Left },
    { ...row, mountingArc: FiringArc.Rear },
    { ...row, mountingArc: undefined },
  ]) {
    expect(rosterMounts([other], [], design)[0].preferredPoint).toBeUndefined();
  }
  expect(rosterMounts([row], [], 'other')[0].preferredPoint).toBeUndefined();
  expect(
    rosterMounts([row, row], [], design).map((m) => m.preferredPoint),
  ).toEqual([undefined, undefined]);
});

itWithModels.each([...STOCK_WEAPON_POINTS.keys()])(
  'keeps the Workshop points of the disclosed weapons on %s',
  async (id) => {
    const { request } = project(id, []);
    const rows = request.weapons!;
    const tons = request.tonnage!;
    const asset = stockModel(id, undefined, tons)!;
    const fit = await loadFitter(asset.id);
    const stock = await loadStockMounts(id);
    const workshop = fit(stock, tons);
    const source = rosterMounts(rows, stock, id);
    // Battle skips the stock lookup when all arcs are explicit. In that
    // case a mount keeps its combat id instead of its stock instance id.
    const needsFacing = rows.some((w) => w.mountingArc === undefined);
    const shown = rosterMounts(rows, needsFacing ? stock : [], id);
    const automatic = fit(shown, tons);
    expect(automatic.leftOff).toEqual([]);
    expect(automatic.weapons.length).toBeLessThan(workshop.weapons.length);
    for (const [weapon, occurrence, location, point] of STOCK_WEAPON_POINTS.get(
      id,
    )!) {
      const row = rows.findIndex(
        (r) => r.id === id + '-' + weapon + '-' + occurrence,
      );
      expect(row).toBeGreaterThanOrEqual(0);
      const original = workshop.weapons.find(
        (w) => w.mount.instanceId === source[row].instanceId,
      )!;
      expect(original.seat.location).toBe(location);
      expect(original.seat.id).toBe(point);
      const drawn = automatic.weapons.find((w) => w.mount === shown[row]);
      expect(drawn?.seat.id).toBe(point);
      expect(drawn?.shape.id).toBe(original.shape.id);
      expect(drawn?.options).toEqual(
        expect.arrayContaining([...original.options]),
      );
      const option = original.options[1] ?? original.shape;
      const saved = { [point]: option.id };
      const chosen = fit(shown, tons, saved);
      expect(chosen.weapons.find((w) => w.mount === shown[row])?.shape.id).toBe(
        option.id,
      );
      const selected = project(id, [], undefined, saved);
      const parts = (await loadBattleParts(selected.request, signal))!;
      expect(
        parts.reduce((sum, p) => sum + p.skin!.indices.length / 3, 0),
      ).toBe(
        chosen.weapons.reduce(
          (sum, w) => sum + w.shape.board.triangles,
          asset.board.triangles,
        ),
      );
    }
  },
);
