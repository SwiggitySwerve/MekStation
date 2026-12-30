/**
 * An unarmed body carries the weapons which the viewer was shown, and no
 * others. Real manifests, synthetic surfaces, no model files.
 * @spec docs/miniature-weapon-mounts.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  Facing,
  FiringArc,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';
import { logger } from '@/utils/logger';

import type { IBodyRequest } from '../requests';

import { partsFromSurfaces } from '../../miniatureAssets/decode';
import {
  loadAssetSurfaces,
  loadModel,
  loadWeapon,
} from '../../miniatureAssets/load';
import { omittedSectionsForLocations } from '../../miniatureHierarchy/sectionHierarchy';
import {
  bodySurfaces,
  bodyWithArm,
  drawnWeapons,
  fitted,
  MAD_3R,
  otherPpc,
  shapeIds,
  weaponSurfaces,
  weaponTriangles,
} from '../../miniatureSwaps/__tests__/weaponFiles.test-support';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { loadStockMounts } from '../../miniatureWorkshop/stockLoadout';
import { MechPartMaterial } from '../../tabletop/mechKitParts';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts } from '../omittedParts';
import { displayModels, type IBattleRoster } from '../requests';
import { resolveBody, resolveCustomBody } from '../resolveBody';

jest.mock('../resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureWorkshop/stockLoadout', () => ({
  loadStockMounts: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => ({
  ...jest.requireActual('../../miniatureAssets/load'),
  loadAssetSurfaces: jest.fn(),
  loadModel: jest.fn(),
  loadWeapon: jest.fn(),
}));

const design = 'marauder-mad-3r';
const recipe = workshopRoster.find((r) => r.referenceId === design)!;
const row = (id: string, name: string, location: string) => ({
  id,
  name,
  location,
  mountingArc: FiringArc.Front,
});
const ROWS = [
  row('1', 'PPC', 'LA'),
  row('2', 'Medium Laser', 'LA'),
  row('3', 'PPC', 'RA'),
  row('4', 'Medium Laser', 'RA'),
  row('5', 'AC/5', 'RT'),
];
const stock: IBodyRequest = { reference: design, tonnage: 75, weapons: ROWS };
const custom: IBodyRequest = {
  reference: 'mine',
  custom: {
    chassis: 'Marauder',
    tonnage: 75,
    configuration: 'Biped',
    equipment: [{ id: 'ppc', location: 'LEFT_ARM' }] as never,
  },
};
const signal = new AbortController().signal;
const { seatId, shapeId } = otherPpc();
/** The triangles of the MAD-3R's weapons, or of some of them. */
const all = fitted(MAD_3R);
const size = (weapons = all) => weaponTriangles(...shapeIds(weapons));
const drawn = async (request: IBodyRequest) =>
  drawnWeapons(await loadBattleParts(request, signal));

let warn: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest
    .mocked(resolveBody)
    .mockResolvedValue({ id: design, recipe, tonnage: 75 });
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
  jest.mocked(loadAssetSurfaces).mockResolvedValue(bodySurfaces());
  jest
    .mocked(loadModel)
    .mockImplementation(async (asset) =>
      partsFromSurfaces(asset.id, bodySurfaces()),
    );
  jest
    .mocked(loadWeapon)
    .mockImplementation(async ({ id }) => weaponSurfaces(id));
});
afterEach(() => warn.mockRestore());

it('draws every disclosed weapon of a stock design', async () => {
  expect(all).toHaveLength(ROWS.length);
  expect(await drawn(stock)).toBe(size());
  expect(loadModel).not.toHaveBeenCalled();
  expect(loadStockMounts).not.toHaveBeenCalled();
});

it('draws only what was disclosed, though the stock record holds more', async () => {
  jest.mocked(loadStockMounts).mockResolvedValue(
    [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM].map((location) => ({
      instanceId: location,
      equipmentId: 'ppc',
      name: 'PPC',
      location,
      isRearMounted: false,
    })),
  );
  const weapons = [{ ...ROWS[0], mountingArc: undefined }];
  expect(await drawn({ ...stock, weapons })).toBe(
    size(fitted(MAD_3R.slice(0, 1))),
  );
  expect(loadStockMounts).toHaveBeenCalledTimes(1);
});

it.each([undefined, [], [{ ...ROWS[0], location: undefined }]])(
  'loads nothing for a roster which was not disclosed',
  async (weapons) => {
    expect(
      await loadBattleParts({ ...stock, weapons }, signal),
    ).toBeUndefined();
    expect(loadAssetSurfaces).not.toHaveBeenCalled();
    expect(loadWeapon).not.toHaveBeenCalled();
  },
);

it('shows no guns on a body chosen without them', async () => {
  const request = { ...stock, appearance: 'marauder-original' };
  expect(await drawn(request)).toBe(0);
  expect(loadModel).toHaveBeenCalledTimes(1);
  expect(await drawn({ ...request, sectionLoss: true })).toBe(0);
  expect(loadWeapon).not.toHaveBeenCalled();
});

it('draws a custom loadout on the same body', async () => {
  expect(await drawn(custom)).toBe(size(fitted(MAD_3R.slice(0, 1))));
});

it('draws the shapes the player chose', async () => {
  const weaponShapes = { [seatId]: shapeId };
  const chosen = fitted(MAD_3R, weaponShapes);
  expect(shapeIds(chosen)).toContain(shapeId);
  expect(await drawn({ ...stock, weaponShapes })).toBe(size(chosen));
  expect(size(chosen)).not.toBe(size());
});

it.each([
  ['stock', stock],
  ['damaged stock', { ...stock, sectionLoss: true as const }],
  ['custom', custom],
])(
  'shows the bare body for a %s design when a weapon is missing',
  async (_, request) => {
    jest.mocked(loadWeapon).mockRejectedValue(Error('gone'));
    const unavailable = jest.fn();
    const parts = await loadBattleParts(request, signal, unavailable);
    expect(parts!.length).toBeGreaterThan(0);
    expect(drawnWeapons(parts)).toBe(0);
    expect(parts![0].assetId).toBe('marauder-original');
    expect(unavailable).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  },
);

it('takes the weapons of each lost location off without another load', async () => {
  const parts = (await loadBattleParts(
    { ...stock, sectionLoss: true },
    signal,
  ))!;
  jest.clearAllMocks();
  const left = (...lost: string[]) =>
    drawnWeapons(omittedParts(parts, omittedSectionsForLocations(lost)));
  const others = all.filter((w) => w.seat.location !== MechLocation.LEFT_ARM);
  expect(others).toHaveLength(3);
  expect(left('left_arm')).toBe(size(others));
  expect(left('left_arm', 'right_torso')).toBe(0);
  const lost = omittedSectionsForLocations(['left_arm']);
  expect(omittedParts(parts, lost)).toBe(omittedParts(parts, lost));
  expect(loadAssetSurfaces).not.toHaveBeenCalled();
  expect(loadWeapon).not.toHaveBeenCalled();
});

it('cuts a lost arm from the body with the cuts of that body', async () => {
  const body = bodyWithArm('marauder-original');
  jest.mocked(loadAssetSurfaces).mockResolvedValue(body);
  const parts = (await loadBattleParts(stock, signal))!;
  const lost = omittedSectionsForLocations(['left_arm']);
  const left = omittedParts(parts, lost)
    .filter((p) => p.skin?.indices.length)
    .map((p) => p.material);
  expect(left).toContain(MechPartMaterial.Frame);
  expect(left).not.toContain(MechPartMaterial.Trim);
});

it('keeps the cuts of all bodies out of the code the battle page starts with', () => {
  jest.isolateModules(() => {
    const cuts = jest.fn(() => ({}));
    jest.doMock('../../miniatureHierarchy/unarmedBodyCuts', cuts);
    jest.requireActual('../BattleMiniatures');
    expect(cuts).not.toHaveBeenCalled();
    jest.dontMock('../../miniatureHierarchy/unarmedBodyCuts');
  });
});

describe('the request', () => {
  const token: IMechToken = {
    unitType: TokenUnitType.Mech,
    unitId: 'one',
    side: GameSide.Player,
    name: 'Marauder',
    designation: 'A',
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isDestroyed: false,
    isSelected: false,
    isValidTarget: false,
  };
  const roster: IBattleRoster = {
    units: [{ id: 'one', side: token.side, unitRef: design, tonnage: 75 }],
    playerSide: GameSide.Player,
    fogOfWar: false,
    weapons: { one: ROWS },
  };
  const shapes = new Map([[design, { [seatId]: shapeId }]]);

  it('carries the chosen shapes of its own design, in its key too', () => {
    const [plain] = displayModels([token], roster);
    const [chosen] = displayModels([token], roster, undefined, shapes);
    expect(chosen.request).toEqual({
      ...plain.request,
      weaponShapes: shapes.get(design),
    });
    expect(chosen.key).not.toBe(plain.key);
    const others = new Map([['atlas-as7-d', shapes.get(design)!]]);
    const [other] = displayModels([token], roster, undefined, others);
    expect(other.key).toBe(plain.key);
  });

  it('gives them to no unit whose weapons were not disclosed', () => {
    const [hidden] = displayModels(
      [token],
      { ...roster, weapons: {} },
      undefined,
      shapes,
    );
    expect(hidden.request).not.toHaveProperty('weaponShapes');
  });
});
