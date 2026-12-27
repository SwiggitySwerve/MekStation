/**
 * OverviewTabForType — Overview dispatch test.
 *
 * The listed non-mech families each route to their per-type Overview editor.
 * Mounting every Overview tab inside its own store provider is covered by
 * `nonMechCustomizerTabMount.test.tsx`, which renders each tab with the real
 * provider stack. This file stays at the dispatch layer and asserts by element
 * type so it needs no store providers.
 */

import React from 'react';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  AerospaceOverviewTab,
  BattleArmorOverviewTab,
  InfantryOverviewTab,
  ProtoMechOverviewTab,
  VehicleOverviewTab,
} from '../NonMechOverviewTabs';
import { OverviewTabForType } from '../OverviewTabForType';

const NON_MECH_DISPATCH: ReadonlyArray<
  [
    string,
    UnitType,
    React.ComponentType<{ readOnly?: boolean; className?: string }>,
  ]
> = [
  ['Vehicle', UnitType.VEHICLE, VehicleOverviewTab],
  ['VTOL', UnitType.VTOL, VehicleOverviewTab],
  ['Support Vehicle', UnitType.SUPPORT_VEHICLE, VehicleOverviewTab],
  ['Aerospace', UnitType.AEROSPACE, AerospaceOverviewTab],
  ['Conventional Fighter', UnitType.CONVENTIONAL_FIGHTER, AerospaceOverviewTab],
  ['Battle Armor', UnitType.BATTLE_ARMOR, BattleArmorOverviewTab],
  ['Infantry', UnitType.INFANTRY, InfantryOverviewTab],
  ['ProtoMech', UnitType.PROTOMECH, ProtoMechOverviewTab],
];

describe('OverviewTabForType — dispatch wiring', () => {
  it.each(NON_MECH_DISPATCH)(
    'routes %s to its per-type Overview editor',
    (_label, unitType, expected) => {
      const element = OverviewTabForType({ unitType });
      expect(element.type).toBe(expected);
    },
  );
});
