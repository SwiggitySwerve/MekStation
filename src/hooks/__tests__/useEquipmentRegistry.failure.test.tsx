/**
 * Pins useEquipmentRegistry and CustomizerCatalogBoundary against failed and
 * partial equipment catalog loads.
 */

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import { CustomizerCatalogBoundary } from '@/components/customizer/shared/CustomizerCatalogBoundary';
import { resetEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '@/services/equipment/EquipmentRegistry';
import { disableTestMode, enableTestMode } from '@/utils/logger';

import { useEquipmentRegistry } from '../useEquipmentRegistry';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/equipmentFetchReader.test-helpers',
  ).fetchEquipmentJson,
}));

interface ControlledResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

const laserWeapon = {
  id: 'medium-laser',
  name: 'Medium Laser',
  category: 'Energy',
  subType: 'Laser',
  techBase: 'INNER_SPHERE',
  rulesLevel: 'INTRODUCTORY',
  damage: 5,
  heat: 3,
  ranges: { minimum: 0, short: 3, medium: 6, long: 9 },
  weight: 1,
  criticalSlots: 1,
  costCBills: 40000,
  battleValue: 46,
  introductionYear: 2470,
};

const ppcWeapon = {
  id: 'ppc',
  name: 'PPC',
  category: 'Energy',
  subType: 'PPC',
  techBase: 'INNER_SPHERE',
  rulesLevel: 'INTRODUCTORY',
  damage: 10,
  heat: 10,
  ranges: { minimum: 3, short: 6, medium: 12, long: 18 },
  weight: 7,
  criticalSlots: 3,
  costCBills: 200000,
  battleValue: 176,
  introductionYear: 2460,
};

const indexData = {
  files: {
    weapons: {
      laser: 'weapons/energy-laser.json',
      ppc: 'weapons/energy-ppc.json',
    },
    ammunition: {},
    electronics: {},
    miscellaneous: {},
  },
};

function okJson(payload: unknown): ControlledResponse {
  return { ok: true, status: 200, json: async () => payload };
}

describe('useEquipmentRegistry on failed and partial loads', () => {
  const originalFetch = global.fetch;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    resetEquipmentLoader();
    resetEquipmentRegistry();
    enableTestMode();
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    disableTestMode();
  });

  it('stays not-ready with an error on partial load and recovers on retry()', async () => {
    let failPpc = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) return okJson(indexData);
        if (request.endsWith('/weapons/energy-laser.json')) {
          return okJson({ items: [laserWeapon] });
        }
        if (request.endsWith('/weapons/energy-ppc.json')) {
          return failPpc
            ? { ok: false, status: 503, json: async () => undefined }
            : okJson({ items: [ppcWeapon] });
        }
        throw new Error(`Unexpected request: ${request}`);
      },
    ) as unknown as typeof fetch;

    const { result } = renderHook(() => useEquipmentRegistry());

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.isReady).toBe(false);
    expect(result.current.error?.message).toContain('weapons/energy-ppc.json');
    expect(getEquipmentRegistry().isReady()).toBe(false);

    failPpc = false;
    act(() => result.current.retry());

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.error).toBeNull();
    expect(getEquipmentRegistry().isReady()).toBe(true);
    expect(getEquipmentRegistry().lookup('ppc').found).toBe(true);
  });

  it('starts a new load when a reader retries the moment a failure is announced', async () => {
    let fails = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        if (String(url).endsWith('/index.json')) return okJson(indexData);
        return fails
          ? { ok: false, status: 503, json: async () => undefined }
          : okJson({ items: [laserWeapon] });
      },
    ) as unknown as typeof fetch;
    const registry = getEquipmentRegistry();
    const retried = new Promise((resolve) => {
      const unsubscribe = registry.subscribe(() => {
        if (!registry.getError()) return;
        unsubscribe();
        fails = false;
        resolve(registry.initialize());
      });
    });

    expect(await registry.initialize()).toBe('failed');
    expect(await retried).toBe('ready');
  });

  it('does not auto-retry an existing failure on a new mount; retry() refetches once', async () => {
    let indexFetches = 0;
    let filesFail = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) {
          indexFetches += 1;
          return okJson(indexData);
        }
        if (filesFail) {
          return { ok: false, status: 503, json: async () => undefined };
        }
        return okJson({
          items: [request.endsWith('-ppc.json') ? ppcWeapon : laserWeapon],
        });
      },
    ) as unknown as typeof fetch;

    const first = renderHook(() => useEquipmentRegistry());
    await waitFor(() => expect(first.result.current.status).toBe('failed'));
    expect(indexFetches).toBe(1);

    const second = renderHook(() => useEquipmentRegistry());
    expect(second.result.current.status).toBe('failed');
    expect(second.result.current.error?.message).toContain('weapons/');
    // Let any mount effect that would start a load run to completion.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(indexFetches).toBe(1);

    act(() => second.result.current.retry());
    await waitFor(() => expect(indexFetches).toBe(2));
    await waitFor(() => expect(second.result.current.status).toBe('failed'));
    expect(indexFetches).toBe(2);

    // A Retry from one reader that succeeds reaches every other mounted reader.
    filesFail = false;
    act(() => second.result.current.retry());
    await waitFor(() => expect(second.result.current.status).toBe('ready'));
    expect(first.result.current.status).toBe('ready');
    expect(first.result.current.error).toBeNull();
    expect(indexFetches).toBe(3);
  });

  it('blocks CustomizerCatalogBoundary with unavailable UI on partial load and mounts children after retry', async () => {
    let failPpc = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) return okJson(indexData);
        if (request.endsWith('/weapons/energy-laser.json')) {
          return okJson({ items: [laserWeapon] });
        }
        if (request.endsWith('/weapons/energy-ppc.json')) {
          return failPpc
            ? { ok: false, status: 500, json: async () => undefined }
            : okJson({ items: [ppcWeapon] });
        }
        throw new Error(`Unexpected request: ${request}`);
      },
    ) as unknown as typeof fetch;

    render(
      <CustomizerCatalogBoundary
        family="BattleMech"
        tabs={[{ id: 'overview', label: 'Overview' }]}
        diagram={<div data-testid="pending-diagram" />}
      >
        <div data-testid="editor-ready">Editor mounted</div>
      </CustomizerCatalogBoundary>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Equipment catalog unavailable');
    expect(alert).toHaveTextContent('weapons/energy-ppc.json');
    expect(screen.queryByTestId('editor-ready')).not.toBeInTheDocument();

    failPpc = false;
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry equipment catalog' }),
    );

    expect(await screen.findByTestId('editor-ready')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
