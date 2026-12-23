/**
 * A gallery body in the pack is a bare mesh with its connection points in the
 * same file. The battle map draws every stock version without a print of its
 * own, and every custom one, from that single body. Synthetic bodies, no
 * model files.
 */
import { sha256 } from 'js-sha256';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { FiringArc } from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import type { MiniatureLevel } from '../../miniatureAssets/format';
import type { IMountBodyFiles } from '../../miniatureAssets/pack';
import type { IChassisHardpointTable } from '../../miniatureHierarchy/hardpoints';
import type { IBodyRequest } from '../requests';

import { mountBodyForBase } from '../../miniatureAssets/catalog';
import { encodeMiniature } from '../../miniatureAssets/encode';
import { loadLiveBody } from '../../miniatureAssets/liveBody';
import { loadModel } from '../../miniatureAssets/load';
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
import {
  SECTION_TREE,
  SectionId,
} from '../../miniatureHierarchy/sectionHierarchy';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { loadBattleParts } from '../loadBattleParts';
import { resolveBody, resolveCustomBody } from '../resolveBody';

jest.mock('../resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureAssets/catalog', () => ({
  ...jest.requireActual('../../miniatureAssets/catalog'),
  mountBodyForBase: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  return {
    ...actual,
    loadModel: jest.fn(async () => [
      { id: 'print', center: [0, 0, 0], size: [1, 1, 1] },
    ]),
  };
});

const print = 'orion-on1-k';
const id = print + '-bare';

/** One seat per side torso, at a height that differs by detail level. */
function table(level: MiniatureLevel): IChassisHardpointTable {
  const z = level === 'board' ? 36 : 37;
  const seat = (
    seatId: string,
    location: MechLocation,
    section: SectionId,
    x: number,
  ) => ({
    id: seatId,
    location,
    section,
    group: MechPartGroup.Upper,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT as const,
      seatId,
      rest: { ...IDENTITY_FRAME, origin: [x, 4, z] as const, scale: 1 },
    },
  });
  return {
    version: 1,
    chassisId: print,
    configuration: MechConfiguration.BIPED,
    source: ChassisSource.GALLERY_CANDIDATE,
    sections: SECTION_TREE.map((s) => s.id),
    joints: [],
    hardpoints: [
      seat('lt-front', MechLocation.LEFT_TORSO, SectionId.LEFT_TORSO, -5),
      seat('rt-front', MechLocation.RIGHT_TORSO, SectionId.RIGHT_TORSO, 5),
    ],
  };
}

const block = (name: MountLevel, group: MechPartGroup, z: number) =>
  surfaces(
    sculpt(name, (f) => {
      f.block('b', MechPartMaterial.Armor, [0, 0, z], [16, 8, 12], 0.4, 0.1);
    }),
    group,
  );

/** The two files of a gallery body, as the pack tool writes them. */
function packed(change?: (t: IChassisHardpointTable) => unknown) {
  const files = new Map<string, Buffer>();
  const level = (name: MountLevel) => {
    const body = [
      ...block(name, MechPartGroup.Lower, 10),
      ...block(name, MechPartGroup.Upper, 36),
    ];
    const sourceHash = surfaceDigest(body);
    const points = change ? change(table(name)) : table(name);
    const bytes = encodeMiniature(body, {
      id,
      level: name,
      sourceHash,
      credit: 'test',
      points: points as IChassisHardpointTable,
    });
    files.set(id + '.' + name + '.glb', bytes);
    return {
      sha256: sha256(bytes),
      bytes: bytes.length,
      surfaceHash: sourceHash,
    };
  };
  const body: IMountBodyFiles = {
    id,
    baseId: print,
    board: level(MountLevel.Board),
    studio: level(MountLevel.Studio),
    points: true,
  };
  return { body, files };
}

/** The browser's fetch, answered from the staged files. */
function serve({ body, files }: ReturnType<typeof packed>) {
  jest
    .mocked(mountBodyForBase)
    .mockImplementation((base) => (base === print ? body : undefined));
  global.fetch = jest.fn(async (url: string) => {
    const file = files.get(url.split('/').pop()!.split('?')[0]);
    return {
      ok: !!file,
      arrayBuffer: async () => new Uint8Array(file!).buffer,
    };
  }) as unknown as typeof fetch;
}

const recipe = workshopRoster.find((r) => r.referenceId === print)!;
const stock = (
  design: string,
  more: Partial<IBodyRequest> = {},
): IBodyRequest => {
  jest
    .mocked(resolveBody)
    .mockResolvedValue({ id: design, recipe, tonnage: 75 });
  return {
    reference: design,
    tonnage: 75,
    weapons: [
      {
        id: 'one',
        name: 'LRM 15',
        location: 'LT',
        mountingArc: FiringArc.Front,
      },
      {
        id: 'two',
        name: 'AC/10',
        location: 'RT',
        mountingArc: FiringArc.Front,
      },
    ],
    ...more,
  };
};
const signal = new AbortController().signal;
const drawn = async (request: IBodyRequest) =>
  (await loadBattleParts(request, signal))!;
const assetOf = (parts: Awaited<ReturnType<typeof drawn>>) =>
  (parts[0] as { assetId?: string }).assetId;
const triangles = (parts: Awaited<ReturnType<typeof drawn>>) =>
  parts.reduce(
    (n, p) =>
      n +
      ((p as { skin?: { indices: Uint32Array } }).skin?.indices.length ?? 0),
    0,
  );

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
});

it('reads the connection points of each level from its own file', async () => {
  const pack = packed();
  serve(pack);
  for (const level of ['board', 'studio'] as const) {
    const live = await loadLiveBody(pack.body, level, signal);
    expect(live?.table).toEqual(table(level));
    expect(live?.surfaces.length).toBeGreaterThan(0);
  }
});

it('refuses a body whose points are missing or belong to another print', async () => {
  for (const change of [
    () => undefined,
    (t: IChassisHardpointTable) => ({ ...t, chassisId: 'atlas-as7-d' }),
    (t: IChassisHardpointTable) => ({ ...t, version: 2 }),
  ]) {
    const pack = packed(change);
    serve(pack);
    await expect(loadLiveBody(pack.body, 'board', signal)).rejects.toThrow(
      /connection points/,
    );
  }
});

it('draws a stock version without its own print from the bare body', async () => {
  serve(packed());
  const armed = await drawn(stock('orion-on1-m'));
  expect(assetOf(armed)).toBe(id);
  expect(loadModel).not.toHaveBeenCalled();
  const one = await drawn(
    stock('orion-on1-m', { weapons: stock('orion-on1-m').weapons!.slice(1) }),
  );
  expect(triangles(armed)).toBeGreaterThan(triangles(one));
});

it('keeps the artist print of its own version, and a chosen one', async () => {
  serve(packed());
  await drawn(stock(print));
  await drawn(stock('orion-on1-m', { appearance: print }));
  expect(global.fetch).not.toHaveBeenCalled();
  expect(jest.mocked(loadModel).mock.calls.map(([asset]) => asset.id)).toEqual([
    print,
    print,
  ]);
});

it('draws a custom loadout from the same body', async () => {
  serve(packed());
  const parts = await drawn({
    reference: 'mine',
    custom: {
      chassis: 'Orion',
      tonnage: 75,
      configuration: 'Biped',
      equipment: [{ id: 'gauss-rifle', location: 'RIGHT_TORSO' }] as never,
    },
  });
  expect(assetOf(parts)).toBe(id);
});

it('falls back to the print when the body cannot be loaded', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  const pack = packed((t) => ({ ...t, chassisId: 'atlas-as7-d' }));
  serve(pack);
  const parts = await drawn(stock('orion-on1-m'));
  expect(parts[0].id).toBe('print');
  warn.mockRestore();
});
