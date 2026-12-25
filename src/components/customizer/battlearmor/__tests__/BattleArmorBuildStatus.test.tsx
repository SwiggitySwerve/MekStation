/**
 * Battle Armor Build Status: field-level guidance in the live editor.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  BattleArmorStoreContext,
  createNewBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
} from '@/types/unit/PersonnelInterfaces';

import { getBattleArmorBuildGuidance } from '../battleArmorBuildGuidance';
import { BattleArmorCustomizer } from '../BattleArmorCustomizer';

jest.mock('../../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => <div data-testid="mock-equipment-browser" />,
}));

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const item = (id: string) => ({ id, name: id }) as IEquipmentItem;

function lightStore() {
  const store = createNewBattleArmorStore({
    chassis: 'Guided Light BA',
    weightClass: BattleArmorWeightClass.LIGHT,
    squadSize: 4,
    techBase: TechBase.INNER_SPHERE,
  });
  store.setState({ weightPerTrooper: 700, armorPerTrooper: 2 });
  return store;
}

function renderEditor(store: ReturnType<typeof lightStore>) {
  return render(
    <BattleArmorStoreContext.Provider value={store}>
      <BattleArmorCustomizer store={store} initialTab="squad" />
    </BattleArmorStoreContext.Provider>,
  );
}

describe('Battle Armor build guidance', () => {
  it('names the exact control for each live rule result', () => {
    const guidance = getBattleArmorBuildGuidance({
      ...lightStore().getState(),
      catalogReady: true,
      armorPerTrooper: 9,
      jumpMP: 9,
      weightPerTrooper: 900,
    });
    const targets = guidance.map((issue) => [
      issue.severity,
      issue.field?.tabId,
      issue.field?.selector,
    ]);
    expect(targets).toEqual(
      expect.arrayContaining([
        ['error', 'squad', '#ba-armor-per-trooper'],
        ['error', 'jumpUMU', '#ba-jump-mp'],
        ['error', 'chassis', '#ba-weight-per-trooper'],
      ]),
    );
    expect(guidance.filter((issue) => issue.severity === 'error')).toHaveLength(
      3,
    );
  });

  it('reports a legal suit as ready', () => {
    renderEditor(lightStore());
    const stats = screen.getByRole('group', { name: 'Unit statistics' });
    const checks = screen.getByRole('button', {
      name: /Review Battle Armor checks, Ready/,
    });
    expect(stats).not.toContainElement(checks);
    expect(stats.children).toHaveLength(5);
  });

  it('takes the user from the Build Status issue to the focused armor control', async () => {
    const store = lightStore();
    store.setState({ squadSize: 4 });
    renderEditor(store);
    // Move to another tab so the correction has to navigate.
    fireEvent.click(screen.getByRole('tab', { name: /Chassis/ }));
    act(() => store.setState({ armorPerTrooper: 9 }));

    fireEvent.click(
      screen.getByRole('button', {
        name: /Review Battle Armor checks, 1 error/,
      }),
    );
    const panel = within(screen.getByRole('dialog', { name: /Not Legal/ }));
    const row = panel
      .getByText(/Light class cap is 6 armor points/)
      .closest('li') as HTMLElement;
    fireEvent.click(
      within(row).getByRole('button', { name: 'Go to Squad: Armor/Trooper' }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    const armor = await screen.findByLabelText('Armor/Trooper');
    await waitFor(() => expect(armor).toHaveFocus());
  });

  it('keeps a squad-size advisory as a warning on the squad size control', () => {
    const guidance = getBattleArmorBuildGuidance({
      ...lightStore().getState(),
      catalogReady: true,
      squadSize: 5,
    });
    expect(guidance).toEqual([
      expect.objectContaining({
        severity: 'warning',
        field: expect.objectContaining({
          tabId: 'squad',
          selector: '[data-build-field="ba-squad-size"]',
        }),
      }),
    ]);
  });

  // MegaMek 48fcb2f64 TestBattleArmor.java:366-372: no VTOL above Medium.
  it.each([
    [BattleArmorWeightClass.PA_L, false],
    [BattleArmorWeightClass.MEDIUM, false],
    [BattleArmorWeightClass.HEAVY, true],
    [BattleArmorWeightClass.ASSAULT, true],
  ])('judges VTOL movement for %s', (weightClass, refused) => {
    const guidance = getBattleArmorBuildGuidance({
      ...lightStore().getState(),
      catalogReady: true,
      weightClass,
      motionType: SquadMotionType.VTOL,
    });
    expect(
      guidance.some(
        (issue) =>
          issue.ruleId === 'VAL-BA-MOVE-TYPE' &&
          issue.field?.selector === '#ba-motion-type',
      ),
    ).toBe(refused);
  });

  it('waits for the catalog before it judges weapon limits', () => {
    const store = lightStore();
    for (let i = 0; i < 2; i += 1)
      store
        .getState()
        .addEquipment(item('ISBASmallLaser'), BattleArmorLocation.LEFT_ARM);
    expect(
      getBattleArmorBuildGuidance({ ...store.getState(), catalogReady: false }),
    ).toEqual([]);
  });

  describe('with the catalog', () => {
    beforeAll(() => getEquipmentRegistry().initialize());

    // BattleArmor.java:1716-1759: an arm takes one anti-Mek weapon.
    it('is not ready with too many weapons on an arm, and leads to the location field', async () => {
      const store = lightStore();
      renderEditor(store);
      const add = (id: string, place: BattleArmorLocation) =>
        act(() => store.getState().addEquipment(item(id), place));
      add('ISBASmallLaser', BattleArmorLocation.LEFT_ARM);
      expect(
        screen.getByRole('button', { name: /Battle Armor checks, Ready/ }),
      ).toBeInTheDocument();
      add('ISBASmallLaser', BattleArmorLocation.LEFT_ARM);

      fireEvent.click(
        screen.getByRole('button', { name: /Battle Armor checks, 1 error/ }),
      );
      const row = within(screen.getByRole('dialog', { name: /Not Legal/ }))
        .getByText("Left Arm has 2 anti-'Mech weapons, but only 1 is allowed")
        .closest('li') as HTMLElement;
      fireEvent.click(within(row).getByRole('button', { name: /Go to Squad/ }));
      await waitFor(() =>
        expect(screen.getAllByLabelText(/^Location of /)[0]).toHaveFocus(),
      );
    });

    // TestBattleArmor.java:1447 asks TestEntity.java:1703-1709,1828-1831.
    it('refuses Battle Armor C3 beside the improved C3, and leads to the mounts', async () => {
      const store = lightStore();
      renderEditor(store);
      fireEvent.click(screen.getByRole('tab', { name: /Chassis/ }));
      // The mass stays legal, so the network is the only error.
      const add = (id: string) =>
        act(() => {
          store.getState().addEquipment(item(id), BattleArmorLocation.SQUAD);
          store.setState({ weightPerTrooper: 700 });
        });
      add('ISBASmallLaser');
      add('battlearmorc3');
      expect(
        screen.getByRole('button', { name: /Battle Armor checks, Ready/ }),
      ).toBeInTheDocument();
      add('bc3i');

      fireEvent.click(
        screen.getByRole('button', { name: /Battle Armor checks, 1 error/ }),
      );
      const row = within(screen.getByRole('dialog', { name: /Not Legal/ }))
        .getByText('Only one C3 network can be mounted, not C3 slave and C3i')
        .closest('li') as HTMLElement;
      fireEvent.click(within(row).getByRole('button', { name: /Go to Squad/ }));
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Remove Battle Armor C3' }),
        ).toHaveFocus(),
      );
    });

    it('names anti-personnel mounts over the limit', () => {
      const store = lightStore();
      for (let i = 0; i < 3; i += 1)
        store
          .getState()
          .addEquipment(item('BAAPMount'), BattleArmorLocation.RIGHT_ARM);
      expect(
        getBattleArmorBuildGuidance({
          ...store.getState(),
          catalogReady: true,
        }).map((issue) => issue.message),
      ).toEqual([
        'Right Arm has 3 anti-personnel weapons, but only 2 are allowed',
      ]);
    });

    it('says it once when the body and turret share an overrun', () => {
      const store = lightStore();
      store.setState({
        chassisType: BattleArmorChassisType.QUAD,
        hasTurretMount: true,
        turretSize: 6,
      });
      for (let i = 0; i < 5; i += 1)
        store
          .getState()
          .addEquipment(item('ISBASmallLaser'), BattleArmorLocation.TURRET);
      expect(
        getBattleArmorBuildGuidance({
          ...store.getState(),
          catalogReady: true,
        })
          .filter((issue) => issue.ruleId === 'VAL-BA-WEAPONS')
          .map((issue) => issue.message),
      ).toEqual([
        "Body and Turret have 5 anti-'Mech weapons, but only 4 are allowed",
      ]);
    });
  });
});
