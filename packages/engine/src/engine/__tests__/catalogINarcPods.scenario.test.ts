/**
 * The iNarc pods other than homing (MegaMek 48fcb2f64a1b, NarcHandler.java:
 * 225-300, NarcExplosiveHandler.java, INarcPod.java). The catalog holds homing
 * and explosive pods; the others are renamed bins of a catalog unit.
 */
import type {
  IAttackDeclaredPayload,
  IAttackIntentState,
  IAttackResolvedPayload,
  IDesignatorMarkerAppliedPayload,
  IGameEvent,
  IWeaponStatus,
} from '@/types/gameplay';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { deriveState } from '@/utils/gameplay/gameState';
import { missileShotContext } from '@/utils/gameplay/missileGuidance';
import { weaponRangeProfile } from '@/utils/gameplay/range';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

/** An iNarc launcher with two tons of homing pods and one of explosive. */
const INARC_KINTARO = 'battlemechs/6-dark-age/advanced/Kintaro KTO-22';
const KINTARO = 'battlemechs/2-star-league/advanced/Kintaro KTO-19';
const FRIEND = 'battlemechs/2-star-league/advanced/Sling SL-1G';

function renamed(
  file: string,
  rename: (slot: string) => string,
): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) => (slot ? rename(slot) : slot)),
      ]),
    ),
  } as CatalogUnitFile;
}

/** The unit with every ton of iNarc pods of one kind. */
const withPods = (kind: 'ECM' | 'Explosive' | 'Haywire') =>
  renamed(INARC_KINTARO, (slot) =>
    /^ISiNarc .*Pods$/.test(slot) ? `ISiNarc ${kind} Pods` : slot,
  );

function weapon(battle: ICatalogBattle, name: RegExp) {
  const found = battle.attacker.weapons.find((w) => name.test(w.name));
  if (!found) throw new Error(`No ${name} weapon`);
  return found;
}

const gameOf = (battle: ICatalogBattle) => battle.session.getSession();
const unitState = (battle: ICatalogBattle, id: string) =>
  gameOf(battle).currentState.units[id];

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType): T[] =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);

const resolved = (events: readonly IGameEvent[]) =>
  payloads<IAttackResolvedPayload>(events, GameEventType.AttackResolved);
const declared = (events: readonly IGameEvent[]) =>
  payloads<IAttackDeclaredPayload>(events, GameEventType.AttackDeclared);

const armorTotal = (battle: ICatalogBattle, id: string): number =>
  Object.values(unitState(battle, id).armor).reduce((sum, a) => sum + a, 0);

/** The target's number and modifiers for a shot back at the attacker. */
function shotBack(battle: ICatalogBattle): IAttackDeclaredPayload {
  const from = gameOf(battle).events.length;
  battle.session.applyAttack(battle.target.id, battle.attacker.id, [
    battle.target.weapons[0].id,
  ]);
  return declared(gameOf(battle).events.slice(from))[0];
}

/** The damage the player is shown before the shot. */
function forecastDamage(battle: ICatalogBattle, id: string, name: RegExp) {
  const mount = weapon(battle, name);
  const status: IWeaponStatus = {
    id: mount.id,
    name: mount.name,
    location: 'right_torso',
    destroyed: false,
    firedThisTurn: false,
    heat: mount.heat,
    damage: mount.damage,
    ranges: weaponRangeProfile(mount),
  };
  const intent: IAttackIntentState = {
    focusedTargetId: id,
    composedTwist: null,
    assignments: [{ weaponId: mount.id, targetId: id }],
  };
  return projectComposerAssignments(intent, {
    active: true,
    attackerId: battle.attacker.id,
    unit: unitState(battle, battle.attacker.id),
    weapons: [status],
    session: gameOf(battle),
    grid: battle.session.getGrid(),
    gunnery: 4,
    heatDissipation: 20,
    movementHeat: 0,
  }).forecasts.get(mount.id);
}

describe('iNarc explosive pods', () => {
  it('do 6 damage where they hit and do not attach', () => {
    const battle = catalogBattle(withPods('Explosive'), 3);
    const before = armorTotal(battle, battle.target.id);

    const { events } = battle.fire([weapon(battle, /iNARC/i).id], [6, 6, 4, 3]);

    expect(resolved(events)).toEqual([
      expect.objectContaining({
        hit: true,
        damage: 6,
        location: 'center_torso',
      }),
    ]);
    expect(before - armorTotal(battle, battle.target.id)).toBe(6);
    expect(
      payloads(events, GameEventType.DesignatorMarkerApplied),
    ).toHaveLength(0);
  });

  it('show their damage before the shot', () => {
    const explosive = catalogBattle(withPods('Explosive'), 3);
    const homing = catalogBattle(INARC_KINTARO, 3);
    const damage = (battle: ICatalogBattle) =>
      forecastDamage(battle, battle.target.id, /iNARC/i)?.damage ?? 0;

    expect(damage(homing)).toBe(0);
    expect(damage(explosive)).toBeGreaterThan(0);
  });
});

describe('iNarc haywire pods', () => {
  const podded = () => {
    const battle = catalogBattle(withPods('Haywire'), 3);
    const { events } = battle.fire([weapon(battle, /iNARC/i).id], [6, 6, 4, 3]);
    expect(
      payloads<IDesignatorMarkerAppliedPayload>(
        events,
        GameEventType.DesignatorMarkerApplied,
      ),
    ).toEqual([expect.objectContaining({ podType: 'haywire' })]);
    battle.nextWeaponPhase();
    return battle;
  };

  it('add 1 to every shot of the unit that carries one', () => {
    const clean = catalogBattle(withPods('Haywire'), 3);
    clean.nextWeaponPhase();

    const hampered = shotBack(podded());
    const plain = shotBack(clean);

    expect(hampered.modifiers).toContainEqual(
      expect.objectContaining({ name: 'iNARC Haywire', value: 1 }),
    );
    expect(hampered.toHitNumber).toBe(plain.toHitNumber + 1);
  });
});

describe('iNarc ECM pods', () => {
  it('put the unit that carries one inside enemy ECM', () => {
    const battle = catalogBattle(withPods('ECM'), 3);
    battle.fire([weapon(battle, /iNARC/i).id], [6, 6, 4, 3]);
    const jammed = () =>
      missileShotContext(
        gameOf(battle).currentState,
        battle.target.id,
        battle.attacker.id,
        8,
        8,
      ).flightPathEcmAffected;
    expect(jammed()).toBe(false);

    battle.nextWeaponPhase();

    expect(jammed()).toBe(true);
  });
});

/**
 * A friendly unit with a Nemesis pod between shooter and target draws missiles
 * that follow Narc or Artemis (Game.java:3382-3398, MissileWeaponHandler.java:
 * 704-745 and 1074-1106).
 */
describe('iNarc Nemesis pods', () => {
  /** The catalog Kintaro's SRMs, without the word that makes them follow Narc. */
  const standard = renamed(KINTARO, (slot) =>
    slot.replace(/ Narc-capable/i, ''),
  );

  function withPoddedFriend(source: CatalogUnitFile | string, gunnery = 4) {
    const battle = catalogBattle(source, 8, undefined, [], {
      friend: FRIEND,
      attackerPilot: { gunnery },
    });
    const phase = () => gameOf(battle).currentState.phase;
    while (phase() !== GamePhase.Movement) battle.session.advancePhase();
    const attacker = unitState(battle, battle.attacker.id).position;
    battle.session.applyMovement(
      'friend',
      { q: attacker.q, r: attacker.r - 2 },
      Facing.North,
      MovementType.Run,
    );
    battle.nextWeaponPhase();
    expect(unitState(battle, 'friend').position).toEqual({
      q: attacker.q,
      r: attacker.r - 2,
    });
    recordEvent(battle.session, (game, sequence) => ({
      ...createEventBase(
        game.id,
        sequence,
        GameEventType.DesignatorMarkerApplied,
        game.currentState.turn,
        game.currentState.phase,
        battle.target.id,
      ),
      payload: {
        attackerId: battle.target.id,
        targetId: 'friend',
        weaponId: 'inarc',
        marker: 'inarc' as const,
        podType: 'nemesis' as const,
        persistent: true,
        turn: game.currentState.turn,
        teamId: 'opponent',
      },
    }));
    return battle;
  }

  const srmAt = (battle: ICatalogBattle, dice: readonly number[]) =>
    battle.fire([weapon(battle, /SRM 6/).id], dice);

  it('draw a shot that hits them away from its target', () => {
    const battle = withPoddedFriend(KINTARO);
    const targetArmor = armorTotal(battle, battle.target.id);

    const { events } = srmAt(battle, [6, 6, 4, 3, 4, 3, 4, 3]);

    expect(declared(events)[0].targetId).toBe(battle.target.id);
    expect(resolved(events)).toEqual([
      expect.objectContaining({ targetId: 'friend', hit: true }),
    ]);
    expect(armorTotal(battle, battle.target.id)).toBe(targetArmor);
    expect(payloads(events, GameEventType.AmmoConsumed)).toHaveLength(1);
  });

  it('let a shot that misses them go on to its target', () => {
    const battle = withPoddedFriend(KINTARO);

    const { events } = srmAt(battle, [1, 1, 6, 6, 4, 3, 4, 3, 4, 3]);

    expect(resolved(events)).toEqual([
      expect.objectContaining({ targetId: 'friend', hit: false, heat: 0 }),
      expect.objectContaining({ targetId: battle.target.id, hit: true }),
    ]);
    expect(payloads(events, GameEventType.AmmoConsumed)).toHaveLength(1);
  });

  it('name the unit they drew a shot to when the gun then jams', () => {
    const battle = withPoddedFriend(
      {
        ...readCatalogUnit(KINTARO),
        weaponQuirks: {
          'LA:5:SRM 6': ['ammo_feed_problems'],
          'RT:0:SRM 6': ['ammo_feed_problems'],
        },
      } as CatalogUnitFile,
      0,
    );

    // A 2 hits the friend, and the feed roll of 10 loses the shot.
    const { events } = srmAt(battle, [1, 1, 5, 5]);

    expect(payloads(events, GameEventType.WeaponJamChanged)).toHaveLength(1);
    expect(resolved(events)).toEqual([
      expect.objectContaining({ targetId: 'friend', hit: false }),
    ]);
  });

  it('roll the number for a shot at the unit that carries one', () => {
    const battle = withPoddedFriend(KINTARO);

    const { events } = srmAt(battle, [1, 1, 1, 1]);
    const [toFriend, toTarget] = resolved(events);

    // The friend: short range, +2 for its run of 5 hexes. The target: long
    // range (+4), standing still.
    expect(toTarget.toHitNumber - toFriend.toHitNumber).toBe(2);
  });

  it('leave standard missiles alone', () => {
    const battle = withPoddedFriend(standard);

    const { events } = srmAt(battle, [6, 6, 4, 3, 4, 3, 4, 3]);

    expect(resolved(events)).toEqual([
      expect.objectContaining({ targetId: battle.target.id }),
    ]);
  });
});

/** A vehicle crew that sits still and holds fire picks its pods off
 * (TWGameManager.java:31421-31444). */
describe('iNarc pods on a vehicle', () => {
  const VEHICLE = 'vehicles/Manticore Heavy Tank';

  function podded(target: string | undefined) {
    const battle = catalogBattle(INARC_KINTARO, 3, target);
    battle.fire([weapon(battle, /iNARC/i).id], [6, 6, 4, 3]);
    battle.nextWeaponPhase();
    expect(unitState(battle, battle.target.id).iNarcPods).toHaveLength(1);
    return battle;
  }
  const pods = (battle: ICatalogBattle) =>
    unitState(battle, battle.target.id).iNarcPods;

  it('come off after a turn without moving or firing', () => {
    const battle = podded(VEHICLE);
    battle.nextWeaponPhase();

    expect(pods(battle)).toEqual([]);
    const game = gameOf(battle);
    expect(
      deriveState(game.id, game.events).units[battle.target.id].iNarcPods,
    ).toEqual([]);
  });

  it('stay on a vehicle that fired', () => {
    const battle = podded(VEHICLE);
    shotBack(battle);
    battle.nextWeaponPhase();

    expect(pods(battle)).toHaveLength(1);
  });

  it('stay on a BattleMech, which has to brush them off', () => {
    const battle = podded(undefined);
    battle.nextWeaponPhase();

    expect(pods(battle)).toHaveLength(1);
  });
});
