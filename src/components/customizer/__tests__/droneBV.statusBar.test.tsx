/**
 * A Drone Operating System added in the editor counts in the status bar's
 * Battle Value. Java (pinned MegaMek 48fcb2f64) gives Vulpes VLP-1DX 'Beast'
 * 1229: BVCalculator.java:296 reads the mounted item, :845-847 takes weapons
 * times 0.8 and MekBVCalculator.java:463-465 the summary times 0.95.
 */
import { renderHook } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

import { useUnitEditorRoutingStats } from '@/components/customizer/UnitEditorWithRoutingStats';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { initializeEquipment } from '@/services/printing/__tests__/catalogRecordSheets.helpers';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: true }),
}));

const FILE =
  "public/data/units/battlemechs/6-dark-age/experimental/Vulpes VLP-1DX 'Beast'.json";
const CELL = 'ISDroneOperatingSystem';

/** The Vulpes opened in the editor, with or without its own Drone OS cell. */
function open(keepDrone: boolean) {
  const raw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), FILE), 'utf8'),
  ) as { criticalSlots: Record<string, (string | null)[]> };
  if (!keepDrone)
    for (const cells of Object.values(raw.criticalSlots))
      cells.forEach((cell, index) => {
        if (cell === CELL) cells[index] = null;
      });
  return createUnitStore(
    unitLoaderService.mapToUnitState(
      parseUnit(raw as unknown as Parameters<typeof parseUnit>[0]),
      true,
    ),
  );
}

function statusBV(store: ReturnType<typeof open>) {
  const state = store.getState();
  const { result } = renderHook(() =>
    useUnitEditorRoutingStats({
      ...state,
      unitName: state.name,
      validation: { status: 'valid', errorCount: 0, warningCount: 0 },
    }),
  );
  return result.current.unitStats.battleValue;
}

beforeAll(initializeEquipment);

it('counts the Drone Operating System the catalog file has', () => {
  expect(statusBV(open(true))).toBe(1229);
});

it('counts a Drone Operating System added and removed in the editor', () => {
  const store = open(false);
  const without = statusBV(store);
  expect(without).toBeGreaterThan(1229);

  const drone = getEquipmentLookupService().getById('droneoperatingsystem');
  if (!drone) throw new Error('the catalog has no Drone Operating System');
  const added = store
    .getState()
    .addEquipmentAtLocation(drone, MechLocation.RIGHT_TORSO);
  if (!added.success) throw new Error(added.error);
  expect(statusBV(store)).toBe(1229);

  store.getState().removeEquipment(added.instanceId);
  expect(statusBV(store)).toBe(without);
});
