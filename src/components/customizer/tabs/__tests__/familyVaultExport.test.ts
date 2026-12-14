import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { buildActiveUnitExportData } from '../useMultiUnitTabsController.helpers';
import {
  clearSaveFamilies,
  saveFamilies,
  SAVE_TEST_ID,
} from './saveStateFamilies.test-support';

afterEach(() => {
  clearSaveFamilies();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
});

it.each(saveFamilies)(
  'exports the active $family editor with its current edits',
  ({ unitType, setup }) => {
    const session = setup();
    useTabManagerStore.getState().addTab({
      id: SAVE_TEST_ID,
      unitType,
      name: 'Before',
      techBase: TechBase.INNER_SPHERE,
      tonnage: 50,
    });
    session.editNested();
    session.store.setState({ name: 'Edited', chassis: 'Editor', model: 'E-1' });
    const item = buildActiveUnitExportData(SAVE_TEST_ID);
    expect(item).toMatchObject({
      id: SAVE_TEST_ID,
      name: 'Edited',
      chassis: 'Editor',
      model: 'E-1',
    });
    const data = JSON.parse(JSON.stringify(item?.data));
    expect(data).toMatchObject({ name: 'Edited', id: SAVE_TEST_ID });
    if (unitType !== UnitType.BATTLEMECH) expect(data.unitType).toBe(unitType);
    expect(data).toEqual(JSON.parse(JSON.stringify(session.store.getState())));
  },
);

it('never falls through to an unrelated Mech store for a read-only tab or a missing family store', () => {
  saveFamilies[0].setup();
  for (const unitType of [UnitType.DROPSHIP, UnitType.VEHICLE]) {
    useTabManagerStore.setState({
      tabs: [
        {
          id: SAVE_TEST_ID,
          name: 'Other',
          unitType,
          tonnage: 50,
          techBase: TechBase.CLAN,
        },
      ],
      activeTabId: SAVE_TEST_ID,
    });
    expect(buildActiveUnitExportData(SAVE_TEST_ID)).toBeNull();
  }
});
