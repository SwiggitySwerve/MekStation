/**
 * The battle map gives the weapons it seats their catalog tonnage, on bodies
 * with a measured bore only, as the customizer's unit store already does.
 * Synthetic two-bore arms with the JagerMech's sizes, and a seat without a
 * bore as on the real body, so no model files.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { FiringArc } from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import type { IMiniatureSurface } from '../../miniatureAssets/format';
import type { IMountBodyFiles } from '../../miniatureAssets/pack';
import type { IChassisHardpointTable } from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from '../requests';

import { assembleCustomMount } from '../../miniatureAssets/assembleCustomMount';
import { mountBodyForBase } from '../../miniatureAssets/catalog';
import { loadBodySurfaces } from '../../miniatureAssets/load';
import { surfaceDigest } from '../../miniatureAssets/surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '../../miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import {
  omittedSectionsForLocations,
  SECTION_TREE,
  SectionId,
} from '../../miniatureHierarchy/sectionHierarchy';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { loadStockMounts } from '../../miniatureWorkshop/stockLoadout';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts, registerArtistSurfaces } from '../omittedParts';
import { resolveBody, resolveCustomBody } from '../resolveBody';

jest.mock('../resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureWorkshop/stockLoadout', () => ({
  loadStockMounts: jest.fn(),
}));
jest.mock('../../miniatureAssets/catalog', () => ({
  ...jest.requireActual('../../miniatureAssets/catalog'),
  mountBodyForBase: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => ({
  ...jest.requireActual('../../miniatureAssets/load'),
  loadBodySurfaces: jest.fn(),
}));
jest.mock('../../miniatureHierarchy/preparedHardpointRegistry', () => ({
  PREPARED_HARDPOINTS: { table: jest.fn() },
}));
jest.mock('../../miniatureAssets/assembleCustomMount', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/assembleCustomMount')
  >('../../miniatureAssets/assembleCustomMount');
  return { assembleCustomMount: jest.fn(actual.assembleCustomMount) };
});
jest.mock('../omittedParts', () => {
  const actual =
    jest.requireActual<typeof import('../omittedParts')>('../omittedParts');
  return {
    ...actual,
    registerArtistSurfaces: jest.fn(actual.registerArtistSurfaces),
  };
});

/** How often the board loaded the equipment lookup, and what a load does. */
const lookup = { loads: 0, fail: false, onLoad: () => {} };
function watchLookupLoads() {
  // The assembler's own imports already hold the lookup. After a registry
  // reset, only a load that the board asks for runs this factory again.
  jest.resetModules();
  Object.assign(lookup, { loads: 0, fail: false, onLoad: () => {} });
  jest.doMock('@/utils/construction/equipmentBVResolver', () => {
    lookup.loads += 1;
    lookup.onLoad();
    if (lookup.fail) throw new Error('lookup chunk unavailable');
    return jest.requireActual('@/utils/construction/equipmentBVResolver');
  });
}

const released = jest.requireActual<
  typeof import('../../miniatureHierarchy/preparedHardpointRegistry')
>('../../miniatureHierarchy/preparedHardpointRegistry').PREPARED_HARDPOINTS;

const assemble = jest.mocked(assembleCustomMount);
const register = jest.mocked(registerArtistSurfaces);

function plainSeat(
  location: MechLocation,
  section: SectionId,
  id: string,
  x: number,
  z: number,
) {
  return {
    id,
    location,
    section,
    group: MechPartGroup.Upper,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT as const,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin: [x, 4, z] as const, scale: 1 },
    },
  };
}

function bore(
  location: MechLocation,
  section: SectionId,
  id: string,
  size: number,
  x: number,
  z: number,
) {
  return {
    ...plainSeat(location, section, id, x, z),
    barrelFit: { width: size, height: size, front: 5 },
  };
}

const twoBores: IChassisHardpointTable = {
  version: 1,
  chassisId: 'jagermech-rangefinder',
  configuration: MechConfiguration.BIPED,
  source: ChassisSource.GALLERY_CANDIDATE,
  sections: SECTION_TREE.map((s) => s.id),
  joints: [],
  hardpoints: [
    plainSeat(
      MechLocation.CENTER_TORSO,
      SectionId.CENTER_TORSO,
      'ct-plain',
      0,
      36,
    ),
    bore(
      MechLocation.LEFT_ARM,
      SectionId.LEFT_FOREARM,
      'la-big',
      4.29,
      -12,
      38,
    ),
    bore(
      MechLocation.LEFT_ARM,
      SectionId.LEFT_FOREARM,
      'la-small',
      1.93,
      -12,
      32,
    ),
    bore(
      MechLocation.RIGHT_ARM,
      SectionId.RIGHT_FOREARM,
      'ra-big',
      4.29,
      12,
      38,
    ),
    bore(
      MechLocation.RIGHT_ARM,
      SectionId.RIGHT_FOREARM,
      'ra-small',
      1.93,
      12,
      32,
    ),
  ],
};

const bodySurfaces: readonly IMiniatureSurface[] = surfaces(
  sculpt(MountLevel.Board, (f) => {
    f.block('ct', MechPartMaterial.Armor, [0, 0, 36], [8, 8, 12], 0.4, 0.1);
    f.block('la', MechPartMaterial.Armor, [-12, 0, 35], [5, 5, 10], 0.3, 0.1);
    f.block('ra', MechPartMaterial.Armor, [12, 0, 35], [5, 5, 10], 0.3, 0.1);
  }),
  MechPartGroup.Upper,
);
const bareBody = { id: 'jagermech-bare' } as IMountBodyFiles;

const design = 'jagermech-jm6-s';
const recipe = workshopRoster.find((r) => r.referenceId === design)!;

const custom = (
  equipment: readonly { id: string; location: string; name: string }[],
): IBodyRequest => ({
  reference: design,
  custom: {
    chassis: 'JagerMech',
    tonnage: 65,
    configuration: 'Biped',
    equipment: equipment as NonNullable<IBodyRequest['custom']>['equipment'],
  },
});

const row = (
  id: string,
  name: string,
  location: string,
  mountingArc?: FiringArc,
) => ({ id, name, location, mountingArc });

const damagedStock = (
  weapons: NonNullable<IBodyRequest['weapons']>,
): IBodyRequest => ({
  reference: design,
  tonnage: 65,
  sectionLoss: true,
  weapons,
});

/** The loadout handed to the one assembly and to the section-loss memo. */
function seated() {
  expect(assemble).toHaveBeenCalledTimes(1);
  expect(register).toHaveBeenCalledTimes(1);
  const source = register.mock.calls[0][1];
  if (source.kind !== 'custom') throw new Error('expected a custom assembly');
  const loadout = assemble.mock.calls[0][0].loadout;
  expect(source.loadout).toBe(loadout);
  return loadout;
}

const weights = (loadout: readonly IMiniatureMount[]) =>
  loadout.map((mount) => [mount.equipmentId, mount.weight]);

const signal = new AbortController().signal;

let warn: jest.SpyInstance | undefined;
// Here, so a failed check cannot leave the logger silenced.
afterEach(() => warn?.mockRestore());

beforeEach(() => {
  jest.clearAllMocks();
  watchLookupLoads();
  jest.mocked(resolveBody).mockResolvedValue({
    id: design,
    recipe,
    tonnage: 65,
  });
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
  jest.mocked(loadStockMounts).mockResolvedValue([]);
  jest.mocked(mountBodyForBase).mockReturnValue(bareBody);
  jest.mocked(loadBodySurfaces).mockResolvedValue(bodySurfaces);
  jest.mocked(PREPARED_HARDPOINTS.table).mockReturnValue(twoBores);
});

it('gives a custom unit its catalog tonnage, and keeps the list for a section loss', async () => {
  const parts = await loadBattleParts(
    custom([
      { id: 'ac-5', location: 'LEFT_ARM', name: 'AC/5' },
      { id: 'medium-laser', location: 'LEFT_ARM', name: 'Medium Laser' },
      { id: 'gauss-rifle', location: 'RIGHT_ARM', name: 'Gauss Rifle' },
      { id: 'large-laser', location: 'RIGHT_ARM', name: 'Large Laser' },
    ]),
    signal,
  );
  expect(parts?.length).toBeGreaterThan(0);
  const loadout = seated();
  expect(weights(loadout)).toEqual([
    ['ac-5', 8],
    ['medium-laser', 1],
    ['gauss-rifle', 15],
    ['large-laser', 5],
  ]);

  omittedParts(parts!, omittedSectionsForLocations(['left_arm']));
  expect(assemble).toHaveBeenCalledTimes(2);
  expect(assemble.mock.calls[1][0].loadout).toBe(loadout);
});

it('gives a stock unit its catalog tonnage after a section loss', async () => {
  const parts = await loadBattleParts(
    damagedStock([
      row('one', 'AC/5', 'LA', FiringArc.Front),
      row('two', 'AC/2', 'RA', FiringArc.Front),
    ]),
    signal,
  );
  expect(parts?.length).toBeGreaterThan(0);
  expect(weights(seated())).toEqual([
    ['AC/5', 8],
    ['AC/2', 6],
  ]);
});

it('gives the tonnage where every measured bore was moved', async () => {
  // A move drops the barrel measured at the old place, but the seat choice
  // still goes by it.
  const moved = twoBores.hardpoints.map((seat) => {
    if (!('barrelFit' in seat)) return seat;
    const { barrelFit: _, ...rest } = seat;
    return {
      ...rest,
      moved: { from: [0, 0, 0] as const, why: 'nearer the arm', was: seat },
    };
  });
  jest
    .mocked(PREPARED_HARDPOINTS.table)
    .mockReturnValue({ ...twoBores, hardpoints: moved });
  await loadBattleParts(
    damagedStock([row('one', 'AC/5', 'LA', FiringArc.Front)]),
    signal,
  );
  expect(weights(seated())).toEqual([['AC/5', 8]]);
});

it('keeps a known weight and replaces a 0', async () => {
  const mount = {
    instanceId: 'stock',
    equipmentId: 'ac-5',
    name: 'AC/5',
    location: MechLocation.LEFT_ARM,
    isRearMounted: false,
  };
  jest.mocked(loadStockMounts).mockResolvedValue([
    { ...mount, weight: 12 },
    { ...mount, location: MechLocation.RIGHT_ARM, weight: 0 },
  ]);
  await loadBattleParts(
    damagedStock([row('one', 'AC/5', 'LA'), row('two', 'AC/5', 'RA')]),
    signal,
  );
  expect(weights(seated())).toEqual([
    ['ac-5', 12],
    ['ac-5', 8],
  ]);
});

it('looks the tonnage up by id, not by a name that two tech bases share', async () => {
  await loadBattleParts(
    custom([
      { id: 'clan-gauss-rifle', location: 'LEFT_ARM', name: 'Gauss Rifle' },
      { id: 'gauss-rifle', location: 'RIGHT_ARM', name: 'Gauss Rifle' },
    ]),
    signal,
  );
  expect(weights(seated())).toEqual([
    ['clan-gauss-rifle', 12],
    ['gauss-rifle', 15],
  ]);
});

it('leaves an id that is not in the catalog unknown', async () => {
  await loadBattleParts(
    custom([
      { id: 'not-in-any-catalog', location: 'LEFT_ARM', name: 'Mystery Gun' },
      { id: 'ac-5', location: 'LEFT_ARM', name: 'AC/5' },
    ]),
    signal,
  );
  expect(weights(seated())).toEqual([
    ['not-in-any-catalog', undefined],
    ['ac-5', 8],
  ]);
});

it('still returns a miniature, tonnage unknown, when the lookup cannot load', async () => {
  lookup.fail = true;
  warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  const unavailable = jest.fn();
  const parts = await loadBattleParts(
    custom([{ id: 'ac-5', location: 'LEFT_ARM', name: 'AC/5' }]),
    signal,
    unavailable,
  );
  expect(lookup.loads).toBe(1);
  expect(parts?.length).toBeGreaterThan(0);
  expect(weights(seated())).toEqual([['ac-5', undefined]]);
  expect(unavailable).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('weapon tonnage'));
});

it('assembles nothing when the request is aborted while the lookup loads', async () => {
  const controller = new AbortController();
  lookup.onLoad = () => controller.abort();
  const parts = await loadBattleParts(
    custom([{ id: 'ac-5', location: 'LEFT_ARM', name: 'AC/5' }]),
    controller.signal,
  );
  expect(lookup.loads).toBe(1);
  expect(parts).toBeUndefined();
  expect(assemble).not.toHaveBeenCalled();
});

it.each(['wasp-wsp-1l', 'panther-alley-cat-1', 'catapult-cplt-c1'])(
  'never loads the lookup for the released %s table, and assembles it as before',
  async (baseId) => {
    const table = released.table(baseId)!;
    jest.mocked(PREPARED_HARDPOINTS.table).mockReturnValue(table);
    const equipment = [
      { id: 'medium-laser', location: 'LEFT_ARM', name: 'Medium Laser' },
      { id: 'ac-5', location: 'RIGHT_ARM', name: 'AC/5' },
    ];
    await loadBattleParts(custom(equipment), signal);
    const loadout = seated();
    expect(lookup.loads).toBe(0);
    expect(weights(loadout)).toEqual([
      ['medium-laser', undefined],
      ['ac-5', undefined],
    ]);

    const assembled = assemble.mock.results[0].value;
    const before = assemble({
      assetId: bareBody.id,
      level: 'board',
      bodySurfaces,
      table,
      tonnage: 65,
      loadout: [
        {
          instanceId: '0',
          equipmentId: 'medium-laser',
          name: 'Medium Laser',
          location: MechLocation.LEFT_ARM,
        },
        {
          instanceId: '1',
          equipmentId: 'ac-5',
          name: 'AC/5',
          location: MechLocation.RIGHT_ARM,
        },
      ],
    });
    expect(assembled.placements).toEqual(before.placements);
    expect(surfaceDigest(assembled.surfaces)).toBe(
      surfaceDigest(before.surfaces),
    );
  },
);
