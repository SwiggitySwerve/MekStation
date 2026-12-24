/**
 * Enemy ECM between two units, MegaMek 48fcb2f64a1b: every hex on the line
 * counts (ComputeECM.java:544-575, TWRulesEquipment.java:158-160). The house
 * rule `ecm_line_ends_only` keeps the Core two ends
 * (CoreRulesEquipment.java:125-131). Narc asks about the target's hex alone
 * (MissileWeaponHandler.java:224-226).
 */
import type {
  IAttackResolvedPayload,
  IGameEvent,
  IGameState,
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
import { hydrateC3NetworkStateFromGameState } from '@/utils/gameplay/c3Network/stateHydration';
import {
  createEWState,
  type IECMSuite,
  isLineUnderAngelECM,
  isLineUnderECM,
} from '@/utils/gameplay/electronicWarfare';
import {
  missileHitModifier,
  missileShotContext,
} from '@/utils/gameplay/missileGuidance';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

/** An LRM 20 with Artemis IV. */
const ARTEMIS = 'battlemechs/3-succession-wars/advanced/Charger CGR-3K';
const ATM = 'battlemechs/4-clan-invasion/advanced/Battle Cobra C';
/** Guardian ECM and an SRM 6. */
const RAVEN = 'battlemechs/3-succession-wars/advanced/Raven RVN-3L';
const FOX = 'battlemechs/4-clan-invasion/standard/Silver Fox SVR-5X';
const STREAKS = 'battlemechs/4-clan-invasion/standard/Black Hawk-KU BHKU-OR';
const C3_SLAVE = 'battlemechs/4-clan-invasion/advanced/Hermes HER-4K';
const C3_MASTER = 'battlemechs/4-clan-invasion/advanced/BattleMaster BLR-CM';

const RULE_ON = ['ecm_line_ends_only'];

/** Both ends of a line 8 hexes long, and a hex 6 from its middle only. */
const NEAR = { q: 0, r: 4 };
const FAR = { q: 0, r: -4 };
const BESIDE_THE_MIDDLE = { q: 6, r: -3 };

const stateOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

/** The battle's state with units stood elsewhere. */
function standing(
  state: IGameState,
  at: Readonly<Record<string, IHexCoordinate>>,
): IGameState {
  const units = { ...state.units };
  for (const [id, position] of Object.entries(at)) {
    units[id] = { ...units[id], position };
  }
  return { ...state, units };
}

/** What guidance adds to the cluster roll of the shooter's missiles. */
function guidance(
  battle: ICatalogBattle,
  state: IGameState,
  name: RegExp,
): number {
  const weapon = battle.attacker.weapons.find((w) => name.test(w.id))!;
  return missileHitModifier(
    `${weapon.id} ${weapon.name}`,
    weapon,
    missileShotContext(state, 'attacker', 'target', 8, 6),
  );
}

/** The guidance of one launcher with the enemy suite at `ecm`. */
function guided(
  shooter: string,
  name: RegExp,
  ecm: IHexCoordinate,
  rules: readonly string[],
): number {
  const battle = catalogBattle(shooter, 8, undefined, rules, { foe: RAVEN });
  const state = standing(stateOf(battle), {
    attacker: NEAR,
    target: FAR,
    foe: ecm,
  });
  return guidance(battle, state, name);
}

const clear = { q: 12, r: -6 };

describe.each([
  ['Artemis IV', ARTEMIS, /lrm-20/],
  ['an ATM', ATM, /atm-9/],
])('%s under enemy ECM', (_, shooter, name) => {
  it('loses its guidance to ECM in the middle of the line', () => {
    expect(guided(shooter, name, clear, [])).toBe(2);
    expect(guided(shooter, name, BESIDE_THE_MIDDLE, [])).toBe(0);
  });

  it('keeps it with the house rule on', () => {
    expect(guided(shooter, name, BESIDE_THE_MIDDLE, RULE_ON)).toBe(2);
  });

  it('loses it to ECM at either end under both rules', () => {
    for (const rules of [[], RULE_ON]) {
      expect(guided(shooter, name, { q: 6, r: -2 }, rules)).toBe(0);
      expect(guided(shooter, name, { q: 6, r: -8 }, rules)).toBe(0);
    }
  });
});

describe('Narc under enemy ECM', () => {
  const homing = (ecm: IHexCoordinate) => {
    const battle = catalogBattle(RAVEN, 8, undefined, [], { foe: RAVEN });
    const state = standing(stateOf(battle), {
      attacker: NEAR,
      target: FAR,
      foe: ecm,
    });
    const marked = { ...state.units.target, narcedBy: ['player'] };
    return guidance(
      battle,
      { ...state, units: { ...state.units, target: marked } },
      /srm-6/,
    );
  };

  it('asks about the target’s hex alone', () => {
    expect(homing(BESIDE_THE_MIDDLE)).toBe(2);
    expect(homing({ q: 6, r: -8 })).toBe(0);
  });
});

describe('C3 under enemy ECM', () => {
  const cut = (rules: readonly string[], ecm: IHexCoordinate) => {
    const battle = catalogBattle(C3_SLAVE, 5, RAVEN, rules, {
      friend: C3_MASTER,
      foe: RAVEN,
    });
    const state = standing(stateOf(battle), {
      attacker: NEAR,
      friend: FAR,
      target: clear,
      foe: ecm,
    });
    return hydrateC3NetworkStateFromGameState(state)!
      .networks.flatMap((network) => network.members)
      .find((member) => member.entityId === 'attacker')!.cutFrom;
  };

  it('is cut by ECM in the middle of the line, unless the rule is on', () => {
    expect(cut([], BESIDE_THE_MIDDLE)).toEqual(['friend']);
    expect(cut(RULE_ON, BESIDE_THE_MIDDLE)).toBeUndefined();
    expect(cut(RULE_ON, { q: 6, r: -8 })).toEqual(['friend']);
  });
});

describe('a line and ECCM', () => {
  const suite = (
    entityId: string,
    teamId: string,
    mode: IECMSuite['mode'],
    type: IECMSuite['type'],
  ): IECMSuite => ({
    type,
    mode,
    operational: true,
    entityId,
    teamId,
    position: { q: 0, r: 0 },
    range: 0,
  });
  const under = (
    line: typeof isLineUnderECM,
    ...suites: readonly IECMSuite[]
  ) => line(NEAR, 'player', FAR, createEWState([...suites], []), false);

  it('is cleared by friendly ECCM on the jammed hex', () => {
    const enemy = suite('ecm', 'opponent', 'ecm', 'guardian');
    expect(under(isLineUnderECM, enemy)).toBe(true);
    const friend = suite('eccm', 'player', 'eccm', 'guardian');
    expect(under(isLineUnderECM, enemy, friend)).toBe(false);
  });

  it('keeps an Angel field over a weaker ECCM', () => {
    const angel = suite('ecm', 'opponent', 'ecm', 'angel');
    const friend = suite('eccm', 'player', 'eccm', 'guardian');
    expect(under(isLineUnderECM, angel, friend)).toBe(true);
    expect(under(isLineUnderAngelECM, angel, friend)).toBe(true);
    const match = suite('eccm', 'player', 'eccm', 'angel');
    expect(under(isLineUnderECM, angel, match)).toBe(false);
  });
});

/** Run the foe's suite to beside the middle of the line of fire. */
function jamTheMiddle(battle: ICatalogBattle): void {
  const { attacker, target } = stateOf(battle).units;
  const to = {
    q: (attacker.position.q + target.position.q) / 2 + BESIDE_THE_MIDDLE.q,
    r: (attacker.position.r + target.position.r) / 2 + BESIDE_THE_MIDDLE.r,
  };
  for (let steps = 0; steps < 10; steps++) {
    battle.session.advancePhase();
    if (stateOf(battle).phase === GamePhase.Movement) break;
  }
  battle.session.applyMovement('foe', to, Facing.South, MovementType.Run);
  expect(stateOf(battle).units.foe.position).toEqual(to);
  battle.nextWeaponPhase();
}

const damageOf = (events: readonly IGameEvent[]) =>
  events
    .filter((e) => e.type === GameEventType.AttackResolved)
    .reduce(
      (sum, e) => sum + ((e.payload as IAttackResolvedPayload).damage ?? 0),
      0,
    );

/** A hit whose cluster dice come to 7. */
const HIT = [6, 6, 3, 4];

describe('the resolved shot', () => {
  const damage = (shooter: string, name: RegExp, rules: string[]) => {
    const battle = catalogBattle(shooter, 8, undefined, rules, { foe: FOX });
    jamTheMiddle(battle);
    const launcher = battle.attacker.weapons.find((w) => name.test(w.id))!;
    return damageOf(battle.fire([launcher.id], HIT).events);
  };

  it('of an Artemis LRM loses the bonus in a player’s battle', () => {
    expect(damage(ARTEMIS, /lrm-20/, [])).toBe(12);
    expect(damage(ARTEMIS, /lrm-20/, RULE_ON)).toBe(16);
  });

  it('of a Streak loses its lock to Angel ECM in the middle', () => {
    expect(damage(STREAKS, /streak-srm-6/, [])).toBe(8);
    expect(damage(STREAKS, /streak-srm-6/, RULE_ON)).toBe(12);
  });

  it('does the same in the simulator', () => {
    const simulated = (rules: string[]): number => {
      const battle = catalogBattle(STREAKS, 8, undefined, rules, { foe: FOX });
      jamTheMiddle(battle);
      const { session, attacker } = battle;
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
      const dice = [...HIT];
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
    expect(simulated([])).toBe(8);
    expect(simulated(RULE_ON)).toBe(12);
  });
});
