import fs from 'fs';

import { UnitContract } from '@/types/contracts';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import {
  infantryLibraryBVInput,
  mapInfantryDefinition,
} from '@/utils/construction/infantry/libraryMapping';

function loadCatalog(filename: string) {
  const definition = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(`public/data/units/infantry/${filename}`, 'utf8'),
    ),
  );
  const mapped = mapInfantryDefinition(definition);
  const state: InfantryState = {
    ...createDefaultInfantryState(mapped),
    ...mapped,
  };
  return { definition, state };
}

describe('infantry/libraryMapping - live overrides vs source-only preservation', () => {
  // Pinned MegaMek 48fcb2f64: ConvInfantry.java:1994-2007
  it('clears motive-coupled SCUBA specialization when leaving Motorized SCUBA, but keeps it when adding Marine on Motorized SCUBA', () => {
    const { state } = loadCatalog(
      'frogmen-blue-water-marine-response-teams-frogmen.json',
    );
    const nativeInput = infantryLibraryBVInput(state)!;
    expect(nativeInput.bvOffense?.specializations).toBe(4096);
    expect(nativeInput.bvOffense?.umuMP).toBe(2);

    // Changing motive to Foot drops SCUBA bit and UMU MP
    const asFoot: InfantryState = {
      ...state,
      infantryMotive: InfantryMotive.FOOT,
      motionType: SquadMotionType.FOOT,
      groundMP: 1,
      jumpMP: 0,
      umuMP: 0,
    };
    const footInput = infantryLibraryBVInput(asFoot)!;
    expect(footInput.bvOffense?.specializations).toBe(0);
    expect(footInput.bvOffense?.umuMP).toBe(0);
    expect(computeInfantryStateBV(asFoot).summaryModifier).toBe(1);

    // Keeping Motorized SCUBA and adding Marine preserves SCUBA (4096 | 64)
    const asMarineFrogmen: InfantryState = {
      ...state,
      specialization: InfantrySpecialization.MARINE,
    };
    const marineInput = infantryLibraryBVInput(asMarineFrogmen)!;
    expect(marineInput.bvOffense?.specializations).toBe(4096 | 64);
    expect(computeInfantryStateBV(asMarineFrogmen).summaryModifier).toBeCloseTo(
      1.4,
      5,
    );
  });

  // Pinned MegaMek 48fcb2f64: ConvInfantry.java:1128,1324-1326
  it('drops beast mount movement when motive changes away from Beast while keeping unedited Beast intact', () => {
    const { state } = loadCatalog('beast-infantry-aerial.json');
    const nativeInput = infantryLibraryBVInput(state)!;
    expect(nativeInput.bvOffense?.jumpMP).toBeGreaterThan(0);

    const onFoot: InfantryState = {
      ...state,
      infantryMotive: InfantryMotive.FOOT,
      motionType: SquadMotionType.FOOT,
      groundMP: 1,
      jumpMP: 0,
      umuMP: 0,
    };
    const footInput = infantryLibraryBVInput(onFoot)!;
    expect(footInput.bvOffense?.jumpMP).toBe(0);
    expect(footInput.bvOffense?.runMP).toBe(1);
    expect(computeInfantryStateBV(onFoot).final).toBeLessThan(
      computeInfantryStateBV(state).final,
    );
  });

  it('strips only kit rows on armorKit edit without touching non-kit trooper equipment or prosthetics', () => {
    const { state } = loadCatalog('manei-domini-attack-squad-tau-zombie.json');
    const withoutKit: InfantryState = {
      ...state,
      armorKit: InfantryArmorKit.NONE,
      damageDivisor: 1,
    };
    const input = infantryLibraryBVInput(withoutKit)!;
    expect(input.hasArmorKit).toBe(false);
    expect(input.bvOffense?.prostheticAntiMek).toBe(true);
    expect(input.bvOffense?.prostheticDamage).toBeGreaterThan(0);
    expect(input.bvOffense?.augmentations).toContain('tsm_implant');
  });
});
