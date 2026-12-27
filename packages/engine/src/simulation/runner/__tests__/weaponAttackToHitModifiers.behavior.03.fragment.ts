import { createC3Scenario } from './weaponAttackToHitModifiers.behavior.c3.test-helpers';
import {
  GameSide,
  TerrainType,
  calculateLOS,
  createGrid,
  runModifierScenario,
  attackDeclaredPayload,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  it('requires C3 spotter line of sight when PLAYTEST_3 is enabled', () => {
    const c3State = createC3Scenario({
      networkId: 'runner-c3-playtest3-los',
      spotterPosition: { q: 2, r: 1 },
    });
    const grid = createGrid(TerrainType.Clear, [
      {
        q: 1,
        r: 1,
        terrain: JSON.stringify([
          { type: TerrainType.HeavyWoods, level: 1 },
          { type: TerrainType.LightWoods, level: 1 },
        ]),
      },
    ]);

    expect(
      calculateLOS(c3State.units['player-1'].position, { q: 0, r: 0 }, grid)
        .hasLOS,
    ).toBe(true);
    expect(calculateLOS({ q: 2, r: 1 }, { q: 0, r: 0 }, grid).hasLOS).toBe(
      false,
    );

    const payload = attackDeclaredPayload(
      runModifierScenario({
        state: c3State,
        grid,
        optionalRules: ['PLAYTEST_3'],
      }),
    );

    expect(payload).toMatchObject({
      range: 'medium',
      toHitNumber: 6,
    });
    expectModifier(payload, {
      name: 'Range (medium)',
      value: 2,
      source: 'range',
    });
    expect(payload.modifiers).not.toContainEqual(
      expect.objectContaining({ name: 'C3 Network' }),
    );
  });

  it('keeps C3 range sharing under PLAYTEST_3 when the spotter has line of sight', () => {
    const c3State = createC3Scenario({
      networkId: 'runner-c3-playtest3-clear',
    });

    const payload = attackDeclaredPayload(
      runModifierScenario({
        state: c3State,
        optionalRules: ['PLAYTEST_3'],
      }),
    );

    expect(payload).toMatchObject({
      range: 'medium',
      toHitNumber: 4,
    });
    expectModifier(payload, {
      name: 'Range (short)',
      value: 0,
      source: 'range',
    });
    expectModifier(payload, {
      name: 'C3 Network',
      value: 0,
      source: 'equipment',
    });
  });

  it('hydrates iNARC ECM pod disruption before runner C3 range math', () => {
    const c3State = createC3Scenario({
      networkId: 'runner-c3-ecm',
      attacker: { iNarcPods: [{ teamId: GameSide.Opponent, podType: 'ecm' }] },
    });

    const payload = attackDeclaredPayload(
      runModifierScenario({ state: c3State }),
    );

    expect(payload).toMatchObject({
      range: 'medium',
      toHitNumber: 6,
    });
    expectModifier(payload, {
      name: 'Range (medium)',
      value: 2,
      source: 'range',
    });
    expect(payload.modifiers).not.toContainEqual(
      expect.objectContaining({ name: 'C3 Network' }),
    );
  });
});
