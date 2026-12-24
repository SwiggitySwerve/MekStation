/**
 * What a prone 'Mech may fire (MegaMek 48fcb2f64a1b Compute.java:2309-2505),
 * in a player's battle, for the computer player and in the simulator.
 */
import type {
  IAttackDeclaredPayload,
  IAttackIntentState,
  IAttackInvalidPayload,
  IWeaponStatus,
} from '@/types/gameplay';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { weaponOptions } from '@/lib/battle-session/soloBattleWeaponForecast';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { evaluateRunnerMountPreShotLegality } from '@/simulation/runner/phases/weaponAttackMountLegality';
import { GameEventType, TerrainType } from '@/types/gameplay';
import {
  createDamageAppliedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { PRONE_FIRE_ONE_ARM } from '@/utils/gameplay/proneFireId';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const GOLIATH = 'battlemechs/2-star-league/standard/Goliath GOL-1H';
const ONE_ARM = [PRONE_FIRE_ONE_ARM];
const BOTH_ARMS_NEEDED = "A prone 'Mech needs both arms to fire";
const OTHER_ARM = "A prone 'Mech fires the weapons of one arm only";
const PROP_ARM = "The 'Mech props itself up on this arm";

/** The attacker lies on the ground, these places shot off. */
function proneBattle(
  lost: readonly string[] = [],
  rules: readonly string[] = [],
  file = ATLAS,
) {
  const battle = catalogBattle(file, 3, ATLAS, rules);
  const unitId = 'attacker';
  recordEvent(battle.session, ({ id, currentState }, sequence) =>
    createUnitFellEvent({
      gameId: id,
      sequence,
      turn: currentState.turn,
      phase: currentState.phase,
      unitId,
      fallDamage: 0,
      newFacing: currentState.units[unitId].facing,
      pilotDamage: 0,
    }),
  );
  for (const location of lost)
    recordEvent(battle.session, ({ id, currentState }, sequence) =>
      createDamageAppliedEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        unitId,
        location,
        damage: 1,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
  const { weapons } = battle.attacker;
  const live = () => battle.session.getSession();
  const unit = live().currentState.units[unitId];
  expect(unit.prone).toBe(true);
  const inPlace = (place: RegExp) =>
    weapons.filter(({ location }) => place.test(location ?? ''));
  const [left] = inPlace(/left.?arm|^la$/i);
  const [right] = inPlace(/right.?arm|^ra$/i);
  const [gun] = weapons.filter(({ name }) => name === 'AC/20');
  return { ...battle, live, unit, left, right, gun, weapons };
}

type ProneBattle = ReturnType<typeof proneBattle>;

/** Declare through the player's order; what was declared, or the refusal. */
function order(battle: ProneBattle, weaponIds: readonly string[]) {
  const from = battle.live().events.length;
  battle.session.applyAttack('attacker', 'target', [...weaponIds]);
  const events = battle.live().events.slice(from);
  const [declared] = events
    .filter(({ type }) => type === GameEventType.AttackDeclared)
    .map(({ payload }) => payload as IAttackDeclaredPayload);
  const [refused] = events
    .filter(({ type }) => type === GameEventType.AttackInvalid)
    .map(({ payload }) => payload as IAttackInvalidPayload);
  return {
    weapons: declared?.weapons,
    prone: declared?.weaponAttacks?.[0]?.modifiers?.find(
      ({ name }) => name === 'Attacker Prone',
    )?.value,
    refused: refused?.details,
  };
}

/** The computer's volley from the same position. */
function computerVolley(battle: ProneBattle) {
  const { config, currentState, events } = battle.live();
  const enemy = toAIUnitState(
    currentState.units.target,
    battle.target.weapons,
    4,
  );
  const shooter = withAttackSight(
    toAIUnitState(battle.unit, battle.weapons, 4),
    [enemy],
    battle.session.getGrid(),
    { currentState, events, optionalRules: config.optionalRules },
  );
  return (
    new BotPlayer(new SeededRandom(1)).playAttackPhase(
      shooter,
      [enemy],
      undefined,
      battle.session.getGrid(),
    )?.payload.weapons ?? []
  );
}

/** What the simulator says to one weapon after `seen`. */
function simulated(
  battle: ProneBattle,
  weaponId: string,
  seen: readonly string[] = [],
) {
  const { config, currentState } = battle.live();
  const result = evaluateRunnerMountPreShotLegality({
    currentState,
    events: [],
    unitId: 'attacker',
    weaponId,
    attackerNow: battle.unit,
    targetNow: currentState.units.target,
    baseWeapon: battle.weapons.find(({ id }) => id === weaponId)!,
    weaponRoster: battle.weapons,
    seenDeclaredWeaponIds: new Set(seen),
    optionalRules: config.optionalRules,
  });
  return result.legal ? 'fires' : result.details;
}

/** The composer's reason for each weapon assigned in this order. */
function composed(battle: ProneBattle, weaponIds: readonly string[]) {
  const intent: IAttackIntentState = {
    attackerId: 'attacker',
    focusedTargetId: 'target',
    composedTwist: null,
    assignments: weaponIds.map((weaponId) => ({
      weaponId,
      targetId: 'target',
    })),
  } as unknown as IAttackIntentState;
  const { blockedReasons, forecasts } = projectComposerAssignments(intent, {
    active: true,
    attackerId: 'attacker',
    unit: battle.unit,
    weapons: battle.weapons.map(
      (weapon) =>
        ({
          ...weapon,
          ranges: {
            short: weapon.shortRange,
            medium: weapon.mediumRange,
            long: weapon.longRange,
          },
        }) as unknown as IWeaponStatus,
    ),
    session: battle.live(),
    grid: battle.session.getGrid(),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
  });
  return weaponIds.map((id) =>
    forecasts.has(id) ? 'fires' : blockedReasons.get(id),
  );
}

describe("a prone 'Mech with both arms", () => {
  it('fires its torso weapons and one arm at +2', () => {
    const battle = proneBattle();
    const { gun, left, right } = battle;
    expect(order(battle, [gun.id, right.id, left.id])).toEqual({
      weapons: [gun.id, right.id],
      prone: 2,
      refused: undefined,
    });
  });

  it('says so on the composer, the solo board and in the simulator', () => {
    const battle = proneBattle();
    const { gun, left, right } = battle;
    expect(composed(battle, [gun.id, left.id, right.id])).toEqual([
      'fires',
      'fires',
      OTHER_ARM,
    ]);
    const solo = weaponOptions(
      battle.live(),
      battle.session.getGrid(),
      battle.attacker,
      'target',
      [right.id],
    );
    expect(solo.find(({ id }) => id === left.id)?.note).toBe(OTHER_ARM);
    expect(solo.find(({ id }) => id === right.id)?.available).toBe(true);
    expect(simulated(battle, left.id)).toBe('fires');
    expect(simulated(battle, left.id, [right.id])).toBe(OTHER_ARM);
  });

  it('is played with one arm by the computer', () => {
    const battle = proneBattle();
    const volley = computerVolley(battle);
    const arms = [battle.left.id, battle.right.id];
    expect(volley.filter((id) => arms.includes(id))).toHaveLength(1);
    expect(order(battle, volley).weapons).toEqual(volley);
  });
});

describe("a prone 'Mech shooting at the woods", () => {
  const shots = (battle: ProneBattle, chosenWeaponIds: readonly string[]) => {
    const { q, r } = battle.unit.position;
    const grid = battle.session.getGrid();
    const hexes = new Map(grid.hexes);
    const key = `${q},${r - 1}`;
    hexes.set(key, { ...hexes.get(key)!, terrain: TerrainType.HeavyWoods });
    const preview = previewHexAttack({
      session: battle.live(),
      grid: { ...grid, hexes },
      attackerId: 'attacker',
      hex: { q, r: r - 1 },
      targetKind: 'woods',
      unitWeapons: battle.weapons,
      chosenWeaponIds,
    });
    return (id: string) =>
      preview.weapons.find(({ weaponId }) => weaponId === id)?.blocked ??
      'fires';
  };

  it('is offered the arm it ticks, and the other when it unticks that', () => {
    const battle = proneBattle();
    const { left, right } = battle;
    const both = shots(battle, [left.id, right.id]);
    expect([both(left.id), both(right.id)]).toEqual(['fires', OTHER_ARM]);
    const one = shots(battle, [right.id]);
    expect([one(left.id), one(right.id)]).toEqual([OTHER_ARM, 'fires']);
  });

  it('cannot with one arm', () => {
    const battle = proneBattle(['left_arm']);
    expect(shots(battle, [])(battle.gun.id)).toBe(BOTH_ARMS_NEEDED);
  });
});

describe("a prone 'Mech with one arm", () => {
  it('fires nothing', () => {
    const battle = proneBattle(['left_arm']);
    const { gun } = battle;
    expect(composed(battle, [gun.id])).toEqual([BOTH_ARMS_NEEDED]);
    expect(simulated(battle, gun.id)).toBe(BOTH_ARMS_NEEDED);
    expect(computerVolley(battle)).toEqual([]);
    expect(order(battle, [gun.id])).toEqual({
      weapons: undefined,
      prone: undefined,
      refused: BOTH_ARMS_NEEDED,
    });
  });

  it('leans on the arm it has left under the house rule', () => {
    const battle = proneBattle(['left_arm'], ONE_ARM);
    const { gun, right } = battle;
    expect(composed(battle, [gun.id, right.id])).toEqual(['fires', PROP_ARM]);
    expect(simulated(battle, right.id)).toBe(PROP_ARM);
    const volley = computerVolley(battle);
    expect(volley).toContain(gun.id);
    expect(volley).not.toContain(right.id);
    expect(order(battle, [gun.id, right.id])).toEqual({
      weapons: [gun.id],
      prone: 2,
      refused: undefined,
    });
  });

  it('fires nothing under the house rule without arms', () => {
    const battle = proneBattle(['left_arm', 'right_arm'], ONE_ARM);
    expect(order(battle, [battle.gun.id]).refused).toBe(
      "A prone 'Mech without arms cannot fire",
    );
  });
});

describe('a prone four-legged unit', () => {
  it('fires as if it stood while its legs are sound', () => {
    const battle = proneBattle([], [], GOLIATH);
    const [weapon] = battle.weapons;
    expect(order(battle, [weapon.id])).toEqual({
      weapons: [weapon.id],
      prone: undefined,
      refused: undefined,
    });
  });

  it('pays +2 with a leg lost', () => {
    const battle = proneBattle(['left_leg'], [], GOLIATH);
    expect(order(battle, [battle.weapons[0].id]).prone).toBe(2);
  });
});
