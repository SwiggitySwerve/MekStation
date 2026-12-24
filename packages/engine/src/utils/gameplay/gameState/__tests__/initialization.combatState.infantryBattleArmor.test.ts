import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createInitialUnitState } from '../initialization';
import {
  POSITION,
  SAMPLE_BA_INIT,
  baseGameUnit,
  makeInfantryUnit,
} from './initialization.combatState.fixtures';

describe('createInitialUnitState infantry seeding', () => {
  it("seeds combatState with kind='platoon' for INFANTRY", () => {
    const unit = baseGameUnit({
      id: 'inf-1',
      unitType: UnitType.INFANTRY,
      infantryInit: makeInfantryUnit(),
    });
    const state = createInitialUnitState(unit, POSITION);

    expect(state.combatState?.kind).toBe('platoon');
    if (state.combatState?.kind === 'platoon') {
      expect(state.combatState.state.startingTroopers).toBe(28);
      expect(state.combatState.state.survivingTroopers).toBe(28);
      expect(state.combatState.state.hasAntiMechTraining).toBe(true);
    }
  });

  it('throws when infantryInit is missing for INFANTRY', () => {
    const unit = baseGameUnit({ id: 'inf-2', unitType: UnitType.INFANTRY });
    expect(() => createInitialUnitState(unit, POSITION)).toThrow(
      /inf-2.*infantryInit/i,
    );
  });

  it("narrows on combatState.kind === 'platoon' for downstream consumers", () => {
    const unit = baseGameUnit({
      id: 'inf-narrow',
      unitType: UnitType.INFANTRY,
      infantryInit: makeInfantryUnit(),
    });
    const state: IUnitGameState = createInitialUnitState(unit, POSITION);

    if (state.combatState?.kind === 'platoon') {
      const survivingTroopers: number =
        state.combatState.state.survivingTroopers;
      expect(survivingTroopers).toBe(28);
    } else {
      throw new Error('expected platoon combatState');
    }
  });
});

describe('createInitialUnitState battle armor seeding', () => {
  it("seeds combatState with kind='squad' for BATTLE_ARMOR", () => {
    const unit = baseGameUnit({
      id: 'ba-1',
      unitType: UnitType.BATTLE_ARMOR,
      battleArmorInit: SAMPLE_BA_INIT,
    });
    const state = createInitialUnitState(unit, POSITION);

    expect(state.combatState?.kind).toBe('squad');
    if (state.combatState?.kind === 'squad') {
      expect(state.combatState.state.squadSize).toBe(5);
      expect(state.combatState.state.troopers).toHaveLength(5);
      expect(
        state.combatState.state.troopers.every(
          (trooper: { alive: boolean }) => trooper.alive,
        ),
      ).toBe(true);
    }
  });

  it('throws when battleArmorInit is missing or incomplete', () => {
    const missingBlock = baseGameUnit({
      id: 'ba-2',
      unitType: UnitType.BATTLE_ARMOR,
    });
    const missingArmor = baseGameUnit({
      id: 'ba-3',
      unitType: UnitType.BATTLE_ARMOR,
      battleArmorInit: {
        squadSize: 4,
        armorPointsPerTrooper: undefined as unknown as number,
      },
    });

    expect(() => createInitialUnitState(missingBlock, POSITION)).toThrow(
      /ba-2.*battleArmorInit/i,
    );
    expect(() => createInitialUnitState(missingArmor, POSITION)).toThrow(
      /ba-3.*armorPointsPerTrooper/i,
    );
  });
});

/** What a campaign carries into the next battle, without any other damage. */
const carried = (
  armor: Record<string, number>,
  structure: Record<string, number>,
): IGameUnit['campaignCondition'] => ({
  pilotWounds: 0,
  heat: 0,
  armor,
  structure,
  ammo: {},
});

describe('createInitialUnitState with the losses of an earlier battle', () => {
  it('starts a platoon with the troopers it has left', () => {
    const unit = baseGameUnit({
      unitType: UnitType.INFANTRY,
      infantryInit: makeInfantryUnit(),
    });
    const state = createInitialUnitState(
      unit,
      POSITION,
      undefined,
      undefined,
      carried({ platoon: 0 }, { platoon: 9 }),
    );

    expect(state.structure).toEqual({ platoon: 9 });
    expect(state.combatState).toMatchObject({
      kind: 'platoon',
      state: { startingTroopers: 28, survivingTroopers: 9, destroyed: false },
    });
  });

  it('starts a squad with its dead troopers dead and the armor of the rest', () => {
    const unit = baseGameUnit({
      unitType: UnitType.BATTLE_ARMOR,
      battleArmorInit: { ...SAMPLE_BA_INIT, squadSize: 3 },
    });
    const state = createInitialUnitState(
      unit,
      POSITION,
      undefined,
      undefined,
      carried(
        { trooper_1: 4, trooper_2: 2, trooper_3: 0 },
        { trooper_1: 1, trooper_2: 0, trooper_3: 1 },
      ),
    );

    expect(state.combatState).toMatchObject({
      kind: 'squad',
      state: {
        squadSize: 3,
        destroyed: false,
        troopers: [
          { alive: true, armorRemaining: 4 },
          { alive: false, armorRemaining: 0 },
          { alive: true, armorRemaining: 0 },
        ],
      },
    });
  });
});
