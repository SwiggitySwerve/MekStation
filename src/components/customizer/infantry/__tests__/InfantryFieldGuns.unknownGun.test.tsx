/**
 * A platoon from a file may carry a gun the equipment catalog lacks. It is
 * listed by name, can be taken off, and no price or sheet leaves it out
 * without saying so.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { unitNewPrice } from '@/lib/campaign/maxState/unitNewPrice';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import {
  createInfantryStore,
  InfantryStoreContext,
} from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';

import { buildInfantryUnitObject } from '../buildInfantryUnitObject';
import { InfantryFieldGunsTab } from '../InfantryFieldGunsTab';

/** No weapon of MegaMek's or of the catalog's: a name that stays unknown. */
const GUN = 'Light Auto Cannon/30';
/** The catalog has this bin, not the gun. */
const BIN = 'IS Ammo LAC/10';

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
});
afterEach(cleanup);

const stock = JSON.parse(
  readFileSync(
    'public/data/units/infantry/clan-field-artillery-point-tracked-sniper.json',
    'utf8',
  ),
) as { equipment: readonly { location: string }[] };

/** The stock platoon with its field gun swapped for one the catalog lacks. */
const platoonWith = (gun: string, bin: string) =>
  UnitContract.parse({
    ...stock,
    fieldGuns: [],
    equipment: [
      ...stock.equipment.filter((row) => row.location !== 'FIELD_GUNS'),
      { id: gun, name: gun, location: 'FIELD_GUNS' },
      { id: bin, name: bin, location: 'FIELD_GUNS' },
    ],
  });
const definition = platoonWith(GUN, BIN);

const load = (platoon = definition) => {
  const mapped = mapInfantryDefinition(platoon);
  return createInfantryStore({
    ...createDefaultInfantryState(mapped),
    ...mapped,
  });
};

it.each([
  [GUN, BIN],
  // The catalog ties this bin to no gun it has.
  ['ISTHBLBXAC10', 'IS LB 2-X Cluster Ammo (THB)'],
])('lists %s by name and takes it off with its bin', (gun, bin) => {
  const store = load(platoonWith(gun, bin));
  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
    >
      <InfantryStoreContext.Provider value={store}>
        <InfantryFieldGunsTab />
      </InfantryStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
  expect(screen.getByText(gun)).toBeInTheDocument();
  expect(screen.queryByText('No field guns assigned.')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: `Remove ${gun}` }));
  expect(screen.queryByText(gun)).toBeNull();
  const left = store.getState().mountedInstallations?.map((row) => row.name);
  expect(left).not.toContain(gun);
  expect(left).not.toContain(bin);
});

it('prints the gun on the platoon sheet without figures', () => {
  const sheet = new RecordSheetService().extractData({
    unitType: UnitType.INFANTRY,
    ...buildInfantryUnitObject(load().getState()),
  });
  if (sheet.unitType !== 'infantry') throw new Error(sheet.unitType);
  expect(sheet.fieldGuns).toEqual([
    expect.objectContaining({ name: GUN, count: 1, damage: '-' }),
  ]);
  expect(sheet.fieldGuns[0]?.ammoRounds).toBeUndefined();
});

it('gives no new price while the gun is aboard', () => {
  expect(unitNewPrice(stock)?.cBills).toBeGreaterThan(0);
  expect(unitNewPrice(definition)).toBeUndefined();
});
