/**
 * The local battle panel takes attacker and target weight from the engine's
 * own tonnage map (`projectAdaptedUnits`, the source the engine's physical
 * command reads through `buildInteractiveSessionUnitMaps`), never from the
 * 65-ton stand-in, and never uses the attacker's mass for the target. Charge
 * and DFA rows, the inline preview and the commit all agree with the shared damage
 * owners in `physicalAttacks/damage.ts`.
 *
 * The panel is rendered without an `attackerTonnage` prop, as
 * `GameSessionPage` mounts it through `CombatPlanningPanel`.
 *
 * @spec openspec/specs/physical-attack-system/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameSession, IUnitGameState } from '@/types/gameplay';
import type {
  IPhysicalAttackInput,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import {
  Facing,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { projectAdaptedUnits } from '@/utils/gameplay/adaptedUnitProjection';
import {
  calculateChargeDamageToAttacker,
  calculateChargeDamageToTarget,
  calculateDFADamageToAttacker,
  calculateDFADamageToTarget,
} from '@/utils/gameplay/physicalAttacks/damage';

import { PhysicalAttackPanel } from '../PhysicalAttackPanel';
import { EMPTY_DAMAGE } from '../PhysicalAttackPanel.helpers';

const ATTACKER = 'light-attacker';
const TARGET = 'assault-target';
const HEXES_MOVED = 5;
const STAND_IN_TONNAGE = 65;

/** Catalog weights, projected by the engine's one tonnage owner. */
const { tonnageByUnit } = projectAdaptedUnits([
  { id: ATTACKER, tonnage: 35, walkMP: 6, runMP: 9, jumpMP: 6 },
  { id: TARGET, tonnage: 80, walkMP: 4, runMP: 6, jumpMP: 0 },
]);
const ATTACKER_TONS = tonnageByUnit.get(ATTACKER) as number;
const TARGET_TONS = tonnageByUnit.get(TARGET) as number;

function ruleInput(
  attackType: PhysicalAttackType,
  attackerTonnage: number,
  targetTonnage: number,
): IPhysicalAttackInput {
  return {
    attackType,
    attackerTonnage,
    targetTonnage,
    pilotingSkill: 5,
    componentDamage: EMPTY_DAMAGE,
    hexesMoved: HEXES_MOVED,
  };
}

interface IExpected {
  readonly toTarget: number;
  readonly toAttacker: number;
}

function expectedFor(
  attackType: 'charge' | 'dfa',
  attackerTonnage: number,
  targetTonnage: number,
): IExpected {
  const input = ruleInput(attackType, attackerTonnage, targetTonnage);
  return attackType === 'charge'
    ? {
        toTarget: calculateChargeDamageToTarget(input),
        toAttacker: calculateChargeDamageToAttacker(input),
      }
    : {
        toTarget: calculateDFADamageToTarget(input),
        toAttacker: calculateDFADamageToAttacker(input),
      };
}

const CASES = [
  { attackType: 'charge' as const, movement: MovementType.Run },
  { attackType: 'dfa' as const, movement: MovementType.Jump },
];

function unitState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  extra: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...extra,
  } as IUnitGameState;
}

function rosterUnit(id: string, name: string, side: GameSide) {
  return {
    id,
    name,
    side,
    unitRef: `${id}-ref`,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    tonnage: tonnageByUnit.get(id),
  };
}

function buildSession(movement: MovementType): IGameSession {
  return {
    id: 'tonnage-session',
    config: { optionalRules: [], fogOfWar: false },
    units: [
      rosterUnit(ATTACKER, 'Light Attacker', GameSide.Player),
      rosterUnit(TARGET, 'Assault Target', GameSide.Opponent),
    ],
    events: [],
    currentState: {
      phase: GamePhase.PhysicalAttack,
      turn: 1,
      turnEvents: [],
      units: {
        [ATTACKER]: unitState(
          ATTACKER,
          GameSide.Player,
          { q: 0, r: 0 },
          {
            movementThisTurn: movement,
            hexesMovedThisTurn: HEXES_MOVED,
            tonnage: ATTACKER_TONS,
          },
        ),
        [TARGET]: unitState(
          TARGET,
          GameSide.Opponent,
          { q: 1, r: 0 },
          {
            tonnage: TARGET_TONS,
          },
        ),
      },
    },
  } as unknown as IGameSession;
}

/**
 * The engine owns `tonnageByUnit`; the panel reaches it through the session
 * handle. `getUnitTonnage` is the recommended read-only accessor over that
 * map (the same entries `applyPhysicalAttack` resolves with).
 */
function interactiveSessionFor(session: IGameSession): InteractiveSession {
  return {
    getSession: () => session,
    getGrid: () => null,
    getUnitWeapons: () => [],
    getUnitTonnage: (unitId: string) => tonnageByUnit.get(unitId),
    completePhysicalAttack: jest.fn(),
  } as unknown as InteractiveSession;
}

function seed(
  movement: MovementType,
  attackType: PhysicalAttackType | null = null,
): IGameSession {
  const session = buildSession(movement);
  useGameplayStore.setState({
    session,
    interactiveSession: interactiveSessionFor(session),
    ui: { ...useGameplayStore.getState().ui, selectedUnitId: ATTACKER },
  });
  usePhysicalAttackPlanStore.setState({
    physicalAttackPlan: {
      ...usePhysicalAttackPlanStore.getState().physicalAttackPlan,
      targetUnitId: TARGET,
      attackType,
      limb: null,
    },
  });
  return session;
}

describe('PhysicalAttackPanel weights from the engine tonnage source', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('uses fixtures that separate real weights, the stand-in and substitution', () => {
    expect(ATTACKER_TONS).toBe(35);
    expect(TARGET_TONS).toBe(80);
    for (const { attackType } of CASES) {
      const real = expectedFor(attackType, ATTACKER_TONS, TARGET_TONS);
      const standIn = expectedFor(
        attackType,
        STAND_IN_TONNAGE,
        STAND_IN_TONNAGE,
      );
      const swapped = expectedFor(attackType, ATTACKER_TONS, ATTACKER_TONS);
      expect(real.toTarget).not.toBe(standIn.toTarget);
      expect(real.toAttacker).not.toBe(standIn.toAttacker);
      if (attackType === 'charge') {
        // Charge self-risk is the target's weight; DFA's is the attacker's.
        expect(real.toAttacker).not.toBe(swapped.toAttacker);
      }
    }
  });

  it.each(CASES)(
    'shows the $attackType row damage and self-risk from the real weights',
    ({ attackType, movement }) => {
      seed(movement);
      render(<PhysicalAttackPanel />);

      const row = screen.getByTestId(
        `physical-attack-option-${attackType}-body`,
      );
      const { toTarget, toAttacker } = expectedFor(
        attackType,
        ATTACKER_TONS,
        TARGET_TONS,
      );
      expect(row).toHaveTextContent(`— ${toTarget} dmg`);
      expect(row).toHaveTextContent(`self ${toAttacker}`);
    },
  );

  it.each(CASES)(
    'forecasts the $attackType with the same damage and self-risk as the row',
    ({ attackType, movement }) => {
      seed(movement, attackType);
      render(<PhysicalAttackPanel />);

      const modal = screen.getByTestId('physical-attack-preview');
      const { toTarget, toAttacker } = expectedFor(
        attackType,
        ATTACKER_TONS,
        TARGET_TONS,
      );
      expect(
        within(modal).getByTestId('physical-forecast-damage'),
      ).toHaveTextContent(new RegExp(`^${toTarget}$`));
      expect(
        within(modal).getByTestId('physical-forecast-self-damage'),
      ).toHaveTextContent(`Self-risk: ${toAttacker} damage to attacker`);

      const row = screen.getByTestId(
        `physical-attack-option-${attackType}-body`,
      );
      expect(row).toHaveTextContent(`— ${toTarget} dmg`);
      expect(row).toHaveTextContent(`self ${toAttacker}`);
    },
  );

  it.each(CASES)(
    'commits the $attackType with the attacker and target weights, not swapped',
    ({ attackType, movement }) => {
      seed(movement, attackType);
      const commitPhysicalAttack = jest.fn().mockReturnValue(null);
      usePhysicalAttackPlanStore.setState({ commitPhysicalAttack });
      render(<PhysicalAttackPanel />);

      fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));

      expect(commitPhysicalAttack).toHaveBeenCalledTimes(1);
      expect(commitPhysicalAttack).toHaveBeenCalledWith(
        expect.objectContaining({
          attackerId: ATTACKER,
          attackerTonnage: ATTACKER_TONS,
          targetTonnage: TARGET_TONS,
        }),
      );
    },
  );
});
