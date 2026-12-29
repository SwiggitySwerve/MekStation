/**
 * A gallery body in the pack is a bare mesh with its connection points in the
 * same file. The battle map draws every stock version without a print of its
 * own, and every custom one, from that single body. Synthetic bodies, no
 * model files.
 * @spec docs/miniature-weapon-mounts.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { FiringArc } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import type { IChassisHardpointTable } from '../../miniatureHierarchy/hardpoints';
import type { IBodyRequest } from '../requests';

import {
  DAMAGE,
  id,
  packed,
  print,
  serve,
  table,
} from '../../miniatureAssets/__tests__/packedBody.test-support';
import { loadLiveBody } from '../../miniatureAssets/liveBody';
import { loadAssetSurfaces, loadModel } from '../../miniatureAssets/load';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '../../miniatureAssets/weaponGeometry';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { loadStockMounts } from '../../miniatureWorkshop/stockLoadout';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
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
jest.mock(
  '../../../../../public/miniatures/manifest.json',
  () =>
    jest.requireActual(
      '../../miniatureAssets/__tests__/printGallery.test-support',
    ).gallery,
);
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
    loadAssetSurfaces: jest.fn(),
    loadModel: jest.fn(async () => [
      { id: 'print', center: [0, 0, 0], size: [1, 1, 1] },
    ]),
  };
});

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
const assetOf = (parts: Awaited<ReturnType<typeof drawn>>) => parts[0].assetId;
const triangles = (parts: Awaited<ReturnType<typeof drawn>>) =>
  parts.reduce((n, p) => n + (p.skin?.indices.length ?? 0), 0);

/** The print's own surfaces, for the cuts of a damaged or custom mech. */
const printSurfaces = surfaces(
  sculpt(MountLevel.Board, (f) => {
    f.block('p', MechPartMaterial.Armor, [0, 0, 30], [16, 8, 20], 0.4, 0.1);
  }),
  MechPartGroup.Upper,
);
const custom: IBodyRequest = {
  reference: 'mine',
  custom: {
    chassis: 'Orion',
    tonnage: 75,
    configuration: 'Biped',
    equipment: [{ id: 'gauss-rifle', location: 'RIGHT_TORSO' }] as never,
  },
};

beforeEach(() => {
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
  jest.mocked(loadAssetSurfaces).mockResolvedValue(printSurfaces);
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
  const request = stock('orion-on1-m');
  const armed = await drawn(request);
  expect(assetOf(armed)).toBe(id);
  expect(loadModel).not.toHaveBeenCalled();
  const one = await drawn({ ...request, weapons: request.weapons!.slice(1) });
  expect(triangles(armed)).toBeGreaterThan(triangles(one));
});

describe('a split weapon with an explicit firing arc', () => {
  const design = 'orion-on1-m';
  const row = {
    id: 'disclosed',
    name: 'LB 20-X AC',
    location: 'CT',
    mountingArc: FiringArc.Front,
  };
  const cannon = {
    instanceId: 'stock',
    equipmentId: 'lb-20-x-ac',
    name: row.name,
    location: MechLocation.CENTER_TORSO,
    isRearMounted: false,
    splitSlots: { location: MechLocation.RIGHT_TORSO, slots: [2, 3] },
  };
  const request = (
    more: Partial<NonNullable<IBodyRequest['weapons']>[number]> = {},
  ) => stock(design, { weapons: [{ ...row, ...more }] });

  beforeEach(() => {
    serve(
      packed((t) => ({
        ...t,
        hardpoints: t.hardpoints.map((point) =>
          point.id === 'rt-front'
            ? { ...point, splitWith: cannon.location }
            : point,
        ),
      })),
    );
    jest.mocked(loadStockMounts).mockResolvedValue([
      cannon,
      {
        ...cannon,
        instanceId: 'hidden',
        location: MechLocation.LEFT_TORSO,
        splitSlots: undefined,
      },
    ]);
  });

  it('draws only the disclosed cannon and loses it with its housing', async () => {
    const armed = await drawn(request());
    const direct = await drawn(request({ location: 'RT' }));
    const bare = await drawn(request({ name: 'Medium Laser' }));
    expect(triangles(armed)).toBeGreaterThan(triangles(bare));
    expect(loadStockMounts).toHaveBeenCalledWith(design);
    expect(triangles(armed)).toBe(triangles(direct));
    expect(omittedParts(armed, [SectionId.RIGHT_TORSO])).toEqual(
      omittedParts(bare, [SectionId.RIGHT_TORSO]),
    );
    expect(loadStockMounts).toHaveBeenCalledTimes(2);
  });

  it('keeps the disclosed rows when stock placement is unavailable', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      const ordinary = await drawn(request({ location: 'LT' }));
      jest.mocked(loadStockMounts).mockRejectedValueOnce(new Error('offline'));
      const fallback = await drawn(
        stock(design, {
          weapons: [row, { ...row, id: 'other', location: 'LT' }],
        }),
      );
      expect(warn).toHaveBeenCalled();
      expect(fallback).toEqual(ordinary);
    } finally {
      warn.mockRestore();
    }
  });

  it.each([FiringArc.Left, FiringArc.Right, null])(
    'does not borrow a front split mount for a %s arc, even when another row needs stock facing',
    async (arc) => {
      // Include malformed serialized input alongside the two valid side arcs.
      const side = { ...row, mountingArc: arc as FiringArc };
      const bare = await drawn(request({ name: 'Medium Laser' }));
      jest.clearAllMocks();
      const alone = await drawn(stock(design, { weapons: [side] }));
      expect(triangles(alone)).toBe(triangles(bare));
      expect(loadStockMounts).not.toHaveBeenCalled();

      const other = { id: 'other', name: 'Medium Laser', location: 'LT' };
      const ordinary = await drawn(stock(design, { weapons: [other] }));
      for (const weapons of [
        [side, other],
        [other, side],
      ]) {
        expect(triangles(await drawn(stock(design, { weapons })))).toBe(
          triangles(ordinary),
        );
      }
    },
  );

  it('never supplies a location, contradicts facing or uses an unrelated housing', async () => {
    expect(
      await loadBattleParts(request({ location: undefined }), signal),
    ).toBeUndefined();
    const direct = await drawn(request({ location: 'RT' }));
    expect(loadStockMounts).not.toHaveBeenCalled();
    const rear = await drawn(request({ mountingArc: FiringArc.Rear }));
    expect(triangles(rear)).toBeLessThan(triangles(direct));
    serve(packed());
    jest.clearAllMocks();
    const plain = await drawn(request());
    expect(loadStockMounts).not.toHaveBeenCalled();
    expect(triangles(plain)).toBe(triangles(rear));
  });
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
  expect(assetOf(await drawn(custom))).toBe(id);
});

it('draws a damaged stock version with its own guns, not the cut print', async () => {
  serve(packed());
  const parts = await drawn(stock('orion-on1-m', { sectionLoss: true }));
  expect(assetOf(parts)).toBe(id);
  expect(loadAssetSurfaces).not.toHaveBeenCalled();
});

it('falls back to the print when the body cannot be loaded', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  const pack = packed((t) => ({ ...t, chassisId: 'atlas-as7-d' }));
  serve(pack);
  const parts = await drawn(stock('orion-on1-m'));
  expect(parts[0].id).toBe('print');
  warn.mockRestore();
});

describe.each(Object.keys(DAMAGE))('with a %s body file', (name) => {
  const unavailable = jest.fn();
  /** Draws from a pack whose files are bad, and checks a retry is offered. */
  async function withBadBody(request: IBodyRequest) {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    serve(packed(undefined, name), DAMAGE[name]);
    const parts = await loadBattleParts(request, signal, unavailable);
    expect(global.fetch).toHaveBeenCalled();
    expect(unavailable).toHaveBeenCalled();
    warn.mockRestore();
    return parts && assetOf(parts);
  }

  it('draws the print for a custom build', async () => {
    expect(await withBadBody(custom)).toBe(print);
  });

  it('draws the cut print for the damaged version the artist printed', async () => {
    expect(await withBadBody(stock(print, { sectionLoss: true }))).toBe(print);
  });
});
