/**
 * Angel ECM and ECCM, MegaMek 48fcb2f64a1b: the "ECM & ECCM" mode of an Angel
 * suite (Entity.java:14738-14744, ComputeECM.java:655-658 and 724-727), ECCM
 * over an enemy carrier (ComputeECM.java:402-455), and the Streak lock an Angel
 * ECM field breaks (StreakHandler.java:68 and 201, CLIATMHandler.java:412-419).
 */
import type {
  IAttackResolvedPayload,
  IGameEvent,
  IHexCoordinate,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import {
  type IElectronicWarfareState,
  electronicWarfareFromUnits,
  isLineUnderAngelECM,
} from '@/utils/gameplay/electronicWarfare';
import { missileShotContext } from '@/utils/gameplay/missileGuidance';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import {
  availableUnitOrders,
  unitSystemStatus,
} from '@/utils/gameplay/unitOrders';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Guardian ECM, Narc and an SRM 6. */
const RAVEN = 'battlemechs/3-succession-wars/advanced/Raven RVN-3L';
/** An Angel ECM suite. */
const FOX = 'battlemechs/4-clan-invasion/standard/Silver Fox SVR-5X';
/** An Angel ECM suite and an anti-missile system. */
const AMS_ANGEL = 'battlemechs/5-civil-war/standard/Atlas II AS7-D-H (Devlin)';
/** Two Streak SRM 6. */
const STREAKS = 'battlemechs/4-clan-invasion/standard/Black Hawk-KU BHKU-OR';
const IATM = 'battlemechs/5-civil-war/standard/Dragonfly Z';

const stateOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

/** Pass the units ahead of `id` until it is the one that acts. */
function activate(battle: ICatalogBattle, id: string): void {
  for (let passes = 0; passes < 4; passes++) {
    const active = battle.session.getActiveUnitId();
    if (active === id) return;
    if (!active) break;
    battle.session.passActivation(active);
  }
  throw new Error(`${id} never acts`);
}

function give(
  battle: ICatalogBattle,
  id: string,
  order: Parameters<ICatalogBattle['session']['giveUnitOrder']>[1],
): void {
  activate(battle, id);
  battle.session.giveUnitOrder(id, order);
}

/** Play on, running the attacker to `to` in the next movement phase. */
function runTo(battle: ICatalogBattle, to: IHexCoordinate): void {
  for (let steps = 0; steps < 10; steps++) {
    battle.session.advancePhase();
    if (stateOf(battle).phase === GamePhase.Movement) break;
  }
  battle.session.applyMovement('attacker', to, Facing.North, MovementType.Run);
  expect(stateOf(battle).units.attacker.position).toEqual(to);
  battle.nextWeaponPhase();
}

const weapons = (battle: ICatalogBattle, name: RegExp) =>
  battle.attacker.weapons.filter((w) => name.test(w.id)).map((w) => w.id);

const damageOf = (events: readonly IGameEvent[]) =>
  events
    .filter((e) => e.type === GameEventType.AttackResolved)
    .reduce(
      (sum, e) => sum + ((e.payload as IAttackResolvedPayload).damage ?? 0),
      0,
    );

/**
 * One launcher fires and hits, its cluster dice coming to 7: 4 missiles of an
 * SRM 6 (8 damage) and 2 of an iATM 3 (4), against 12 and 6 on a Streak lock.
 */
function salvo(battle: ICatalogBattle, mount: RegExp): number {
  const [launcher] = weapons(battle, mount);
  return damageOf(battle.fire([launcher], [6, 6, 3, 4]).events);
}

describe('an Angel suite on ECM & ECCM', () => {
  const dual = (battle: ICatalogBattle, id: string) => {
    give(battle, id, 'ecm-eccm');
    battle.nextWeaponPhase();
    expect(stateOf(battle).units[id].ecmMode).toBe('ecm-eccm');
  };

  it('is offered to an Angel suite alone, and read out', () => {
    const angel = catalogBattle(FOX, 6, ATLAS);
    activate(angel, 'attacker');
    expect(availableUnitOrders(angel.session.getSession(), 'attacker')).toEqual(
      ['eccm', 'ecm-eccm', 'ecm-off'],
    );
    angel.session.giveUnitOrder('attacker', 'ecm-eccm');
    expect(unitSystemStatus(stateOf(angel).units.attacker)).toEqual([
      'ECM Suite: ECM, ECM & ECCM from next turn',
    ]);

    const guardian = catalogBattle(RAVEN, 6, ATLAS);
    activate(guardian, 'attacker');
    expect(
      availableUnitOrders(guardian.session.getSession(), 'attacker'),
    ).toEqual(['eccm', 'ecm-off']);
  });

  it('covers its own side and counters ECM at once', () => {
    const battle = catalogBattle(FOX, 6, RAVEN);
    const covered = (from: string, to: string) =>
      missileShotContext(stateOf(battle), from, to, 8, 6).targetEcmProtected;
    expect(covered('attacker', 'target')).toBe(true);

    dual(battle, 'attacker');

    expect(covered('attacker', 'target')).toBe(false);
    expect(covered('target', 'attacker')).toBe(true);
  });

  it('loses its Angel strength in both', () => {
    // Its ECCM no longer meets an Angel suite, as plain Angel ECCM does.
    const covered = (order: 'eccm' | 'ecm-eccm') => {
      const battle = catalogBattle(FOX, 6, FOX);
      give(battle, 'attacker', order);
      battle.nextWeaponPhase();
      expect(stateOf(battle).units.attacker.ecmMode).toBe(order);
      return missileShotContext(stateOf(battle), 'attacker', 'target', 8, 6)
        .targetEcmProtected;
    };
    expect(covered('eccm')).toBe(false);
    expect(covered('ecm-eccm')).toBe(true);

    // Nor does its ECM break a Streak lock.
    const battle = catalogBattle(STREAKS, 6, FOX);
    dual(battle, 'target');
    expect(salvo(battle, /streak-srm-6/)).toBe(12);
  });
});

describe('ECCM over an enemy ECM carrier', () => {
  /** The carrier stands beside the target; (1,-1) is 6 from it, 7 from the
   * target, and (2,-1) is 7 from it. */
  const narcedSalvo = (eccm: boolean, to: IHexCoordinate): number => {
    const battle = catalogBattle(RAVEN, 8, ATLAS, [], { foe: RAVEN });
    if (eccm) give(battle, 'attacker', 'eccm');
    runTo(battle, to);
    activate(battle, 'attacker');
    battle.fire(weapons(battle, /narc/), [6, 6, 4, 3]);
    battle.nextWeaponPhase();
    activate(battle, 'attacker');
    return damageOf(
      battle.fire(weapons(battle, /srm-6/), [6, 6, 4, 3, 4, 3, 4, 3]).events,
    );
  };

  it('silences its field over units the ECCM does not reach', () => {
    expect(narcedSalvo(false, { q: 1, r: -1 })).toBe(8);
    expect(narcedSalvo(true, { q: 1, r: -1 })).toBe(10);
    expect(narcedSalvo(true, { q: 2, r: -1 })).toBe(8);
  });

  const emitting = (battle: ICatalogBattle) =>
    electronicWarfareFromUnits(stateOf(battle).units).ecmSuites.map(
      ({ entityId, mode }) => `${entityId.split(':')[0]} ${mode}`,
    );

  it('uses up a standard ECCM on one carrier, and not an Angel ECCM', () => {
    for (const [source, left] of [
      [RAVEN, ['target ecm']],
      [FOX, ['attacker eccm']],
    ] as const) {
      const battle = catalogBattle(source, 4, RAVEN, [], { foe: RAVEN });
      give(battle, 'attacker', 'eccm');
      battle.nextWeaponPhase();
      // MegaMek takes the later unit first among equal fields.
      expect(emitting(battle)).toEqual(left);
    }
  });

  it('leaves an Angel field to a standard ECCM', () => {
    const battle = catalogBattle(RAVEN, 4, FOX);
    give(battle, 'attacker', 'eccm');
    battle.nextWeaponPhase();
    expect(emitting(battle)).toEqual(['attacker eccm', 'target ecm']);
  });
});

describe('a Streak launcher under Angel ECM', () => {
  it('rolls on the cluster table', () => {
    expect(salvo(catalogBattle(STREAKS, 6, FOX), /streak-srm-6/)).toBe(8);
    expect(salvo(catalogBattle(STREAKS, 6, RAVEN), /streak-srm-6/)).toBe(12);
  });

  it('does so for a third unit’s suite over the target', () => {
    const beside = (foe: string) =>
      catalogBattle(STREAKS, 8, ATLAS, [], { foe });
    expect(salvo(beside(FOX), /streak-srm-6/)).toBe(8);
    expect(salvo(beside(RAVEN), /streak-srm-6/)).toBe(12);
  });

  it('counts a field that covers only the line between the two', () => {
    // A field of radius 1 beside the middle of a line 8 hexes long.
    const field: IElectronicWarfareState = {
      ecmSuites: [
        {
          type: 'angel',
          mode: 'ecm',
          operational: true,
          entityId: 'angel',
          teamId: 'opponent',
          position: { q: 1, r: 0 },
          range: 1,
        },
      ],
      activeProbes: [],
    };
    const under = (from: number, to: number) =>
      isLineUnderAngelECM({ q: 0, r: from }, 'player', { q: 0, r: to }, field);
    expect(under(4, -4)).toBe(true);
    expect(under(4, 2)).toBe(false);
  });

  it('spends no ammunition on a miss, as ever', () => {
    const battle = catalogBattle(STREAKS, 6, FOX);
    const { events } = battle.fire(
      [weapons(battle, /streak-srm-6/)[0]],
      [1, 2],
    );
    expect(events.map((e) => e.type)).not.toContain(GameEventType.AmmoConsumed);
  });

  it('rolls on the cluster table past an anti-missile system', () => {
    // 7 less 4 on the cluster table: 2 missiles.
    expect(salvo(catalogBattle(STREAKS, 6, AMS_ANGEL), /streak-srm-6/)).toBe(4);
  });

  it('takes the improved ATM with it', () => {
    expect(salvo(catalogBattle(IATM, 6, FOX), /iatm-3/)).toBe(4);
    expect(salvo(catalogBattle(IATM, 6, ATLAS), /iatm-3/)).toBe(6);
  });

  it('rolls on the cluster table in the simulator too', () => {
    const simulated = (targetFile: string): number => {
      const { session, attacker } = catalogBattle(STREAKS, 6, targetFile);
      const live = session.getSession();
      const events: IGameEvent[] = [];
      const launcher = attacker.weapons.find((w) =>
        w.id.includes('streak-srm-6'),
      )!;
      const shooter = new BotPlayer(new SeededRandom(1));
      shooter.playAttackPhase = () => ({
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: 'attacker',
          targetId: 'target',
          weapons: [launcher.id],
        },
      });
      const dice = [6, 6, 3, 4];
      runWeaponAttackForUnit({
        unitId: 'attacker',
        events,
        gameId: live.id,
        grid: createRecoveredGridFromSession(live),
        currentState: live.currentState,
        botPlayer: shooter,
        allAIUnits: [
          toAIUnitState(live.currentState.units.attacker, attacker.weapons, 4),
        ],
        d6Roller: () => dice.shift() ?? 3,
        weaponsByUnit: new Map([['attacker', attacker.weapons]]),
        getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
      });
      return damageOf(events);
    };
    expect(simulated(FOX)).toBe(8);
    expect(simulated(RAVEN)).toBe(12);
  });
});
