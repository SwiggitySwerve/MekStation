/**
 * TAG and Narc in a player's battle (MegaMek 48fcb2f64a1b, TAGWeapon.java,
 * TAGHandler.java, NarcHandler.java, Entity.java:8143-8147 and 13955-13961).
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IDesignatorMarkerAppliedPayload,
  IGameEvent,
} from '@/types/gameplay';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { filterPlannableWeapons } from '@/simulation/ai/AttackAIWeaponSelection';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { deriveState } from '@/utils/gameplay/gameState';
import { NARC_TO_HIT } from '@/utils/gameplay/narcToHitId';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

const SLING = 'battlemechs/2-star-league/advanced/Sling SL-1G';
const KINTARO = 'battlemechs/2-star-league/advanced/Kintaro KTO-19';
const INARC_KINTARO = 'battlemechs/6-dark-age/advanced/Kintaro KTO-22';
const KOSHI = 'battlemechs/4-clan-invasion/advanced/Koshi F';
const ATLAS_C3 = 'battlemechs/4-clan-invasion/advanced/Atlas AS7-CM';

/** The unit with its rounds renamed, as a custom design may name them. */
function withSemiGuided(file: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) =>
          slot?.startsWith('IS Ammo LRM') ? `${slot} Semi-guided` : slot,
        ),
      ]),
    ),
  } as CatalogUnitFile;
}

function weapon(battle: ICatalogBattle, name: RegExp) {
  const found = battle.attacker.weapons.find((w) => name.test(w.name));
  if (!found) {
    throw new Error(
      `No ${name} among ${battle.attacker.weapons.map((w) => w.name)}`,
    );
  }
  return found;
}

const unitState = (battle: ICatalogBattle, id = battle.target.id) =>
  battle.session.getSession().currentState.units[id];

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType): T[] =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);

const resolved = (events: readonly IGameEvent[], weaponId: string) =>
  payloads<IAttackResolvedPayload>(events, GameEventType.AttackResolved).find(
    (payload) => payload.weaponId === weaponId,
  )!;

/** Into the next turn: the target walks three hexes, then weapons fire. */
function targetWalksThree(battle: ICatalogBattle): void {
  const { session, target } = battle;
  while (session.getSession().currentState.phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  const { position } = unitState(battle);
  session.applyMovement(
    target.id,
    { q: position.q, r: position.r + 3 },
    Facing.South,
    MovementType.Walk,
  );
  while (session.getSession().currentState.phase !== GamePhase.WeaponAttack) {
    session.advancePhase();
  }
}

describe('TAG in a player battle', () => {
  it.each([
    [SLING, /^TAG/, [5, 9, 15]],
    [KOSHI, /Light TAG/, [3, 6, 9]],
    // A C3 master is a TAG (ISC3M.java:48 extends TAGWeapon).
    [ATLAS_C3, /C3 Master/, [5, 9, 15]],
  ])('is a weapon of %s', (file, name, ranges) => {
    const found = weapon(catalogBattle(file, 3), name);

    expect([found.shortRange, found.mediumRange, found.longRange]).toEqual(
      ranges,
    );
    expect(found).toMatchObject({ damage: 0, heat: 0, minRange: 0 });
  });

  it('designates its target without damage, heat or ammunition, until the turn ends', () => {
    const battle = catalogBattle(SLING, 3);
    const tag = weapon(battle, /^TAG/);
    const armor = unitState(battle).armor;

    const { events } = battle.fire([tag.id], [6, 6]);

    expect(payloads(events, GameEventType.AttackInvalid)).toEqual([]);
    expect(payloads(events, GameEventType.AmmoConsumed)).toEqual([]);
    expect(resolved(events, tag.id)).toMatchObject({
      hit: true,
      damage: 0,
      heat: 0,
    });
    expect(
      payloads<IDesignatorMarkerAppliedPayload>(
        events,
        GameEventType.DesignatorMarkerApplied,
      ),
    ).toEqual([expect.objectContaining({ marker: 'tag' })]);
    expect(unitState(battle).armor).toEqual(armor);
    expect(unitState(battle).tagDesignated).toBe(true);

    battle.nextWeaponPhase();
    expect(unitState(battle).tagDesignated).toBe(false);
  });

  // TAG carries no direct-fire flag (TAGWeapon.java), so no computer aids it.
  // TAG carries no direct-fire flag (TAGWeapon.java), so no computer aids it.
  it.each([
    ['battlemechs/5-civil-war/advanced/Owens OW-1F', /^TAG/],
    ['battlemechs/5-civil-war/advanced/Mongoose II MON-268', /C3 Master/],
  ])('takes no targeting computer bonus on %s', (file, name) => {
    const battle = catalogBattle(file, 3);
    const tag = weapon(battle, name);

    const { events } = battle.fire([tag.id], [6, 6]);

    expect(
      payloads<IAttackDeclaredPayload>(
        events,
        GameEventType.AttackDeclared,
      )[0].modifiers.map((modifier) => modifier.name),
    ).not.toContain('Targeting Computer');
  });

  it('marks before the semi-guided missiles of the same volley roll', () => {
    const battle = catalogBattle(withSemiGuided(SLING), 10);
    const tag = weapon(battle, /^TAG/);
    const lrm = weapon(battle, /LRM 5/);
    targetWalksThree(battle);

    // TAG is declared after the launcher and still resolves first.
    const { events } = battle.fire([lrm.id, tag.id], [6, 6, 6, 6]);

    const declared = payloads<IAttackDeclaredPayload>(
      events,
      GameEventType.AttackDeclared,
    )[0];
    const [first, second] = payloads<IAttackResolvedPayload>(
      events,
      GameEventType.AttackResolved,
    );
    expect([first.weaponId, second.weaponId]).toEqual([tag.id, lrm.id]);
    const movement = declared.modifiers.find(({ name }) =>
      /target movement/i.test(name),
    )!.value;
    expect(movement).toBeGreaterThan(0);
    expect(second.toHitNumber).toBe(
      declared.weaponAttacks![0].toHitNumber! - movement,
    );
    expect(first.toHitNumber).toBe(
      declared.weaponAttacks![1].toHitNumber ?? declared.toHitNumber,
    );
  });

  it('cannot designate an airborne fighter', () => {
    const battle = catalogBattle(SLING, 10, 'aerospace/Aquarius Escort');
    const tag = weapon(battle, /^TAG/);

    const { events } = battle.fire([tag.id], [6, 6]);

    expect(payloads(events, GameEventType.AttackResolved)).toEqual([]);
    expect(payloads(events, GameEventType.AttackInvalid)).toEqual([
      expect.objectContaining({ reason: 'InvalidTarget' }),
    ]);
  });

  it('is never fired by the computer player', () => {
    const battle = catalogBattle(SLING, 7);
    const attacker = toAIUnitState(
      unitState(battle, battle.attacker.id),
      battle.attacker.weapons,
      4,
    );
    const target = toAIUnitState(unitState(battle), battle.target.weapons, 4);

    expect(
      filterPlannableWeapons(attacker, target).map(({ name }) => name),
    ).toEqual(['LRM 5', 'LRM 5', 'LRM 5']);
  });
});

describe('a Narc pod in a player battle', () => {
  /** SRM 6 damage on a cluster roll of 7. */
  const srmDamage = (battle: ICatalogBattle): number => {
    const srm = weapon(battle, /SRM 6/);
    const { events } = battle.fire([srm.id], [6, 6, 4, 3, 4, 3]);
    return resolved(events, srm.id).damage!;
  };

  it('attaches on a hit and guides missiles from the next turn', () => {
    const battle = catalogBattle(KINTARO, 3);
    const narc = weapon(battle, /NARC/i);
    const plain = srmDamage(catalogBattle(KINTARO, 3));

    const first = battle.fire([narc.id], [6, 6, 4, 3]);

    expect(resolved(first.events, narc.id)).toMatchObject({
      hit: true,
      damage: 0,
      location: 'center_torso',
    });
    expect(
      payloads<IDesignatorMarkerAppliedPayload>(
        first.events,
        GameEventType.DesignatorMarkerApplied,
      ),
    ).toEqual([
      expect.objectContaining({
        marker: 'narc',
        location: 'center_torso',
        fromNextTurn: true,
      }),
    ]);
    // Entity.java:8555-8556: the pod is only pending until the turn ends.
    expect(unitState(battle).narcedBy).toEqual([]);

    battle.nextWeaponPhase();
    expect(unitState(battle).narcedBy).toEqual(['player']);
    const game = battle.session.getSession();
    expect(
      deriveState(game.id, game.events).units[battle.target.id].narcedBy,
    ).toEqual(['player']);
    expect(srmDamage(battle)).toBeGreaterThan(plain);
  });

  it('falls off with the location it is stuck to', () => {
    const battle = catalogBattle(KINTARO, 3);
    // Location roll 10 is the left arm.
    battle.fire([weapon(battle, /NARC/i).id], [6, 6, 6, 4]);
    battle.nextWeaponPhase();
    recordEvent(battle.session, (game, sequence) =>
      createDamageAppliedEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        unitId: battle.target.id,
        location: 'left_arm',
        damage: 1,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );

    expect(unitState(battle).narcedBy).toEqual(['player']);
    expect(srmDamage(battle)).toBe(srmDamage(catalogBattle(KINTARO, 3)));
  });

  const declared = (battle: ICatalogBattle) => {
    const srm = weapon(battle, /SRM 6/);
    const attacker = toAIUnitState(
      unitState(battle, battle.attacker.id),
      battle.attacker.weapons,
      4,
    );
    const target = toAIUnitState(unitState(battle), battle.target.weapons, 4);
    const { config, currentState, events: past } = battle.session.getSession();
    const shooter = withAttackSight(attacker, [target], undefined, {
      currentState,
      events: past,
      optionalRules: config.optionalRules,
    });
    const computer = estimateAIAttackToHit(shooter, target, {
      weapon: srm,
    }).finalToHit;
    const session = battle.session.getSession();
    const { units } = session.currentState;
    const preview = projectCommittedAttack({
      input: {
        session,
        grid: createRecoveredGridFromSession(session),
        attackerId: battle.attacker.id,
        targetId: battle.target.id,
      },
      weaponAttacks: buildWeaponAttacks(
        [srm.id],
        battle.attacker.weapons,
        battle.attacker.id,
        undefined,
        { attackerUnit: units[battle.attacker.id] },
      ),
      targetHex: units[battle.target.id].position,
    })?.toHitModifiers;
    const { events } = battle.fire([srm.id], [1, 1]);
    const payload = payloads<IAttackDeclaredPayload>(
      events,
      GameEventType.AttackDeclared,
    )[0];
    return { payload, computer, preview };
  };

  it('takes 1 off the to-hit number for missiles homing on an iNarc pod', () => {
    const narced = catalogBattle(INARC_KINTARO, 3);
    const inarc = weapon(narced, /iNARC/i);
    const hit = narced.fire([inarc.id], [6, 6, 4, 3]);
    expect(
      payloads<IDesignatorMarkerAppliedPayload>(
        hit.events,
        GameEventType.DesignatorMarkerApplied,
      ),
    ).toEqual([
      expect.objectContaining({ marker: 'inarc', podType: 'homing' }),
    ]);
    narced.nextWeaponPhase();
    const clean = catalogBattle(INARC_KINTARO, 3);
    clean.nextWeaponPhase();

    const guided = declared(narced);
    const unguided = declared(clean);

    expect(guided.payload.modifiers).toContainEqual(
      expect.objectContaining({ name: 'iNARC Homing', value: -1 }),
    );
    expect(guided.payload.toHitNumber).toBe(unguided.payload.toHitNumber - 1);
    expect(guided.computer).toBe(unguided.computer - 1);
    expect(guided.preview).toContainEqual(
      expect.objectContaining({ name: 'iNARC Homing', value: -1 }),
    );
  });

  // ComputeToHit.java:1739-1743 and CoreRulesAmmo.java:75-77. The iNarc
  // homing -1 (ComputeToHit.java:965-968) is there under either rule.
  it.each([
    ['a Narc pod', KINTARO, /NARC/i, [], 0],
    ['a Narc pod', KINTARO, /NARC/i, [NARC_TO_HIT], -1],
    ['an iNarc pod', INARC_KINTARO, /iNARC/i, [], -1],
    ['an iNarc pod', INARC_KINTARO, /iNARC/i, [NARC_TO_HIT], -2],
  ] as const)(
    'missiles at %s on %s, %s with the rules %j, change to-hit by %i',
    (_, file, launcher, rules, change) => {
      const battle = () => catalogBattle(file, 3, undefined, rules);
      const narced = battle();
      narced.fire([weapon(narced, launcher).id], [6, 6, 4, 3]);
      narced.nextWeaponPhase();
      const clean = battle();
      clean.nextWeaponPhase();

      const guided = declared(narced);
      const unguided = declared(clean);

      expect(guided.payload.toHitNumber - unguided.payload.toHitNumber).toBe(
        change,
      );
      expect(guided.computer - unguided.computer).toBe(change);
      const total = (modifiers: typeof guided.preview) =>
        modifiers!.reduce((sum, { value }) => sum + value, 0);
      expect(total(guided.preview) - total(unguided.preview)).toBe(change);
    },
  );
});
