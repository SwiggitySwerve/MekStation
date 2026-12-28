/**
 * Pins useEquipmentRegistry and CustomizerCatalogBoundary against failed and
 * partial equipment catalog loads.
 */

import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import {
  failStatus,
  laserWeapon,
  okJson,
  ppcWeapon,
  twoFileIndex,
  type ControlledResponse,
} from '@/__tests__/helpers/equipmentCatalogFixtures.test-helpers';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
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

  it('stays not-ready with an error on partial load and recovers when the registry loads again', async () => {
    let failPpc = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) return okJson(twoFileIndex);
        if (request.endsWith('/weapons/energy-laser.json')) {
          return okJson({ items: [laserWeapon] });
        }
        if (request.endsWith('/weapons/energy-ppc.json')) {
          return failPpc ? failStatus(503) : okJson({ items: [ppcWeapon] });
        }
        throw new Error(`Unexpected request: ${request}`);
      },
    ) as unknown as typeof fetch;

    const { result } = renderHook(() => useEquipmentRegistry());

    await waitFor(() => expect(result.current.error).not.toBeNull(), {
      timeout: 4000,
    });
    expect(result.current.isReady).toBe(false);
    expect(result.current.error?.message).toContain('weapons/energy-ppc.json');
    expect(getEquipmentRegistry().isReady()).toBe(false);

    failPpc = false;
    act(() => void getEquipmentRegistry().initialize());

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.error).toBeNull();
    expect(getEquipmentRegistry().isReady()).toBe(true);
    expect(getEquipmentRegistry().lookup('ppc').found).toBe(true);
  });

  it('starts a new load when a reader retries the moment a failure is announced', async () => {
    let fails = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        if (String(url).endsWith('/index.json')) return okJson(twoFileIndex);
        return fails ? failStatus(503) : okJson({ items: [laserWeapon] });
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

  it('does not auto-retry an existing failure on a new mount; a new load reaches every reader', async () => {
    let indexFetches = 0;
    let filesFail = true;
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> => {
        const request = String(url);
        if (request.endsWith('/index.json')) {
          indexFetches += 1;
          return okJson(twoFileIndex);
        }
        if (filesFail) {
          return failStatus(503);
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

    act(() => void getEquipmentRegistry().initialize());
    await waitFor(() => expect(indexFetches).toBe(2));
    await waitFor(() => expect(second.result.current.status).toBe('failed'));
    expect(indexFetches).toBe(2);

    // A load that succeeds reaches every mounted reader.
    filesFail = false;
    act(() => void getEquipmentRegistry().initialize());
    await waitFor(() => expect(second.result.current.status).toBe('ready'));
    expect(first.result.current.status).toBe('ready');
    expect(first.result.current.error).toBeNull();
    expect(indexFetches).toBe(3);
  });

  it('hands an incomplete catalog to the error boundary instead of the editor', async () => {
    global.fetch = jest.fn(
      async (url: string | URL): Promise<ControlledResponse> =>
        String(url).endsWith('/index.json')
          ? okJson(twoFileIndex)
          : failStatus(503),
    ) as unknown as typeof fetch;

    render(
      <ErrorBoundary componentName="Editor">
        <CustomizerCatalogBoundary>
          <div data-testid="editor-ready">Editor mounted</div>
        </CustomizerCatalogBoundary>
      </ErrorBoundary>,
    );

    expect(
      await screen.findByText(/Can't load equipment data/),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('editor-ready')).not.toBeInTheDocument();
  });
});
