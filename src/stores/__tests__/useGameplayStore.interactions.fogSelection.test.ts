/**
 * An empty-looking hex click must not reveal whether fog hides a unit there.
 * The interactive hex click clears the unit selection (SelectUnit) or the
 * locked attack target (WeaponAttack) when the viewer sees no occupant; a
 * unit `isUnitHiddenFromViewer` withholds counts as no occupant, so the
 * selection reacts exactly as it does on a truly empty hex. A visible
 * occupant, or any occupant with fog off, still keeps the selection, and a
 * fogged contact selected for inspection stays selected on an occupied hex.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { describe, expect, it, jest } from '@jest/globals';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameSession } from '@/types/gameplay';

import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { GamePhase, GameSide } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import type { IAttackPlan } from '../useGameplayStore.combatFlows';

import { InteractivePhase } from '../useGameplayStore.helpers';
import { handleInteractiveHexClickLogic } from '../useGameplayStore.interactions';

const OWN_HEX = { q: 0, r: 0 };
const VISIBLE_HEX = { q: 1, r: 0 };
const FOGGED_HEX = { q: 3, r: 0 };
const EMPTY_HEX = { q: -3, r: 0 };

/**
 * Own unit with sensor range 2: the enemy one hex away is visible, the one
 * three hexes away is hidden by fog.
 */
function encounter(phase: GamePhase, fogOfWar: boolean): IGameSession {
  const base = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      optionalRules: [],
      victoryConditions: [],
      fogOfWar,
    },
    [
      baseGameUnit({ id: 'own' }),
      baseGameUnit({ id: 'seen', side: GameSide.Opponent }),
      baseGameUnit({ id: 'fogged', side: GameSide.Opponent }),
    ],
  );
  const units = base.currentState.units;
  return {
    ...base,
    currentState: {
      ...base.currentState,
      phase,
      units: {
        own: {
          ...units.own,
          position: OWN_HEX,
          sensorRange: 2,
        } as (typeof units)['own'],
        seen: { ...units.seen, position: VISIBLE_HEX },
        fogged: { ...units.fogged, position: FOGGED_HEX },
      },
    },
  };
}

type Slice = ReturnType<Parameters<typeof handleInteractiveHexClickLogic>[1]>;

interface IClickOutcome {
  readonly selectedUnitId: string | null;
  readonly interactivePhase: InteractivePhase;
  readonly clearAttackPlan: jest.Mock;
}

function click(
  hex: { q: number; r: number },
  {
    phase,
    fogOfWar = true,
    interactivePhase,
    selectedUnitId,
    targetUnitId = null,
  }: {
    readonly phase: GamePhase;
    readonly fogOfWar?: boolean;
    readonly interactivePhase: InteractivePhase;
    readonly selectedUnitId: string | null;
    readonly targetUnitId?: string | null;
  },
): IClickOutcome {
  const session = encounter(phase, fogOfWar);
  const interactiveSession = {
    getGrid: () => createRecoveredGridFromSession(session),
    getState: () => session.currentState,
    getSession: () => session,
  } as unknown as InteractiveSession;
  let state = {
    session,
    interactiveSession,
    interactivePhase,
    validMovementHexes: [],
    validTargetIds: [],
    hitChance: null,
    ui: { selectedUnitId, targetUnitId: null, queuedWeaponIds: [] },
    attackPlan: {
      targetUnitId,
      selectedWeapons: [],
      weaponModeError: null,
    } as IAttackPlan,
    unitWeapons: {},
  } as unknown as Slice;
  const get = () => state;
  const set = ((update: Partial<Slice> | ((s: Slice) => Partial<Slice>)) => {
    const partial = typeof update === 'function' ? update(state) : update;
    state = { ...state, ...partial };
  }) as Parameters<typeof handleInteractiveHexClickLogic>[2];
  const clearAttackPlan = jest.fn();
  handleInteractiveHexClickLogic(
    hex,
    get,
    set,
    () => undefined,
    clearAttackPlan,
  );
  return {
    selectedUnitId: state.ui.selectedUnitId,
    interactivePhase: state.interactivePhase,
    clearAttackPlan,
  };
}

describe('interactive hex click under fog of war', () => {
  const selectUnit = {
    phase: GamePhase.Movement,
    interactivePhase: InteractivePhase.SelectUnit,
    selectedUnitId: 'own',
  } as const;

  it('clears the selection on a hex hiding a fogged enemy, as on an empty hex', () => {
    expect(click(EMPTY_HEX, selectUnit).selectedUnitId).toBeNull();
    expect(click(FOGGED_HEX, selectUnit).selectedUnitId).toBeNull();
  });

  it('keeps the selection on a visible occupant', () => {
    expect(click(VISIBLE_HEX, selectUnit).selectedUnitId).toBe('own');
    expect(click(OWN_HEX, selectUnit).selectedUnitId).toBe('own');
  });

  it('keeps the selection on any occupant with fog off', () => {
    expect(
      click(FOGGED_HEX, { ...selectUnit, fogOfWar: false }).selectedUnitId,
    ).toBe('own');
  });

  it('keeps a fogged contact selected for inspection on an occupied hex', () => {
    expect(
      click(OWN_HEX, { ...selectUnit, selectedUnitId: 'fogged' })
        .selectedUnitId,
    ).toBe('fogged');
  });

  describe('with an attack target locked', () => {
    const weaponAttack = {
      phase: GamePhase.WeaponAttack,
      interactivePhase: InteractivePhase.SelectWeapons,
      selectedUnitId: 'own',
      targetUnitId: 'seen',
    } as const;

    it('clears the target on a hex hiding a fogged enemy, as on an empty hex', () => {
      for (const hex of [EMPTY_HEX, FOGGED_HEX]) {
        const outcome = click(hex, weaponAttack);
        expect(outcome.clearAttackPlan).toHaveBeenCalledTimes(1);
        expect(outcome.interactivePhase).toBe(InteractivePhase.SelectTarget);
      }
    });

    it('keeps the target on a visible occupant or with fog off', () => {
      expect(
        click(VISIBLE_HEX, weaponAttack).clearAttackPlan,
      ).not.toHaveBeenCalled();
      expect(
        click(FOGGED_HEX, { ...weaponAttack, fogOfWar: false }).clearAttackPlan,
      ).not.toHaveBeenCalled();
    });
  });
});
