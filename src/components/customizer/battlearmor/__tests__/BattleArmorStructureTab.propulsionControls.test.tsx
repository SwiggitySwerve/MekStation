/**
 * Battle Armor Structure Tab — UMU MP & Mechanical Jump Boosters UI Controls Tests
 *
 * Proves that the UMU MP and Mechanical Jump Boosters controls of the
 * Jump/UMU tab bind to the existing `useBattleArmorStore` actions
 * (`setMotionType`, `setJumpMP`, `setUmuMP`, `setMechanicalJumpBoosters`),
 * updates live mass & equipment accurately on real catalog suits, and honors
 * `readOnly` mode.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import {
  BattleArmorStoreContext,
  createBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';

import { BattleArmorCustomizer } from '../BattleArmorCustomizer';
import { BattleArmorJumpUMUTab } from '../BattleArmorJumpUMUTab';
import { BattleArmorStructureTab } from '../BattleArmorStructureTab';

jest.mock('../../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => <div data-testid="mock-equipment-browser" />,
}));

const BA_DIR = 'public/data/units/battlearmor';

function makeCatalogStore(filename: string) {
  const def = UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  ) as IUnitContract;
  return createBattleArmorStore(mapBattleArmorDefinitionToState(def));
}

describe('BattleArmorStructureTab — UMU MP and Mechanical Jump Boosters controls', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('drives real Achileus through UMU 2, Mechanical Jump Boosters toggle, and FOOT with live mass and equipment sync', () => {
    const store = makeCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    render(
      <BattleArmorStoreContext.Provider value={store}>
        <BattleArmorCustomizer store={store} initialTab="jumpUMU" />
        <BattleArmorStructureTab />
      </BattleArmorStoreContext.Provider>,
    );

    const motionSelect = screen.getByLabelText('Motion Type');
    const jumpInput = screen.getByLabelText('Jump MP');
    const umuInput = screen.getByLabelText('UMU MP');
    const mjbCheckbox = screen.getByLabelText('Mechanical Jump Boosters');

    expect(motionSelect).toHaveValue(SquadMotionType.JUMP);
    expect(jumpInput).toHaveValue(3);
    expect(umuInput).toHaveValue(0);
    expect(mjbCheckbox).not.toBeChecked();
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '705 / 750 kg max',
    );

    // Switch to UMU -> remaps Jump 3 to UMU 3 (765 kg, overweight on Light 750 kg)
    fireEvent.change(motionSelect, { target: { value: SquadMotionType.UMU } });
    expect(motionSelect).toHaveValue(SquadMotionType.UMU);
    expect(jumpInput).toHaveValue(0);
    expect(umuInput).toHaveValue(3);
    expect(screen.getByTestId('ba-trooper-mass-error')).toHaveTextContent(
      'Light class trooper mass 765 kg exceeds maximum 750 kg',
    );

    // Lower UMU MP to 2 -> 720 kg legal, 1 BAUMU, 0 BAJumpJet, header shows 1/0J/2U
    fireEvent.change(umuInput, { target: { value: '2' } });
    expect(store.getState().motionType).toBe(SquadMotionType.UMU);
    expect(store.getState().jumpMP).toBe(0);
    expect(store.getState().umuMP).toBe(2);
    expect(store.getState().weightPerTrooper).toBe(720);
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '720 / 750 kg max',
    );
    expect(screen.getByText('1/0J/2U')).toBeInTheDocument();
    expect(
      store.getState().equipment.filter((m) => m.name === 'BAUMU'),
    ).toHaveLength(1);
    expect(store.getState().equipment.some((m) => m.name === 'BAJumpJet')).toBe(
      false,
    );

    // Toggle Mechanical Jump Boosters ON -> +50 kg (770 kg), 1 BAMechanicalJumpBooster at BODY
    fireEvent.click(mjbCheckbox);
    expect(mjbCheckbox).toBeChecked();
    expect(store.getState().hasMechanicalJumpBoosters).toBe(true);
    expect(store.getState().weightPerTrooper).toBe(770);
    const mjbMounts = store
      .getState()
      .equipment.filter((m) => m.name === 'BAMechanicalJumpBooster');
    expect(mjbMounts).toHaveLength(1);
    expect(mjbMounts[0].location).toBe(BattleArmorLocation.BODY);
    expect(screen.getByTestId('ba-trooper-mass-error')).toHaveTextContent(
      'Light class trooper mass 770 kg exceeds maximum 750 kg',
    );

    // Toggle Mechanical Jump Boosters OFF -> back to 720 kg, 0 MJB mounts
    fireEvent.click(mjbCheckbox);
    expect(mjbCheckbox).not.toBeChecked();
    expect(store.getState().hasMechanicalJumpBoosters).toBe(false);
    expect(store.getState().weightPerTrooper).toBe(720);
    expect(
      store
        .getState()
        .equipment.some((m) => m.name === 'BAMechanicalJumpBooster'),
    ).toBe(false);

    // Switch to FOOT -> clears UMU MP & BAUMU, drops to 630 kg
    fireEvent.change(motionSelect, { target: { value: SquadMotionType.FOOT } });
    expect(store.getState().motionType).toBe(SquadMotionType.FOOT);
    expect(store.getState().jumpMP).toBe(0);
    expect(store.getState().umuMP).toBe(0);
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '630 / 750 kg max',
    );
  });

  it('transitions directly to UMU when editing UMU MP from Jump mode and reflects imported MJB on Ailette Rescue', () => {
    const achileusStore = makeCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    const { unmount } = render(
      <BattleArmorStoreContext.Provider value={achileusStore}>
        <BattleArmorJumpUMUTab />
        <BattleArmorStructureTab />
      </BattleArmorStoreContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText('UMU MP'), {
      target: { value: '2' },
    });
    expect(achileusStore.getState().motionType).toBe(SquadMotionType.UMU);
    expect(achileusStore.getState().jumpMP).toBe(0);
    expect(achileusStore.getState().umuMP).toBe(2);
    expect(achileusStore.getState().weightPerTrooper).toBe(720);
    unmount();

    // Ailette Rescue starts with imported BAMechanicalJumpBooster (375 kg)
    const ailetteStore = makeCatalogStore('Ailette Rescue PA(L) (Sqd4).json');
    render(
      <BattleArmorStoreContext.Provider value={ailetteStore}>
        <BattleArmorJumpUMUTab />
        <BattleArmorStructureTab />
      </BattleArmorStoreContext.Provider>,
    );

    const mjbCheckbox = screen.getByLabelText('Mechanical Jump Boosters');
    expect(mjbCheckbox).toBeChecked();
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '375 / 400 kg max',
    );

    // Unchecking removes imported MJB (-50 kg -> 325 kg)
    fireEvent.click(mjbCheckbox);
    expect(mjbCheckbox).not.toBeChecked();
    expect(ailetteStore.getState().weightPerTrooper).toBe(325);
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '325 / 400 kg max',
    );

    // Re-checking restores 375 kg without duplicating the mount
    fireEvent.click(mjbCheckbox);
    expect(mjbCheckbox).toBeChecked();
    expect(ailetteStore.getState().weightPerTrooper).toBe(375);
    expect(
      ailetteStore
        .getState()
        .equipment.filter((m) => m.name === 'BAMechanicalJumpBooster'),
    ).toHaveLength(1);
  });

  it('disables propulsion and MJB controls and prevents store mutations when readOnly is true', () => {
    const store = makeCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    render(
      <BattleArmorStoreContext.Provider value={store}>
        <BattleArmorJumpUMUTab readOnly />
      </BattleArmorStoreContext.Provider>,
    );

    const motionSelect = screen.getByLabelText('Motion Type');
    const groundInput = screen.getByLabelText('Ground MP');
    const jumpInput = screen.getByLabelText('Jump MP');
    const umuInput = screen.getByLabelText('UMU MP');
    const mjbCheckbox = screen.getByLabelText('Mechanical Jump Boosters');

    expect(motionSelect).toBeDisabled();
    expect(groundInput).toBeDisabled();
    expect(jumpInput).toBeDisabled();
    expect(umuInput).toBeDisabled();
    expect(mjbCheckbox).toBeDisabled();

    fireEvent.change(umuInput, { target: { value: '2' } });
    fireEvent.click(mjbCheckbox);
    expect(store.getState().motionType).toBe(SquadMotionType.JUMP);
    expect(store.getState().umuMP).toBe(0);
    expect(store.getState().hasMechanicalJumpBoosters).toBe(false);
    expect(store.getState().weightPerTrooper).toBe(705);
  });
});
