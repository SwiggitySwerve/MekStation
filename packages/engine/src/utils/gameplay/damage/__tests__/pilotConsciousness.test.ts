import { scriptedD6 } from '../../__tests__/battlemechPhysicalCombat.behavior.test-helpers';
import {
  applyPilotDamage,
  resolvePilotWakeUpCheck,
  type IUnitDamageState,
} from '../index';
import { damageState } from './damageState.test-helpers';

const BASE_STATE: IUnitDamageState = {
  ...damageState({}, {}, {}),
  pilotWounds: 1,
};

describe('pilot consciousness SPA modifiers', () => {
  it.each<[string, Partial<IUnitDamageState>, number, boolean]>([
    ['no ability', {}, 5, false],
    ['Pain Resistance', { pilotAbilities: ['pain-resistance'] }, 4, true],
    ['Iron Man', { pilotAbilities: ['iron-man'] }, 5, false],
    ['the legacy toughness alias', { pilotAbilities: ['toughness'] }, 5, false],
    ['numeric RPG Toughness', { pilotToughness: 1 }, 4, true],
  ])(
    'sets the consciousness target number with %s',
    (_name, overrides, target, conscious) => {
      const { result, state } = applyPilotDamage(
        { ...BASE_STATE, ...overrides },
        1,
        'head_hit',
        scriptedD6([2, 2]),
      );

      expect(result).toMatchObject({
        totalWounds: 2,
        consciousnessTarget: target,
        conscious,
      });
      expect(state.pilotConscious).toBe(conscious);
    },
  );

  it('raises the number for a score below 0, as MegaMek does', () => {
    // RulesPilot.java:72 takes the score off without a limit.
    const { result } = applyPilotDamage(
      { ...BASE_STATE, pilotToughness: -1 },
      1,
      'head_hit',
      scriptedD6([2, 3]),
    );
    expect(result).toMatchObject({ consciousnessTarget: 6, conscious: false });
  });

  it('spends edge_when_ko to reroll a failed consciousness check', () => {
    const withEdge = applyPilotDamage(
      {
        ...BASE_STATE,
        edgePointsRemaining: 1,
        pilotAbilities: ['edge_when_ko'],
        turn: 7,
        unitId: 'atlas-1',
      },
      1,
      'head_hit',
      scriptedD6([1, 1, 6, 6]),
    );

    expect(withEdge.result).toMatchObject({
      totalWounds: 2,
      consciousnessTarget: 5,
      conscious: true,
      edgeReroll: true,
      edgeSuperseded: true,
      edgeTrigger: 'edge_when_ko',
      edgePointsRemaining: 0,
    });
    expect(withEdge.result.supersededConsciousnessRoll?.total).toBe(2);
    expect(withEdge.result.consciousnessRoll?.total).toBe(12);
    expect(withEdge.state).toMatchObject({
      pilotConscious: true,
      edgePointsRemaining: 0,
    });
  });

  it('does not spend generic Edge without the KO trigger-specific ability', () => {
    const withGenericEdgeOnly = applyPilotDamage(
      {
        ...BASE_STATE,
        edgePointsRemaining: 1,
        pilotAbilities: ['edge'],
        turn: 7,
        unitId: 'atlas-1',
      },
      1,
      'head_hit',
      scriptedD6([1, 1, 6, 6]),
    );

    expect(withGenericEdgeOnly.result).toMatchObject({
      totalWounds: 2,
      consciousnessTarget: 5,
      conscious: false,
    });
    expect(withGenericEdgeOnly.result.edgeReroll).toBeUndefined();
    expect(
      withGenericEdgeOnly.result.supersededConsciousnessRoll,
    ).toBeUndefined();
    expect(withGenericEdgeOnly.state).toMatchObject({
      pilotConscious: false,
      edgePointsRemaining: 1,
    });
  });

  it('does not spend edge_when_ko when the first consciousness roll passes', () => {
    const withUnusedEdge = applyPilotDamage(
      {
        ...BASE_STATE,
        edgePointsRemaining: 1,
        pilotAbilities: ['edge_when_ko'],
        turn: 7,
        unitId: 'atlas-1',
      },
      1,
      'head_hit',
      scriptedD6([6, 6]),
    );

    expect(withUnusedEdge.result).toMatchObject({
      totalWounds: 2,
      consciousnessTarget: 5,
      conscious: true,
    });
    expect(withUnusedEdge.result.edgeReroll).toBeUndefined();
    expect(withUnusedEdge.state.edgePointsRemaining).toBe(1);
  });

  it.each([
    { name: 'no ability', abilities: [], target: 5, conscious: false },
    {
      name: 'Pain Resistance',
      abilities: ['pain-resistance'],
      target: 4,
      conscious: true,
    },
    { name: 'Iron Man', abilities: ['iron-man'], target: 5, conscious: false },
  ])(
    'sets the wake-up target number with $name',
    ({ abilities, target, conscious }) => {
      expect(
        resolvePilotWakeUpCheck(2, false, abilities, scriptedD6([2, 2])),
      ).toMatchObject({
        wakeUpCheckRequired: true,
        wakeUpTarget: target,
        conscious,
      });
    },
  );

  it('rolls no wake-up check for a conscious pilot', () => {
    expect(
      resolvePilotWakeUpCheck(2, true, ['pain-resistance'], scriptedD6([6, 6])),
    ).toEqual({ wakeUpCheckRequired: false });
  });
});
