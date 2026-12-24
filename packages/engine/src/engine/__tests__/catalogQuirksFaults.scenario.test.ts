/**
 * Quirks of a fault or a knack in a catalog unit's works, fought in a player's
 * battle (MegaMek 48fcb2f64a1b ComputeAbilityMods.java:91-98,
 * TWGameManager.java:22933-22939, BackwardStep.java:65).
 */
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
  type IAttackDeclaredPayload,
  type ICriticalHitResolvedPayload,
} from '@/types/gameplay';
import { backwardCapability } from '@/utils/gameplay/movement/backwardMove';
import { getMaxMP } from '@/utils/gameplay/movement/movementCapability';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';
import { ATLAS, payloads, reach } from './catalogQuirks.test-helpers';

describe('a mis-repaired or mis-replaced weapon', () => {
  const SWORDSMAN = 'battlemechs/1-age-of-war/standard/Swordsman SWD-1';

  /** The autocannon's target number with these quirks on it. */
  function toHit(quirks: readonly string[], rules: readonly string[] = []) {
    const file = {
      ...readCatalogUnit(SWORDSMAN),
      weaponQuirks: { 'LT:1:Autocannon/5': quirks },
    } as CatalogUnitFile;
    const battle = catalogBattle(file, 3, ATLAS, rules);
    const gun = battle.attacker.weapons.find((w) => /ac\/5/i.test(w.name))!;
    battle.fire([gun.id], []);
    return payloads<IAttackDeclaredPayload>(
      battle,
      GameEventType.AttackDeclared,
    ).at(-1)!.toHitNumber!;
  }

  it.each(['misrepaired_weapon', 'misreplaced_weapon'])(
    'adds 1 to hit: %s',
    (quirk) => {
      expect(toHit([quirk])).toBe(toHit([]) + 1);
      expect(toHit([quirk], [QUIRKS_OFF])).toBe(toHit([]));
    },
  );
});

describe('Fragile Fuel Tank', () => {
  /** Front armor 2, structure 5: a medium laser reaches the structure. */
  const THIN = 'vehicles/BattleMech Recovery Vehicle';

  /**
   * One medium laser at a tank's side: location 5, no motive damage, a
   * critical roll of 6 (cargo hit), then `tank` as the fuel tank's two dice.
   */
  function hit(
    tank: readonly number[],
    { engine = 'ICE', quirks = ['fragile_fuel'], rules = [] as string[] } = {},
  ) {
    const file = {
      ...readCatalogUnit(THIN),
      engine: { type: engine, rating: 250 },
      quirks,
    };
    const battle = catalogBattle(ATLAS, 3, file, rules);
    const laser = battle.attacker.weapons.find((w) =>
      /medium laser/i.test(w.name),
    )!;
    const { diceDrawn } = battle.fire(
      [laser.id],
      [6, 6, 2, 3, 1, 3, 1, 3, 3, 3, 3, 3, tank[0], 3, tank[1], 3],
    );
    return {
      hits: payloads<ICriticalHitResolvedPayload>(
        battle,
        GameEventType.CriticalHitResolved,
      ).map(({ effect }) => effect),
      lost: battle.session.getSession().currentState.units.target.destroyed,
      diceDrawn,
    };
  }

  it('blows a fuel engine’s tank on 10 after a critical', () => {
    expect(hit([6, 4])).toMatchObject({
      hits: ['cargo_hit', 'fuel_tank'],
      lost: true,
    });
  });

  it('holds on 9', () => {
    expect(hit([5, 4])).toMatchObject({ hits: ['cargo_hit'], lost: false });
  });

  it.each([
    ['a fusion engine', { engine: 'FUSION' }],
    ['no quirk', { quirks: [] }],
    ['quirks off', { rules: [QUIRKS_OFF] }],
  ])('rolls nothing with %s', (_case, setting) => {
    const without = hit([6, 4], setting);
    expect(without).toMatchObject({ hits: ['cargo_hit'], lost: false });
    expect(without.diceDrawn).toBeLessThan(hit([6, 4]).diceDrawn);
  });
});

describe('Power Reverse', () => {
  const BARDICHE = 'vehicles/Bardiche Heavy Strike Tank';

  /** A Bardiche to move, facing north. */
  function mover(rules: readonly string[] = []) {
    const battle = catalogBattle(BARDICHE, 3, ATLAS, rules);
    reach(battle, GamePhase.Movement);
    const active = battle.session.getActiveUnitId();
    if (active === 'target') battle.session.passActivation(active);
    return battle;
  }

  const backingMP = (battle: ReturnType<typeof mover>) => {
    const capability = battle.session.getMovementCapability('attacker')!;
    return [MovementType.Walk, MovementType.Run, MovementType.Sprint].map(
      (type) => getMaxMP(backwardCapability(capability), type),
    );
  };

  it('backs away at a run', () => {
    expect(backingMP(mover())).toEqual([5, 8, 0]);
    expect(backingMP(mover([QUIRKS_OFF]))).toEqual([5, 0, 0]);
  });

  it('spends more than its walking MP going backwards', () => {
    const battle = mover();
    const { position } =
      battle.session.getSession().currentState.units.attacker;
    battle.session.applyMovement(
      'attacker',
      { q: position.q, r: position.r + 7 },
      Facing.North,
      MovementType.Run,
      undefined,
      undefined,
      { backward: true },
    );
    expect(
      battle.session.getSession().currentState.units.attacker,
    ).toMatchObject({
      movedBackwardThisTurn: true,
      hexesMovedThisTurn: 7,
    });
  });
});
