/**
 * Customizer 3D preview renders real artist models (or live custom hot-swap on
 * v2 bare bodies) and a clean unavailable notice when no artist model exists —
 * zero blocky procedural fallbacks.
 */
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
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

it('shows the artist print when the bare body cannot be loaded', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.mocked(mountBodyForBase).mockReturnValue(bareBody);
  jest.mocked(loadBodySurfaces).mockRejectedValue(Error('Unavailable body'));
  jest.mocked(useSelectedModel).mockImplementation((asset) => ({
    parts: asset ? [{ ...artistPart, assetId: asset.id }] : undefined,
    loading: false,
    failed: false,
    retry: jest.fn(),
  }));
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
        'svg[data-miniature-asset="panther-alley-cat-1"]',
      ),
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
  jest.mocked(useSelectedModel).mockImplementation((asset) => ({
    parts: asset ? [{ ...artistPart, assetId: asset.id }] : undefined,
    loading: false,
    failed: false,
    retry: jest.fn(),
  }));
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
