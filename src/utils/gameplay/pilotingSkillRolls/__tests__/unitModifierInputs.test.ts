/**
 * One owner for the unit facts PSR modifiers read: the session's batched
 * resolution and the pre-lock movement forecast both build them here, so the
 * forecast target number cannot drift from the rolled one.
 *
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';

const unit = {
  id: 'm1',
  piloting: 5,
  unitQuirks: ['unit-quirk'],
  abilities: ['unit-ability'],
  isQuad: true,
  isTripod: false,
  unitType: 'BattleMech',
} as unknown as IGameUnit;

describe('buildPsrUnitModifierInputs', () => {
  it('prefers the unit state and falls back to the session unit', () => {
    const state = {
      unitQuirks: ['state-quirk'],
      abilities: ['state-ability'],
      neuralInterfaceActive: true,
      neuralInterfaceMode: 'enhanced',
      hasDNICockpitMod: true,
      isQuad: false,
      isTripod: true,
      destroyedLocations: ['left_leg'],
      unitType: 'IndustrialMech',
    } as unknown as IUnitGameState;

    expect(buildPsrUnitModifierInputs(state, unit)).toEqual({
      unitQuirks: ['state-quirk'],
      pilotAbilities: ['state-ability'],
      neuralInterfaceActive: true,
      neuralInterfaceMode: 'enhanced',
      hasDNICockpitMod: true,
      isQuadMek: false,
      isTripodMek: true,
      destroyedLocations: ['left_leg'],
      unitType: 'IndustrialMech',
    });
  });

  it('uses the session unit, then empty lists and not-quad, when the state is silent', () => {
    const state = {} as IUnitGameState;

    expect(buildPsrUnitModifierInputs(state, unit)).toEqual({
      unitQuirks: ['unit-quirk'],
      pilotAbilities: ['unit-ability'],
      neuralInterfaceActive: undefined,
      neuralInterfaceMode: undefined,
      hasDNICockpitMod: undefined,
      isQuadMek: true,
      isTripodMek: false,
      destroyedLocations: undefined,
      unitType: 'BattleMech',
    });
    expect(
      buildPsrUnitModifierInputs(state, { id: 'bare' } as IGameUnit),
    ).toMatchObject({ unitQuirks: [], pilotAbilities: [], isQuadMek: false });
  });
});
