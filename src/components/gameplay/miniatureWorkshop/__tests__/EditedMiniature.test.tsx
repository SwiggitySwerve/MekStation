/**
 * Customizer 3D preview renders real artist models (or live custom hot-swap on
 * v2 bare bodies) and a clean unavailable notice when no artist model exists —
 * zero blocky procedural fallbacks.
 */
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import type { IMiniatureSurface } from '../../miniatureAssets/format';
import type { IMountBodyFiles } from '../../miniatureAssets/pack';
import type { IAuthoredPart } from '../sculpture/surface';

import {
  modelCredit,
  mountBodyForBase,
  stockModel,
} from '../../miniatureAssets/catalog';
import { loadBodySurfaces } from '../../miniatureAssets/load';
import { useSelectedModel } from '../../miniatureAssets/useSelectedModel';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '../../miniatureAssets/weaponGeometry';
import { useWeaponFit } from '../../miniatureSwaps/useFittedModel';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { EditedMiniature } from '../EditedMiniature';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: jest.fn(),
}));
jest.mock('../../miniatureAssets/catalog', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/catalog')
  >('../../miniatureAssets/catalog');
  return {
    ...actual,
    mountBodyForBase: jest.fn(actual.mountBodyForBase),
    stockModel: jest.fn(actual.stockModel),
  };
});
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  return {
    ...actual,
    loadBodySurfaces: jest.fn(actual.loadBodySurfaces),
  };
});
jest.mock('../../miniatureSwaps/useFittedModel', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureSwaps/useFittedModel')
  >('../../miniatureSwaps/useFittedModel');
  return { ...actual, useWeaponFit: jest.fn(actual.useWeaponFit) };
});
jest.mock('../../miniatureAssets/useSelectedModel', () => ({
  useSelectedModel: jest.fn(),
}));
jest.mock('../../tabletop/miniatureRendering/miniatureImage', () =>
  jest.requireActual('./miniatureImageMock.test-support').miniatureImageMock(),
);

const artistPart: IAuthoredPart = {
  assetId: 'atlas-r3',
  id: 'model/atlas-r3/upper/armor',
  group: MechPartGroup.Upper,
  material: MechPartMaterial.Armor,
  center: [0, 0, 20],
  size: [10, 10, 20],
  bevel: 0,
  skin: {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  },
};

function bareSurfaces(): IMiniatureSurface[] {
  return surfaces(
    sculpt(MountLevel.Studio, (f) => {
      f.block(
        'torso',
        MechPartMaterial.Armor,
        [0, 0, 35],
        [8, 8, 12],
        0.4,
        0.1,
      );
    }),
    MechPartGroup.Upper,
  );
}

const loadout = {
  equipment: [
    {
      instanceId: 'ra-ppc',
      equipmentId: 'ppc',
      name: 'PPC',
      location: MechLocation.RIGHT_ARM,
    },
  ],
  detail: 4 as const,
  showInternals: false,
};

const realIndex = getNodeCanonicalUnitService().getIndexSync({
  family: 'battlemechs',
  strict: true,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(mountBodyForBase).mockReturnValue(undefined);
  jest.mocked(useSelectedModel).mockReturnValue({
    parts: undefined,
    loading: false,
    failed: false,
    retry: jest.fn(),
  });
  jest.mocked(getCanonicalUnitService).mockReturnValue({
    getIndex: jest.fn().mockResolvedValue(realIndex),
    getById: jest.fn(),
  } as unknown as ReturnType<typeof getCanonicalUnitService>);
});

it('renders the gallery artist model for a matched chassis without procedural fallback', async () => {
  jest.mocked(useSelectedModel).mockReturnValue({
    parts: [artistPart],
    loading: false,
    failed: false,
    retry: jest.fn(),
  });
  const { container } = render(
    <EditedMiniature
      chassis="Atlas"
      tonnage={100}
      configuration={MechConfiguration.BIPED}
      angle={30}
      loadout={loadout}
    />,
  );
  await waitFor(() =>
    expect(
      container.querySelector('svg[data-miniature-asset="atlas-r3"]'),
    ).toBeTruthy(),
  );
  expect(screen.queryByText(/Custom frame/i)).toBeNull();
});

const bareBody: IMountBodyFiles = {
  id: 'panther-alley-cat-1-bare',
  baseId: 'panther-alley-cat-1',
  board: { sha256: 'a', bytes: 1, surfaceHash: 's' },
  studio: { sha256: 'b', bytes: 1, surfaceHash: 's' },
  boardPieces: { sha256: 'c', bytes: 1 },
  studioPieces: { sha256: 'd', bytes: 1 },
};

it('live-assembles custom weapons on a v2 bare body via assembleCustomMount when available', async () => {
  jest.mocked(mountBodyForBase).mockReturnValue(bareBody);
  jest.mocked(loadBodySurfaces).mockResolvedValue(bareSurfaces());

  const { container } = render(
    <EditedMiniature
      chassis="Panther"
      tonnage={35}
      configuration={MechConfiguration.BIPED}
      angle={30}
      loadout={loadout}
    />,
  );
  await waitFor(() =>
    expect(
      container.querySelector(
        'svg[data-miniature-asset="panther-alley-cat-1-bare"]',
      ),
    ).toBeTruthy(),
  );
  expect(loadBodySurfaces).toHaveBeenCalledWith(
    bareBody,
    'studio',
    expect.any(AbortSignal),
  );
});

function showSelectedPrint() {
  jest.mocked(useSelectedModel).mockImplementation((asset) => ({
    parts: asset ? [{ ...artistPart, assetId: asset.id }] : undefined,
    loading: false,
    failed: false,
    retry: jest.fn(),
  }));
}

it('shows the unarmed default when the prepared body cannot be loaded', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.mocked(mountBodyForBase).mockReturnValue(bareBody);
  jest.mocked(loadBodySurfaces).mockRejectedValue(Error('Unavailable body'));
  showSelectedPrint();
  const { container } = render(
    <EditedMiniature
      chassis="Panther"
      tonnage={35}
      configuration={MechConfiguration.BIPED}
      angle={30}
      loadout={loadout}
    />,
  );
  await waitFor(() =>
    expect(
      container.querySelector('svg[data-miniature-asset="panther-original"]'),
    ).toBeTruthy(),
  );
  expect(loadBodySurfaces).toHaveBeenCalled();
  warn.mockRestore();
});

it('shows a clean unavailable placeholder with zero blocky procedural fallback when no artist model exists', async () => {
  const { container } = render(
    <EditedMiniature
      chassis="UnknownMech"
      tonnage={55}
      configuration={MechConfiguration.BIPED}
      angle={30}
      loadout={loadout}
    />,
  );
  const status = await screen.findByText(/No 3D artist model/i);
  expect(status).toHaveAttribute('role', 'status');
  expect(
    container.querySelector('[data-tactical-placeholder="true"]'),
  ).toBeTruthy();
  expect(screen.queryByText(/Custom frame/i)).toBeNull();
});

/** Draws a chassis and returns the credit reported for what is drawn. */
async function reportedCredit(chassis: string, tonnage: number, drawn: string) {
  const onCredit = jest.fn();
  const { container } = render(
    <EditedMiniature
      chassis={chassis}
      tonnage={tonnage}
      configuration={MechConfiguration.BIPED}
      angle={30}
      loadout={loadout}
      onCredit={onCredit}
    />,
  );
  await waitFor(() =>
    expect(
      container.querySelector('svg[data-miniature-asset="' + drawn + '"]'),
    ).toBeTruthy(),
  );
  return onCredit.mock.calls[onCredit.mock.calls.length - 1][0];
}

const creditOf = (design: string, tonnage: number) =>
  modelCredit(stockModel(design, undefined, tonnage)!);

it('reports the credit of the print it draws', async () => {
  showSelectedPrint();
  const credit = await reportedCredit('Cicada', 40, 'cicada-original');
  expect(credit).toBe(creditOf('cicada-cda-2a', 40));
  expect(credit.author).toBe('JediMaveriC');
});

it('reports the credit of the print a live body was made from', async () => {
  jest.mocked(mountBodyForBase).mockReturnValue(bareBody);
  jest.mocked(loadBodySurfaces).mockResolvedValue(bareSurfaces());
  const credit = await reportedCredit(
    'Panther',
    35,
    'panther-alley-cat-1-bare',
  );
  expect(credit).toBe(
    modelCredit(stockModel('panther-pnt-9r', 'panther-alley-cat-1')!),
  );
});

/** @spec docs/miniature-weapon-mounts.md */
describe('the original design of a live edit', () => {
  const id = 'archangel-c-ang-oa-dominus';
  const source = { source: 'canonical', id } as const;
  const reference = 'archangel-c-ang-o-invictus';
  const row = realIndex.find((unit) => unit.id === id)!;
  const without = realIndex.filter((unit) => unit.id !== id);
  const frame = {
    chassis: ' Archangel ',
    tonnage: 100,
    configuration: MechConfiguration.BIPED,
    angle: 30,
    loadout,
  };

  beforeEach(() => {
    // Missing points exercise the real fallback and credit path.
    jest.mocked(useWeaponFit).mockReturnValue(null);
    showSelectedPrint();
  });

  afterEach(() => {
    jest
      .mocked(useWeaponFit)
      .mockImplementation(
        jest.requireActual('../../miniatureSwaps/useFittedModel').useWeaponFit,
      );
  });

  it('fits only live equipment on Automatic and keeps its print and credit on failure', async () => {
    const onCredit = jest.fn();
    const view = (
      sourceDefinition?: IUnitDefinitionReference,
      equipment = loadout.equipment,
    ) => (
      <EditedMiniature
        {...frame}
        sourceDefinition={sourceDefinition}
        loadout={{ ...loadout, equipment }}
        onCredit={onCredit}
      />
    );
    const service = getCanonicalUnitService();
    const { container, rerender } = render(view(source));
    const drawn = () =>
      container
        .querySelector('svg[data-miniature-asset]')
        ?.getAttribute('data-miniature-asset');
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    await waitFor(() => expect(drawn()).toBe('archangel-l2r2-original'));
    expect(useWeaponFit).toHaveBeenLastCalledWith(
      { designId: id, asset: stockModel(id) },
      loadout.equipment,
      100,
    );
    expect(onCredit).toHaveBeenLastCalledWith(creditOf(id, 100));
    expect(mountBodyForBase).not.toHaveBeenCalledWith('archangel-original');
    rerender(view({ ...source, family: 'battlemechs' }, []));
    expect(useWeaponFit).toHaveBeenLastCalledWith(
      { designId: id, asset: stockModel(id) },
      [],
      100,
    );

    const other = 'archangel-c-ang-oc-comminus';
    rerender(view({ ...source, id: other }));
    expect(drawn()).toBe('archangel-l4r4-original');
    expect(onCredit).toHaveBeenLastCalledWith(creditOf(other, 100));
    for (const candidate of [
      undefined,
      { source: 'custom', id },
      { ...source, family: 'vehicles' },
      { ...source, id: '' },
      { ...source, id: ' ' + id },
      { ...source, id: id.toUpperCase() },
    ] as const) {
      rerender(view(candidate));
      expect(drawn()).toBe('archangel-original');
      expect(onCredit).toHaveBeenLastCalledWith(creditOf(reference, 100));
    }
    expect(service.getIndex).toHaveBeenCalledTimes(1);
    expect(service.getIndex).toHaveBeenCalledWith({
      family: 'battlemechs',
      strict: true,
    });
    expect(service.getById).not.toHaveBeenCalled();
  });

  it('keeps the representative when Automatic offers a fixed print with its own guns', async () => {
    const actual = jest.requireActual<
      typeof import('../../miniatureAssets/catalog')
    >('../../miniatureAssets/catalog');
    // Model a fixed-print profile with the real design-specific sculptures.
    jest
      .mocked(stockModel)
      .mockImplementation((design, choice, tons, profile) =>
        actual.stockModel(design, choice ?? design, tons, profile),
      );
    try {
      const { container } = render(
        <EditedMiniature {...frame} sourceDefinition={source} />,
      );
      await waitFor(() =>
        expect(
          container.querySelector(
            'svg[data-miniature-asset="' + reference + '"]',
          ),
        ).toBeTruthy(),
      );
      expect(useWeaponFit).toHaveBeenLastCalledWith(
        undefined,
        loadout.equipment,
        100,
      );
    } finally {
      jest.mocked(stockModel).mockImplementation(actual.stockModel);
    }
  });

  it.each<[string, typeof realIndex]>([
    ['missing', without],
    ['duplicate', [...realIndex, row]],
    ['conflicting duplicate', [...realIndex, { ...row, chassis: 'Atlas' }]],
    ['foreign family', [...without, { ...row, family: 'vehicles' }]],
    ['foreign type', [...without, { ...row, unitType: UnitType.VEHICLE }]],
    ['other chassis', [...without, { ...row, chassis: 'Atlas' }]],
    ['other weight', [...without, { ...row, tonnage: 95 }]],
  ])('keeps the representative for a %s index entry', async (_, entries) => {
    jest.mocked(getCanonicalUnitService().getIndex).mockResolvedValue(entries);
    render(<EditedMiniature {...frame} sourceDefinition={source} />);
    await waitFor(() =>
      expect(useWeaponFit).toHaveBeenLastCalledWith(
        { designId: reference, asset: stockModel(reference) },
        loadout.equipment,
        100,
      ),
    );
  });

  it('checks the gallery profile and live configuration even if the index agrees', async () => {
    jest
      .mocked(getCanonicalUnitService().getIndex)
      .mockResolvedValue([...without, { ...row, chassis: 'Atlas' }]);
    const { rerender } = render(
      <EditedMiniature {...frame} chassis="Atlas" sourceDefinition={source} />,
    );
    await waitFor(() =>
      expect(useWeaponFit).toHaveBeenLastCalledWith(
        { designId: 'atlas-as7-d', asset: stockModel('atlas-as7-d') },
        loadout.equipment,
        100,
      ),
    );
    rerender(
      <EditedMiniature
        {...frame}
        sourceDefinition={source}
        configuration={MechConfiguration.QUAD}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('No 3D artist model');
    rerender(
      <EditedMiniature {...frame} sourceDefinition={source} tonnage={95} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('No 3D artist model');
  });

  it('keeps the unavailable state when the strict index fails', async () => {
    jest
      .mocked(getCanonicalUnitService().getIndex)
      .mockRejectedValue(Error('offline'));
    render(<EditedMiniature {...frame} sourceDefinition={source} />);
    expect(
      await screen.findByText('Miniature catalog unavailable.'),
    ).toBeInTheDocument();
    expect(useSelectedModel).toHaveBeenLastCalledWith(undefined, 'studio');
  });
});
