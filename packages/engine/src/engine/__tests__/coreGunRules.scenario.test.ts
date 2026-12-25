/**
 * The Core house rules about guns, in a player's battle and in the simulator:
 * clearing a jam leaves the attacks (CoreRulesWeapons.getRACUnjamRestriction),
 * the first critical on an autocannon only damages it (setACHit), flamers heat
 * and damage at once (flamerHeatAndDamage), and an anti-missile system fires
 * twice a turn (CoreRulesEquipment.getAMSMultiShot), MegaMek 48fcb2f64.
 */
import type {
  CombatLocation,
  IAMSInterceptionPayload,
  IAttackResolvedPayload,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IUnitGameState,
} from '@/types/gameplay';

import { shouldClearRotaryJams } from '@/simulation/ai/AIUnitOrders';
import {
  buildScenario,
  createAmmoBin,
  createAMS,
  createLRM10,
  runPhaseWithResult,
  ScriptedAttackAI,
  ScriptedMultiWeaponAttackAI,
  SequenceRandom,
  weaponLookup,
} from '@/simulation/runner/__tests__/weaponAttackEvents.test-helpers';
import {
  toAIWeapon,
  type ICatalogWeaponStats,
} from '@/simulation/runner/UnitHydration';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import {
  CORE_ANTI_MISSILE,
  CORE_AUTOCANNON_HITS,
  CORE_FLAMERS,
  CORE_JAM_CLEARING,
} from '@/utils/gameplay/coreRules';
import { withBattleCoreUnitRules } from '@/utils/gameplay/coreUnitRules';
import { appendPhysicalCriticalChecks } from '@/utils/gameplay/gameSessionPhysicalCriticals';
import { deriveState } from '@/utils/gameplay/gameState';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';
import { weaponFireModes } from '@/utils/gameplay/weaponAttackBuilder';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const MEKS = 'battlemechs';
const ATLAS = `${MEKS}/2-star-league/standard/Atlas AS7-D`;
/** Two medium lasers beside its Rotary AC/5. */
const CENTURION = `${MEKS}/4-clan-invasion/advanced/Centurion CN9-D5`;
const FIRESTARTER = `${MEKS}/2-star-league/standard/Firestarter FS9-H`;
const HELLION = `${MEKS}/5-civil-war/advanced/Hellion F`;
const CATAPULT = `${MEKS}/1-age-of-war/standard/Catapult CPLT-C1`;
const EXTERMINATOR = `${MEKS}/2-star-league/standard/Exterminator EXT-4C`;
/** Two AC/20 in the turret. */
const TANK = 'vehicles/Demolisher Heavy Tank (Mk. I)';
/** An AC/20 is the only gun in its nose. */
const FIGHTER = 'aerospace/Transit TR-11';

/** The HVAC is the lesser of two guns in its turret, the first in its nose. */
const HV_TANK = "vehicles/Manticore Heavy Tank 'The Ballista'";
const HV_FIGHTER = 'aerospace/Lightning LTN-G16-P (Branson)';
/** A Hyper-Velocity AC/10 in each arm. */
const MAULER = "battlemechs/5-civil-war/standard/Mauler MAL-4X 'Todesbote'";

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType): T[] =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);
const criticals = (events: readonly IGameEvent[]) =>
  payloads<ICriticalHitResolvedPayload>(
    events,
    GameEventType.CriticalHitResolved,
  );
const shots = (events: readonly IGameEvent[]) =>
  payloads<IAttackResolvedPayload>(events, GameEventType.AttackResolved);

const unitOf = ({ session }: ICatalogBattle, id: 'attacker' | 'target') =>
  session.getSession().currentState.units[id];
/** The state the log gives back is the state of the battle. */
function expectReplays({ session }: ICatalogBattle, id = 'target') {
  const { id: gameId, events, currentState } = session.getSession();
  expect(deriveState(gameId, events).units[id].componentDamage).toEqual(
    currentState.units[id].componentDamage,
  );
}

describe('an autocannon critical', () => {
  const works = (battle: ICatalogBattle, id: string) =>
    getLiveWeaponLegality({ id }, unitOf(battle, 'target'), {
      roster: battle.target.weapons,
    }).legal;

  it.each([
    // Attack 12, turret through the armor on 12, critical 5 + 5, highest gun.
    ['tank', TANK, /medium laser/i, [6, 6, 6, 6, 5, 3, 5, 3, 6, 3]],
    // Attack 12, nose through the armor on 12, critical 12, first gun.
    ['fighter', FIGHTER, /medium laser/i, [6, 6, 6, 3, 6, 3, 6, 3, 6, 3, 1, 3]],
  ])('on a %s takes two hits under the rule', (_, file, gun, dice) => {
    const hitTwice = (rules: readonly string[]) => {
      const battle = catalogBattle(ATLAS, 1, file, rules);
      const laser = battle.attacker.weapons.find(({ name }) => gun.test(name))!;
      const hits = [1, 2].map(() => {
        const [hit] = criticals(battle.fire([laser.id], dice).events);
        const working = works(battle, hit.weaponId!);
        battle.nextWeaponPhase();
        return { hit, working };
      });
      expectReplays(battle);
      return hits;
    };
    const [first, second] = hitTwice([CORE_AUTOCANNON_HITS]);
    expect(first).toMatchObject({
      hit: { effect: 'weapon_damaged', destroyed: false },
      working: true,
    });
    expect(second.hit.weaponId).toBe(first.hit.weaponId);
    expect(second).toMatchObject({
      hit: { effect: 'weapon_destroyed', destroyed: true },
      working: false,
    });
    const without = catalogBattle(ATLAS, 1, file);
    const laser = without.attacker.weapons.find(({ name }) => gun.test(name))!;
    const [lost] = criticals(without.fire([laser.id], dice).events);
    expect(lost).toMatchObject({ effect: 'weapon_destroyed', destroyed: true });
    expect(works(without, lost.weaponId!)).toBe(false);
  });

  it.each([
    [[], [true]],
    [[CORE_AUTOCANNON_HITS], [false, true]],
  ])("on a 'Mech, with the rules %j", (rules, destroyed) => {
    const { session, target } = catalogBattle(ATLAS, 3, ATLAS, rules);
    let log = session.getSession();
    const lost: boolean[] = [];
    for (const _ of destroyed) {
      const before = log.events.length;
      log = appendPhysicalCriticalChecks(log, {
        unitId: target.id,
        sourceUnitId: target.id,
        locations: ['right_torso'],
        hits: 1,
        // Critical 4 + 4, then a slot of the AC/20.
        d6Roller: (() => {
          const dice = [4, 4, 1, 1];
          return () => dice.shift() ?? 1;
        })(),
        phase: GamePhase.WeaponAttack,
      });
      const [hit] = criticals(log.events.slice(before));
      expect(hit.componentName).toMatch(/AC\/20|Autocannon\/20/);
      lost.push(hit.destroyed);
    }
    expect(lost).toEqual(destroyed);
  });

  // MegaMek asks for the blast before it clears the hit on a tank or aircraft
  // (TWGameManager.java:22634, :21788), and on a 'Mech from the state before
  // the hit (:20889, :20951).
  it.each([
    ['tank', HV_TANK, 5, [6, 6, 6, 6, 5, 3, 5, 3, 1, 3]],
    // The 10 take 1 of its structure (TWGameManager.java:24575).
    ['fighter', HV_FIGHTER, 1, [6, 6, 6, 3, 6, 3, 6, 3, 6, 3, 1, 3]],
  ])('on a %s that explodes does so and holds', (_, file, blast, dice) => {
    const battle = catalogBattle(ATLAS, 1, file, [CORE_AUTOCANNON_HITS]);
    const laser = battle.attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    )!;
    const [hit] = criticals(battle.fire([laser.id], dice).events);
    expect(hit).toMatchObject({
      effect: 'weapon_damaged',
      destroyed: false,
      explosionDamage: blast,
    });
    expect(
      unitOf(battle, 'target').componentDamage?.weaponsDestroyed,
    ).not.toContain(hit.weaponId);
    expectReplays(battle);
  });

  // Playtest 3 holds without a blast.
  it.each([
    [CORE_AUTOCANNON_HITS, [10, 10]],
    ['PLAYTEST_3', [undefined, 10]],
  ])("on a 'Mech that explodes, with the rule %s", (rule, blasts) => {
    const battle = catalogBattle(MAULER, 9, ATLAS, [rule]);
    let log = battle.session.getSession();
    const gun = battle.attacker.weapons.find(({ name }) => /hvac/i.test(name))!;
    const [location, { slotIndex }] = Object.entries(
      unitOf(battle, 'attacker').criticalSlotManifest!,
    )
      .flatMap(([place, slots]) => slots.map((slot) => [place, slot] as const))
      .find(([, slot]) => slot.weaponId === gun.id)!;
    const strike = () => {
      const before = log.events.length;
      const dice = [4, 4, slotIndex < 6 ? 1 : 4, (slotIndex % 6) + 1];
      log = appendPhysicalCriticalChecks(log, {
        unitId: 'attacker',
        sourceUnitId: 'attacker',
        locations: [location as CombatLocation],
        d6Roller: () => dice.shift() ?? 1,
        phase: GamePhase.WeaponAttack,
      });
      const events = log.events.slice(before);
      return {
        hit: criticals(events)[0],
        inside: payloads<IDamageAppliedPayload>(
          events,
          GameEventType.DamageApplied,
        )[0]?.damage,
      };
    };
    // CASE II sends 9 of the 10 out through the armor.
    const [first, second] = [strike(), strike()];
    expect(first.hit).toMatchObject({ weaponId: gun.id, destroyed: false });
    expect(second.hit).toMatchObject({ weaponId: gun.id, destroyed: true });
    expect([first, second].map(({ hit }) => hit.explosionDamage)).toEqual(
      blasts,
    );
    expect([first, second].map(({ inside }) => inside)).toEqual(
      blasts.map((blast) => blast && 9),
    );
  });
});

describe('a flamer', () => {
  const HIT = [6, 6, 3, 4];

  it.each([
    ['a flamer', FIRESTARTER, 2],
    ['an ER flamer', HELLION, 1],
  ])('%s damages and heats at once', (_, file, targetHeat) => {
    const battle = catalogBattle(file, 1, ATLAS, [CORE_FLAMERS]);
    const flamer = battle.attacker.weapons.find(({ name }) =>
      /flamer/i.test(name),
    )!;
    expect(
      weaponFireModes(flamer.id, flamer.name, unitOf(battle, 'attacker')),
    ).toEqual([]);
    const { events } = battle.fire([flamer.id], HIT, { [flamer.id]: 'Heat' });
    expect(shots(events)).toEqual([
      expect.objectContaining({ damage: 2, targetHeat }),
    ]);
    expect(unitOf(battle, 'target').pendingExternalHeat).toBe(targetHeat);
  });

  it('only damages a tank', () => {
    const battle = catalogBattle(FIRESTARTER, 1, TANK, [CORE_FLAMERS]);
    const flamer = battle.attacker.weapons.find(({ name }) =>
      /flamer/i.test(name),
    )!;
    const [shot] = shots(battle.fire([flamer.id], HIT).events);
    expect(shot.damage).toBe(2);
    expect(shot).not.toHaveProperty('targetHeat');
  });

  it('of a squad does both, of a platoon one or the other', () => {
    const modes = (file: string) => {
      const battle = catalogBattle(file, 1, ATLAS, [CORE_FLAMERS]);
      const flamer = battle.attacker.weapons.find(({ name }) =>
        /flamer/i.test(name),
      )!;
      const { events } = battle.fire([flamer.id], [6, 6, 6, 6]);
      return {
        modes: weaponFireModes(
          flamer.id,
          flamer.name,
          unitOf(battle, 'attacker'),
        ),
        heats: shots(events).some(({ targetHeat }) => targetHeat),
      };
    };
    expect(
      modes('battlearmor/Achileus Light Battle Armor [Flamer](Sqd4)'),
    ).toEqual({ modes: [], heats: true });
    expect(modes('infantry/clan-foot-point-flamer-advanced')).toEqual({
      modes: ['Direct', 'Heat'],
      heats: false,
    });
  });

  it('damages and heats in the simulator too', () => {
    const { attacker, session } = catalogBattle(FIRESTARTER, 1);
    const mount = attacker.weapons.find(({ name }) => /flamer/i.test(name))!;
    const { ammoState } = session.getSession().currentState.units.attacker;
    const scenario = buildScenario({
      attackerWeapons: [mount],
      attackerStateOverride: { gunnery: 0, ammoState: { ...ammoState } },
    });
    const { events, state } = runPhaseWithResult({
      ...scenario,
      state: {
        ...scenario.state,
        units: withBattleCoreUnitRules(scenario.state.units, [CORE_FLAMERS]),
      },
      botPlayer: new ScriptedAttackAI(mount.id),
      random: new SequenceRandom(HIT),
    });
    expect(shots(events)[0]).toMatchObject({ damage: 2, targetHeat: 2 });
    expect(state.units['opponent-1'].pendingExternalHeat).toBe(2);
  });
});

describe('an anti-missile system', () => {
  it.each([
    [[], 1],
    [[CORE_ANTI_MISSILE], 2],
  ])('with the rules %j stops %i of two volleys', (rules, stopped) => {
    const battle = catalogBattle(CATAPULT, 7, EXTERMINATOR, rules);
    const lrms = battle.attacker.weapons
      .filter(({ name }) => /LRM 15/.test(name))
      .map(({ id }) => id);
    const { events } = battle.fire(lrms, [6, 6, 6, 6]);
    const stops = payloads<IAMSInterceptionPayload>(
      events,
      GameEventType.AMSInterception,
    );
    expect(stops.map(({ incomingWeaponId }) => incomingWeaponId)).toEqual(
      lrms.slice(0, stopped),
    );
    expect(stops.at(-1)?.ammoRemaining).toBe(12 - stopped);
  });

  it.each([
    [[], 1],
    [[CORE_ANTI_MISSILE], 2],
  ])('does so in the simulator: %j, %i', (optionalRules, stopped) => {
    const launchers = [createLRM10('lrm-1'), createLRM10('lrm-2')];
    const bin = createAmmoBin({
      binId: 'ams-bin',
      weaponType: 'ams',
      remainingRounds: 12,
    });
    const { events } = runPhaseWithResult({
      ...buildScenario({
        attackerWeapons: launchers,
        targetWeapons: [createAMS('ams-1')],
        attackerStateOverride: { gunnery: 0 },
        targetStateOverride: { ammoState: { [bin.binId]: bin } },
      }),
      optionalRules,
      botPlayer: new ScriptedMultiWeaponAttackAI(launchers.map(({ id }) => id)),
      random: new SequenceRandom([6, 6, 6, 6, 6, 6, 6, 6]),
    });
    expect(
      events.filter(({ type }) => type === GameEventType.AMSInterception),
    ).toHaveLength(stopped);
  });
});

describe('a crew that clears a jam', () => {
  function jammed(rules: readonly string[]) {
    const battle = catalogBattle(CENTURION, 4, ATLAS, rules);
    const rotary = battle.attacker.weapons.find(({ name }) =>
      /rotary/i.test(name),
    )!;
    const laser = battle.attacker.weapons.find(({ name }) =>
      /laser/i.test(name),
    )!;
    battle.fire([rotary.id], [1, 1], { [rotary.id]: 'Burst6' });
    while (unitPhase(battle) !== GamePhase.Movement)
      battle.session.advancePhase();
    return { battle, rotary, laser };
  }
  const unitPhase = ({ session }: ICatalogBattle) =>
    session.getSession().currentState.phase;

  it.each([
    [[], 0],
    [[CORE_JAM_CLEARING], 1],
  ])('with the rules %j fires %i of its other guns', (rules, fired) => {
    const { battle, rotary, laser } = jammed(rules);
    battle.session.giveUnitOrder('attacker', 'clear-jam');
    battle.nextWeaponPhase();
    const unit = unitOf(battle, 'attacker');
    expect(unit.clearingJams).toBe(true);
    for (const phase of [GamePhase.WeaponAttack, GamePhase.PhysicalAttack])
      expect(isPhaseActivationEligible(unit, phase)).toBe(fired === 1);
    const { events } = battle.fire([laser.id, rotary.id], [6, 6, 6, 6, 6, 6]);
    // The jammed gun itself does not fire; 6 + 6 clears it.
    expect(shots(events).map(({ weaponId }) => weaponId)).toEqual(
      [laser.id].slice(0, fired),
    );
    expect(unitOf(battle, 'attacker').jammedWeapons ?? []).toEqual([]);
  });

  it('is told to by the computer even when its other guns do more', () => {
    const chosen = (rules: readonly string[]) => {
      const { battle, rotary, laser } = jammed(rules);
      return shouldClearRotaryJams(unitOf(battle, 'attacker'), [
        rotary,
        { ...laser, damage: 100 },
      ]);
    };
    expect(chosen([])).toBe(false);
    expect(chosen([CORE_JAM_CLEARING])).toBe(true);
  });

  it('fires its other guns in the simulator', () => {
    const rotary = toAIWeapon(weaponLookup('rac-5') as ICatalogWeaponStats, 0);
    const laser = toAIWeapon(
      weaponLookup('medium-laser') as ICatalogWeaponStats,
      1,
    );
    const jam = { weaponId: rotary.id, weaponName: rotary.name };
    const declared = (rules: readonly string[]) => {
      const scenario = buildScenario({
        attackerWeapons: [rotary, laser],
        attackerStateOverride: {
          gunnery: 4,
          clearingJams: true,
          jammedWeapons: [rotary.id],
          rotaryJams: [jam],
        } as Partial<IUnitGameState>,
      });
      const { events, state } = runPhaseWithResult({
        ...scenario,
        state: {
          ...scenario.state,
          units: withBattleCoreUnitRules(scenario.state.units, rules),
        },
        botPlayer: new ScriptedAttackAI(laser.id),
        random: new SequenceRandom([6, 6, 6, 6, 3, 4]),
      });
      return {
        shots: shots(events).length,
        jammed: state.units['player-1'].jammedWeapons,
      };
    };
    expect(declared([])).toEqual({ shots: 0, jammed: [] });
    expect(declared([CORE_JAM_CLEARING])).toEqual({ shots: 1, jammed: [] });
  });
});
