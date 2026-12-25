/**
 * Quirks of a fault or a knack in a catalog unit's works, fought in a player's
 * battle (MegaMek 48fcb2f64a1b ComputeAbilityMods.java:91-98,
 * TWGameManager.java:22933-22939, BackwardStep.java:65).
 */
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameSide,
  GameEventType,
  GamePhase,
  MovementType,
  type IAttackDeclaredPayload,
  type ICriticalHitResolvedPayload,
  type ICoolingFlawCheckedPayload,
  type IHeatPayload,
} from '@/types/gameplay';
import { backwardCapability } from '@/utils/gameplay/movement/backwardMove';
import { getMaxMP } from '@/utils/gameplay/movement/movementCapability';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers';

import {
  catalogBattle,
  readCatalogUnit,
  adapted,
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
   * critical roll of 6 (nobody aboard, so a weapon jam), then `tank` as the
   * fuel tank's two dice.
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
      hits: ['weapon_jammed', 'fuel_tank'],
      lost: true,
    });
  });

  it('holds on 9', () => {
    expect(hit([5, 4])).toMatchObject({ hits: ['weapon_jammed'], lost: false });
  });

  it.each([
    ['a fusion engine', { engine: 'FUSION' }],
    ['no quirk', { quirks: [] }],
    ['quirks off', { rules: [QUIRKS_OFF] }],
  ])('rolls nothing with %s', (_case, setting) => {
    const without = hit([6, 4], setting);
    expect(without).toMatchObject({ hits: ['weapon_jammed'], lost: false });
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

describe('Ammo Feed Problem', () => {
  const SWORDSMAN = 'battlemechs/1-age-of-war/standard/Swordsman SWD-1';

  /**
   * The autocannon fired on an attack roll of `attack`, then `check` as the
   * two dice of the feed.
   */
  function shoot(
    check: readonly number[],
    { quirks = ['ammo_feed_problems'], attack = [1, 1], rules = [''] } = {},
  ) {
    const file = {
      ...readCatalogUnit(SWORDSMAN),
      weaponQuirks: { 'LT:1:Autocannon/5': quirks },
    } as CatalogUnitFile;
    const battle = catalogBattle(file, 3, ATLAS, rules.filter(Boolean));
    const gun = battle.attacker.weapons.find((w) => /ac\/5/i.test(w.name))!;
    battle.fire([gun.id], [...attack, ...check]);
    const unit = battle.session.getSession().currentState.units.attacker;
    return {
      jammed: unit.jammedWeapons?.includes(gun.id) ?? false,
      destroyed: unit.componentDamage!.weaponsDestroyed.includes(gun.id),
      leftTorso: unit.structure.left_torso,
      rounds: Object.values(unit.ammoState ?? {}).reduce(
        (sum, bin) => sum + bin.remainingRounds,
        0,
      ),
    };
  }

  const whole = () => shoot([6, 6], { quirks: [] });

  it('jams the gun and loses the shot on a feed roll of 10 or 11', () => {
    expect(shoot([5, 5])).toEqual({ ...whole(), jammed: true });
  });

  it('sets a round off in the gun on a 12', () => {
    const blown = shoot([6, 6]);
    expect(blown).toMatchObject({ jammed: true, destroyed: true });
    expect(blown.leftTorso).toBe(whole().leftTorso - 5);
    expect(blown.rounds).toBe(whole().rounds);
  });

  it.each([
    ['on a 9', [5, 4], {}],
    ['on any other attack roll', [6, 6], { attack: [1, 2] }],
    ['with quirks off', [6, 6], { rules: [QUIRKS_OFF] }],
  ])('leaves the gun alone %s', (_case, check, setting) => {
    expect(shoot(check, setting)).toMatchObject({
      jammed: false,
      destroyed: false,
    });
  });
});

describe('Flawed Cooling System', () => {
  const ATLAS_FILE = 'battlemechs/2-star-league/standard/Atlas AS7-D';

  /**
   * An AC/20's 20 damage on an Atlas with the quirk, every die a `die`, then
   * play on through that turn's heat.
   */
  function struck(die: number, rules: readonly string[] = []) {
    const file = {
      ...readCatalogUnit(ATLAS_FILE),
      quirks: ['flawed_cooling'],
    };
    const battle = catalogBattle(ATLAS, 3, file, rules);
    const gun = battle.attacker.weapons.find((w) => /ac\/20/i.test(w.name))!;
    battle.fire([gun.id], new Array<number>(40).fill(die));
    reach(battle, GamePhase.End);
    return {
      checks: payloads<ICoolingFlawCheckedPayload>(
        battle,
        GameEventType.CoolingFlawChecked,
      ),
      heat: payloads<IHeatPayload>(battle, GameEventType.HeatGenerated).filter(
        ({ source }) => source === 'flawed_cooling',
      ),
    };
  }

  it('breaks on a 10 after 20 damage in a phase, and then makes 5 heat', () => {
    const { checks, heat } = struck(5);
    expect(checks).toEqual([
      { unitId: 'target', reason: 'damage', roll: 10, active: true },
    ]);
    expect(heat).toMatchObject([{ unitId: 'target', amount: 5 }]);
  });

  it('holds below 10', () => {
    const { checks, heat } = struck(4);
    expect(checks).toEqual([
      { unitId: 'target', reason: 'damage', roll: 8, active: false },
    ]);
    expect(heat).toEqual([]);
  });

  it('is not rolled with quirks off', () => {
    expect(struck(5, [QUIRKS_OFF])).toEqual({ checks: [], heat: [] });
  });
});

describe('Ammo Feed Problem on a vehicle', () => {
  /** A turret gun over a turret of structure 5 or 6. */
  const VEDETTE = 'vehicles/Vedette Medium Tank (AC-10)';
  const BULLDOG = 'vehicles/Bulldog Medium Tank (AC2)';

  it('carries the quirk of a catalog vehicle into the battle', () => {
    const kite = adapted(
      'vehicles/Red Kite Attack VTOL',
      GameSide.Player,
      'kite',
    );
    expect(kite.weaponQuirks).toEqual(
      Object.fromEntries(
        kite.weapons.map(({ id }) => [id, ['ammo_feed_problems']]),
      ),
    );
    expect(kite.weapons).toHaveLength(6);
  });

  const byLocation = (values: object) =>
    values as Partial<Record<string, number>>;

  /** A turret autocannon fired on `attack`, then `check` for its feed. */
  function shoot(
    source: string,
    mount: string,
    check: readonly number[],
    { attack = [1, 1], rules = [] as string[], hasCase = false } = {},
  ) {
    const unit = readCatalogUnit(source);
    const file = {
      ...unit,
      ...(hasCase && {
        equipment: [
          ...(unit.equipment as readonly unknown[]),
          { id: 'iscase', name: 'ISCASE', location: 'BODY' },
        ],
      }),
      weaponQuirks: { [mount]: ['ammo_feed_problems'] },
    } as CatalogUnitFile;
    const battle = catalogBattle(file, 3, ATLAS, rules);
    const gun = battle.attacker.weapons.find((w) =>
      /autocannon|ac\//i.test(w.name),
    )!;
    battle.fire([gun.id], [...attack, ...check]);
    const state = battle.session.getSession().currentState.units.attacker;
    const vehicle =
      state.combatState?.kind === 'vehicle' ? state.combatState.state : null;
    return {
      jammed: state.jammedWeapons?.includes(gun.id) ?? false,
      gone: state.componentDamage?.weaponsDestroyed.includes(gun.id) ?? false,
      turret: byLocation(vehicle!.structure)[VehicleLocation.TURRET],
      rear: byLocation(vehicle!.armor)[VehicleLocation.REAR],
      lost: state.destroyed,
    };
  }

  const vedette = (check: readonly number[], setting = {}) =>
    shoot(VEDETTE, 'TU:0:Autocannon/10', check, setting);

  it('jams the gun on a feed roll of 10', () => {
    expect(vedette([5, 5])).toMatchObject({
      jammed: true,
      gone: false,
      lost: false,
    });
  });

  it('sets a round off in the gun on a 12, into the turret structure', () => {
    expect(shoot(BULLDOG, 'TU:2:Autocannon/2', [6, 6])).toMatchObject({
      jammed: true,
      gone: true,
      turret: 4,
      lost: false,
    });
  });

  it('wrecks a vehicle whose location the round empties', () => {
    expect(vedette([6, 6])).toMatchObject({ gone: true, lost: true });
  });

  it('sends the blast to the rear armor with CASE', () => {
    const cased = vedette([6, 6], { hasCase: true });
    expect(cased).toMatchObject({ gone: true, turret: 5, lost: false });
    expect(cased.rear).toBe(vedette([5, 5], { hasCase: true }).rear! - 10);
  });

  it.each([
    ['on a 9', [5, 4], {}],
    ['on any other attack roll', [6, 6], { attack: [1, 2] }],
    ['with quirks off', [6, 6], { rules: [QUIRKS_OFF] }],
  ])('leaves the gun alone %s', (_case, check, setting) => {
    expect(vedette(check, setting)).toMatchObject({
      jammed: false,
      gone: false,
      lost: false,
    });
  });
});
