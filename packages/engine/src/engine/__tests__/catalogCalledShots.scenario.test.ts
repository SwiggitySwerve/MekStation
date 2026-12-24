/**
 * Called shots (`tacops_called_shots`, MegaMek 48fcb2f64a1b):
 * ComputeAttackerToHitMods.java:111-145, Mek.java:3060-3118,
 * ComputeSideTable.java:131-137, CalledShot.java isValid.
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IAttackIntentState,
  IWeaponStatus,
} from '@/types/gameplay';
import type { CalledShot } from '@/types/gameplay/CombatLocationTypes';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { COMBAT_RANGED_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatRangedBaselineSchemaPack';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { callableShots } from '@/utils/gameplay/calledShots';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { weaponRangeProfile } from '@/utils/gameplay/range';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Ajax Assault Tank Prime';
const HIT = [6, 6];

const battleWith = (
  target = ATLAS,
  rules: readonly string[] = [CALLED_SHOTS],
) => catalogBattle(ATLAS, 3, target, rules);

const lasers = (battle: ICatalogBattle) =>
  battle.attacker.weapons
    .filter(({ name }) => name === 'Medium Laser')
    .map(({ id }) => id);

interface IShot {
  readonly call?: CalledShot;
  readonly aim?: 'left_leg';
  readonly dice?: readonly number[];
}

/** Declare one Medium Laser through the volley path and resolve it. */
function shoot(battle: ICatalogBattle, { call, aim, dice = [] }: IShot = {}) {
  const [id] = lasers(battle);
  const from = battle.session.getSession().events.length;
  battle.session.applyVolley('attacker', [
    {
      targetId: 'target',
      weaponIds: [id],
      modesByWeaponId: {},
      aimedLocation: aim,
      calledShots: call && { [id]: call },
    },
  ]);
  battle.load(dice);
  battle.session.advancePhase();
  const events = battle.session.getSession().events.slice(from);
  const payloads = <T>(type: GameEventType) =>
    events.filter((e) => e.type === type).map((e) => e.payload as T);
  const [declared] = payloads<IAttackDeclaredPayload>(
    GameEventType.AttackDeclared,
  );
  const [resolved] = payloads<IAttackResolvedPayload>(
    GameEventType.AttackResolved,
  );
  const shot = declared?.weaponAttacks?.[0];
  return {
    refused: payloads(GameEventType.AttackInvalid).length > 0,
    toHit: shot?.toHitNumber ?? declared?.toHitNumber,
    called: shot?.calledShotDirection,
    location: resolved?.location,
    arc: resolved?.attackerArc,
  };
}

describe('a called shot', () => {
  it('costs +3', () => {
    const plain = shoot(battleWith());
    const called = shoot(battleWith(), { call: 'high' });
    expect(called.toHit).toBe(plain.toHit! + 3);
    expect(called.called).toBe('high');
  });

  it.each([
    [1, 'left_arm'],
    [2, 'left_torso'],
    [3, 'center_torso'],
    [4, 'right_torso'],
    [5, 'right_arm'],
    [6, 'head'],
  ])('High rolls one die: %i hits the %s', (die, location) => {
    expect(
      shoot(battleWith(), { call: 'high', dice: [...HIT, die] }).location,
    ).toBe(location);
  });

  it.each([
    [1, 'left_leg'],
    [2, 'left_leg'],
    [3, 'left_torso'],
    [4, 'right_torso'],
    [5, 'right_leg'],
    [6, 'right_leg'],
  ])('Low rolls one die: %i hits the %s', (die, location) => {
    expect(
      shoot(battleWith(), { call: 'low', dice: [...HIT, die] }).location,
    ).toBe(location);
  });

  /** Let the target turn its back on the attacker in the next turn. */
  const turnedAway = (battle: ICatalogBattle) => {
    const { session } = battle;
    do session.advancePhase();
    while (session.getSession().currentState.phase !== GamePhase.Movement);
    if (getActivePhaseUnitId(session.getSession()) === 'attacker')
      session.passActivation('attacker');
    const target = session.getSession().currentState.units.target;
    session.applyMovement(
      'target',
      target.position,
      ((target.facing + 3) % 6) as Facing,
      MovementType.Walk,
    );
    battle.nextWeaponPhase();
    return battle;
  };

  it.each([
    [undefined, 'rear', 'center_torso_rear'],
    ['left' as const, 'left', 'left_torso'],
    ['right' as const, 'right', 'right_torso'],
  ])('from behind, called %s strikes the %s', (call, arc, location) => {
    // A 7 is the center torso from behind and a side torso from a flank.
    const shot = shoot(turnedAway(battleWith()), {
      call,
      dice: [...HIT, 3, 4],
    });
    expect([shot.arc, shot.location]).toEqual([arc, location]);
  });

  it("leaves a 'Mech's front to a Left or Right called from dead ahead", () => {
    for (const call of ['left', 'right'] as const)
      expect(shoot(battleWith(), { call }).arc).toBe('front');
  });

  it.each([
    ['left' as const, 'right'],
    ['right' as const, 'left'],
  ])(
    'called %s from dead ahead strikes the %s side of a vehicle',
    (call, side) => {
      const shot = shoot(battleWith(TANK), { call, dice: [...HIT, 3, 4] });
      expect(shot.arc).toBe(side);
    },
  );

  it('offers a vehicle no High or Low', () => {
    expect(shoot(battleWith(TANK), { call: 'high' }).refused).toBe(true);
  });

  it('is refused with an aim', () => {
    const battle = catalogBattle(
      'battlemechs/4-clan-invasion/advanced/Argus AGS-4D',
      3,
      ATLAS,
      [CALLED_SHOTS],
    );
    const laser = battle.attacker.weapons.find(
      ({ name }) => name === 'ER Medium Laser',
    )!.id;
    const from = battle.session.getSession().events.length;
    battle.session.applyVolley('attacker', [
      {
        targetId: 'target',
        weaponIds: [laser],
        modesByWeaponId: {},
        aimedLocation: 'left_leg',
        calledShots: { [laser]: 'left' },
      },
    ]);
    const types = battle.session
      .getSession()
      .events.slice(from)
      .map(({ type }) => type);
    expect(types).toContain(GameEventType.AttackInvalid);
    expect(types).not.toContain(GameEventType.AttackDeclared);
  });

  it('is refused, and not offered, with the rule off', () => {
    const battle = battleWith(ATLAS, []);
    const { units } = battle.session.getSession().currentState;
    expect(callableShots([], units.target, false)).toEqual([]);
    expect(shoot(battle, { call: 'high' }).refused).toBe(true);
  });

  it('is not offered Low behind partial cover', () => {
    const { units } = battleWith().session.getSession().currentState;
    expect(callableShots([CALLED_SHOTS], units.target, true)).toEqual([
      'high',
      'left',
      'right',
    ]);
  });
});

it('changes nothing for an uncalled shot with the rule on or off', () => {
  const dice = [...HIT, 3, 4];
  expect(shoot(battleWith(ATLAS, []), { dice })).toEqual(
    shoot(battleWith(), { dice }),
  );
});

it('shows the number of each shot before it is fired', () => {
  const battle = battleWith();
  const [one, two] = lasers(battle);
  const laser = battle.attacker.weapons.find(({ id }) => id === one)!;
  const status = (id: string): IWeaponStatus => ({
    id,
    name: laser.name,
    location: 'left_arm',
    destroyed: false,
    firedThisTurn: false,
    heat: laser.heat,
    damage: laser.damage,
    ranges: weaponRangeProfile(laser),
  });
  const intent: IAttackIntentState = {
    focusedTargetId: 'target',
    composedTwist: null,
    assignments: [
      { weaponId: one, targetId: 'target' },
      { weaponId: two, targetId: 'target', aim: null, call: 'high' },
    ],
  };
  const { forecasts } = projectComposerAssignments(intent, {
    active: true,
    attackerId: 'attacker',
    unit: battle.session.getSession().currentState.units.attacker,
    weapons: [status(one), status(two)],
    session: battle.session.getSession(),
    grid: battle.session.getGrid(),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
  });
  battle.session.applyVolley('attacker', [
    {
      targetId: 'target',
      weaponIds: [one, two],
      modesByWeaponId: {},
      calledShots: { [two]: 'high' },
    },
  ]);
  const fired = battle.session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.AttackDeclared)
    .flatMap((e) => (e.payload as IAttackDeclaredPayload).weaponAttacks ?? [])
    .map(({ toHitNumber }) => toHitNumber!);
  expect(fired[1]).toBe(fired[0] + 3);
  expect([one, two].map((id) => forecasts.get(id)?.finalToHit)).toEqual(fired);
});

it('records the call in a form a saved battle replays', () => {
  const battle = battleWith();
  shoot(battle, { call: 'high' });
  const declared = battle.session
    .getSession()
    .events.find(({ type }) => type === GameEventType.AttackDeclared)!;
  const [{ parse }] = COMBAT_RANGED_BASELINE_SCHEMA_PACK.find(
    ({ eventType }) => eventType === GameEventType.AttackDeclared,
  )!.schemas;
  expect(parse(declared.payload)).toMatchObject({
    weaponAttacks: [{ calledShotDirection: 'high' }],
  });
});
