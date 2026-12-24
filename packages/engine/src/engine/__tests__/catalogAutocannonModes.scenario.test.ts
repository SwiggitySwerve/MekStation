/**
 * Ultra, Rotary and LB-X autocannons in a player's battle (MegaMek
 * 48fcb2f64a1b): the shots or round chosen, a round for each shot, heat for
 * each shot of the mode, the cluster table, jams, and clearing a Rotary
 * (UltraWeaponHandler.java:60-170, RACHandler.java:66-190, LBXHandler.java:
 * 75-140, TWGameManager.java:11742-11780).
 */
import type {
  IAmmoConsumedPayload,
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
  IGameEvent,
  IWeaponJamChangedPayload,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { mayGiveUnitOrder } from '@/utils/gameplay/unitOrders';
import {
  fireModeLabel,
  weaponFireModes,
} from '@/utils/gameplay/weaponAttackBuilder';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const MEKS = 'battlemechs';
const SENTINEL = `${MEKS}/2-star-league/advanced/Sentinel STN-3L`;
const ARGUS = `${MEKS}/4-clan-invasion/advanced/Argus AGS-4D`;
const CATAPHRACT = `${MEKS}/4-clan-invasion/advanced/Cataphract CTF-3D`;
const SLUGS_ONLY = `${MEKS}/5-civil-war/advanced/Cataphract CTF-3LL`;

const stateOf = (battle: ICatalogBattle) =>
  battle.session.getSession().currentState.units[battle.attacker.id];

function gunOf(battle: ICatalogBattle, name: RegExp) {
  const gun = battle.attacker.weapons.find((weapon) => name.test(weapon.name));
  if (!gun) throw new Error(`No ${String(name)}`);
  return gun;
}

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).map((e) => e.payload as T);

/** In a movement phase with the attacker to act, passing the others. */
function activeIs({ session }: ICatalogBattle): boolean {
  if (session.getSession().currentState.phase !== GamePhase.Movement)
    return false;
  if (session.getActiveUnitId() === 'target') session.passActivation('target');
  return session.getActiveUnitId() === 'attacker';
}

const jams = (events: readonly IGameEvent[]) =>
  payloads<IWeaponJamChangedPayload>(events, GameEventType.WeaponJamChanged);

/** Rounds drawn, in the order they were. */
const drawn = (battle: ICatalogBattle, events: readonly IGameEvent[]) =>
  payloads<IAmmoConsumedPayload>(events, GameEventType.AmmoConsumed).map(
    ({ binId, roundsConsumed }) => [
      stateOf(battle).ammoState![binId].weaponType,
      roundsConsumed,
    ],
  );

function shoot(
  file: string,
  name: RegExp,
  mode: WeaponFireMode | undefined,
  dice: readonly number[],
  distance = 4,
) {
  const battle = catalogBattle(file, distance);
  const gun = gunOf(battle, name);
  const { events } = battle.fire([gun.id], dice, mode && { [gun.id]: mode });
  const [declared] = payloads<IAttackDeclaredPayload>(
    events,
    GameEventType.AttackDeclared,
  );
  const [resolved] = payloads<IAttackResolvedPayload>(
    events,
    GameEventType.AttackResolved,
  );
  return { battle, declared, events, gun, resolved };
}

const modes = (battle: ICatalogBattle, name: RegExp) => {
  const gun = gunOf(battle, name);
  return weaponFireModes(gun.id, gun.name, stateOf(battle)).map((mode) =>
    fireModeLabel(mode, gun.id, gun.name),
  );
};

describe('what a player may pick', () => {
  it('offers the shots of an Ultra and a Rotary and the rounds of an LB-X', () => {
    expect(modes(catalogBattle(SENTINEL, 4), /ultra/i)).toEqual([
      '1 Shot',
      '2 Shots',
    ]);
    expect(modes(catalogBattle(ARGUS, 4), /rotary/i)).toEqual([
      '1 Shot',
      '2 Shots',
      '3 Shots',
      '4 Shots',
      '5 Shots',
      '6 Shots',
    ]);
    expect(modes(catalogBattle(CATAPHRACT, 4), /lb/i)).toEqual([
      'Slug',
      'Cluster',
    ]);
    expect(modes(catalogBattle(SLUGS_ONLY, 4), /lb/i)).toEqual(['Slug']);
  });
});

describe('a burst', () => {
  it('fires one shot unless more are chosen', () => {
    const { battle, declared, events, gun, resolved } = shoot(
      SENTINEL,
      /ultra/i,
      undefined,
      [6, 5, 3, 4],
    );
    expect(declared.weaponAttacks![0].heat).toBe(gun.heat);
    expect(drawn(battle, events)).toEqual([[expect.any(String), 1]]);
    expect(resolved.damage).toBe(gun.damage);
    expect(resolved.hitGroups).toBeUndefined();
  });

  it('puts each shot that hits on its own location, for its own heat and round', () => {
    // 11 hits; 8 on the two-shot column is two hits; then 7 and 3.
    const { battle, declared, events, gun, resolved } = shoot(
      SENTINEL,
      /ultra/i,
      'Burst2',
      [6, 5, 4, 4, 3, 4, 1, 2],
    );
    expect(declared.weaponAttacks![0]).toMatchObject({
      mode: 'Burst2',
      heat: gun.heat * 2,
    });
    expect(drawn(battle, events)).toEqual([[expect.any(String), 2]]);
    expect(resolved.damage).toBe(gun.damage * 2);
    expect(resolved.hitGroups).toEqual([
      expect.objectContaining({ location: 'center_torso', damage: gun.damage }),
      expect.objectContaining({ location: 'right_arm', damage: gun.damage }),
    ]);
  });

  it('spends every round and all of its heat on a miss', () => {
    const { battle, events, gun, resolved } = shoot(
      ARGUS,
      /rotary/i,
      'Burst5',
      [1, 2],
    );
    expect(resolved.hit).toBe(false);
    expect(
      drawn(battle, events).reduce(
        (sum, [, rounds]) => sum + Number(rounds),
        0,
      ),
    ).toBe(5);
    battle.nextWeaponPhase();
    expect(
      payloads<{ unitId: string; amount: number; source: string }>(
        battle.session.getSession().events,
        GameEventType.HeatGenerated,
      ).filter(
        ({ unitId, source }) => unitId === 'attacker' && source === 'firing',
      ),
    ).toEqual([expect.objectContaining({ amount: gun.heat * 5 })]);
  });
});

describe('an LB-X autocannon', () => {
  it('fires a slug from slugs and pellets from cluster rounds', () => {
    const slug = shoot(CATAPHRACT, /lb/i, 'Direct', [6, 5, 3, 4]);
    expect(slug.resolved.damage).toBe(10);
    expect(drawn(slug.battle, slug.events)).toEqual([
      [expect.not.stringContaining('cluster'), 1],
    ]);

    const cluster = shoot(CATAPHRACT, /lb/i, 'Cluster', [6, 5, 3, 4]);
    expect(cluster.declared.toHitNumber).toBe(slug.declared.toHitNumber - 1);
    expect(cluster.declared.weaponAttacks![0].heat).toBe(cluster.gun.heat);
    expect(drawn(cluster.battle, cluster.events)).toEqual([
      [expect.stringContaining('cluster'), 1],
    ]);
    // 7 on the ten column.
    expect(cluster.resolved.damage).toBe(6);
    expect(cluster.resolved.hitGroups).toHaveLength(6);
  });

  it('never fires a slug from a cluster bin once the slugs are gone', () => {
    const battle = catalogBattle(CATAPHRACT, 4);
    const gun = gunOf(battle, /lb/i);
    const clusterRounds = () =>
      Object.values(stateOf(battle).ammoState!)
        .filter(({ weaponType }) => /lb.*cluster/.test(weaponType))
        .reduce((sum, bin) => sum + bin.remainingRounds, 0);
    const full = clusterRounds();
    for (let shot = 0; shot < 10; shot++) {
      battle.fire([gun.id], [1, 2], { [gun.id]: 'Direct' });
      battle.nextWeaponPhase();
    }
    expect(clusterRounds()).toBe(full);
    // With no slug left the gun offers cluster rounds alone.
    expect(modes(battle, /lb/i)).toEqual(['Cluster']);
  });
});

describe('a jam', () => {
  it('follows the attack roll and the shots fired, and the attack still counts', () => {
    const jammed = (
      file: string,
      name: RegExp,
      mode: WeaponFireMode,
      dice: readonly number[],
    ) => jams(shoot(file, name, mode, dice).events).map((jam) => jam.roll);

    expect(jammed(SENTINEL, /ultra/i, 'Burst2', [1, 1])).toEqual([2]);
    expect(jammed(SENTINEL, /ultra/i, 'Direct', [1, 1])).toEqual([]);
    expect(jammed(ARGUS, /rotary/i, 'Burst3', [1, 2])).toEqual([]);
    expect(jammed(ARGUS, /rotary/i, 'Burst4', [1, 2])).toEqual([3]);
    expect(jammed(ARGUS, /rotary/i, 'Burst5', [2, 2])).toEqual([]);
    expect(jammed(ARGUS, /rotary/i, 'Burst6', [2, 2])).toEqual([4]);
  });

  it('stops the gun for the turns after, in a reloaded battle too', () => {
    const { battle, gun } = shoot(SENTINEL, /ultra/i, 'Burst2', [1, 1]);
    battle.nextWeaponPhase();
    const { events } = battle.fire([gun.id], [6, 6]);
    expect(payloads(events, GameEventType.AttackDeclared)).toEqual([]);

    const { id, events: log } = battle.session.getSession();
    expect(
      hydrateGameSessionFromEvents(id, log).currentState.units.attacker
        .jammedWeapons,
    ).toEqual([gun.id]);
  });
});

describe('clearing a jammed Rotary', () => {
  function jammedArgus() {
    const { battle, gun } = shoot(ARGUS, /rotary/i, 'Burst6', [1, 1]);
    while (
      battle.session.getSession().currentState.phase !== GamePhase.Movement
    )
      battle.session.advancePhase();
    return { battle, gun };
  }

  it('is offered for a Rotary and never for an Ultra', () => {
    const { battle } = jammedArgus();
    expect(
      mayGiveUnitOrder(battle.session.getSession(), 'attacker', 'clear-jam'),
    ).toBe(true);
    const ultra = shoot(SENTINEL, /ultra/i, 'Burst2', [1, 1]).battle;
    while (ultra.session.getSession().currentState.phase !== GamePhase.Movement)
      ultra.session.advancePhase();
    expect(
      mayGiveUnitOrder(ultra.session.getSession(), 'attacker', 'clear-jam'),
    ).toBe(false);
  });

  it.each([
    [[3, 4], false],
    [[3, 3], true],
  ] as const)('needs Gunnery + 3 on two dice: %j', (dice, stillJammed) => {
    const { battle, gun } = jammedArgus();
    battle.session.giveUnitOrder('attacker', 'clear-jam');
    battle.nextWeaponPhase();
    // It gives up its attacks to do so.
    const laser = battle.attacker.weapons.find(({ id }) => id !== gun.id)!;
    const { events } = battle.fire([laser.id], dice);
    expect(payloads(events, GameEventType.AttackDeclared)).toEqual([]);
    expect(jams(events)).toEqual([
      expect.objectContaining({
        jammed: stillJammed,
        roll: dice[0] + dice[1],
        targetNumber: 7,
      }),
    ]);
    battle.nextWeaponPhase();
    expect(stateOf(battle).jammedWeapons).toEqual(stillJammed ? [gun.id] : []);
    expect(stateOf(battle).clearingJams).toBeFalsy();
  });
});

// MegaMek lets an immobile tank with a conscious crew unjam
// (MoveStep.java:3705-3716); only one shut down by hand still gets a turn.
it('a tank shut down by hand may still clear its Rotary', () => {
  const { battle, gun } = shoot(
    'vehicles/Vedette Medium Tank (RAC)',
    /rotary|rac/i,
    'Burst6',
    [1, 1],
  );
  const inMovement = () => {
    for (let steps = 0; steps < 12; steps++) {
      battle.session.advancePhase();
      if (activeIs(battle)) return;
    }
    throw new Error('The tank never acts in a movement phase');
  };
  inMovement();
  battle.session.giveUnitOrder('attacker', 'shut-down');
  inMovement();
  battle.session.giveUnitOrder('attacker', 'clear-jam');
  expect(stateOf(battle)).toMatchObject({
    shutdown: true,
    clearingJams: true,
  });
  battle.session.passActivation('attacker');
  battle.load([4, 3]);
  const from = battle.session.getSession().events.length;
  battle.nextWeaponPhase();
  battle.session.advancePhase();

  expect(jams(battle.session.getSession().events.slice(from))).toEqual([
    expect.objectContaining({ weaponId: gun.id, jammed: false, roll: 7 }),
  ]);
});

/**
 * A Clan prototype Ultra is lost on an attack roll of 3 or less with two shots,
 * and that attack misses (PrototypeCLUltraWeaponHandler.java:77-84).
 */
describe('the prototype Ultra of an Enfield END-6J-EC', () => {
  const ENFIELD = `${MEKS}/3-succession-wars/standard/Enfield END-6J-EC`;
  const fired = (mode: WeaponFireMode, dice: readonly number[]) =>
    shoot(ENFIELD, /ultra/i, mode, dice);

  it('is lost, and misses, on a 3 with two shots', () => {
    const { battle, events, gun, resolved } = fired('Burst2', [1, 2]);

    expect(resolved.hit).toBe(false);
    expect(stateOf(battle).componentDamage?.weaponsDestroyed).toEqual([gun.id]);
    expect(stateOf(battle).jammedWeapons).toEqual([gun.id]);
    expect(drawn(battle, events)).toEqual([[expect.any(String), 2]]);
  });

  it('works with one round left, whatever was chosen', () => {
    const battle = catalogBattle(ENFIELD, 4);
    const gun = gunOf(battle, /ultra/i);
    const rounds = () =>
      Object.values(stateOf(battle).ammoState!)
        .filter(({ weaponType }) => /ac-?10|uac/i.test(weaponType))
        .reduce((sum, bin) => sum + bin.remainingRounds, 0);
    while (rounds() > 1) {
      battle.fire([gun.id], [1, 2], { [gun.id]: 'Direct' });
      battle.nextWeaponPhase();
    }
    // One round is one shot (UltraWeaponHandler.java:85-90).
    battle.fire([gun.id], [1, 2], { [gun.id]: 'Burst2' });

    expect(rounds()).toBe(0);
    expect(stateOf(battle).componentDamage?.weaponsDestroyed).toEqual([]);
    expect(stateOf(battle).jammedWeapons ?? []).toEqual([]);
  });

  it('works on a 4, and with one shot', () => {
    for (const { battle } of [
      fired('Burst2', [2, 2]),
      fired('Direct', [1, 2]),
    ]) {
      expect(stateOf(battle).componentDamage?.weaponsDestroyed).toEqual([]);
      expect(stateOf(battle).jammedWeapons ?? []).toEqual([]);
    }
  });
});
