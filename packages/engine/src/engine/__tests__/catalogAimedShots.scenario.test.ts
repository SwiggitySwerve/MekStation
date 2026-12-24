/**
 * Aimed shots in a player's battle (Total Warfare p. 143, MegaMek
 * 48fcb2f64a1b): Compute.java:1272-1290 and 7333-7441,
 * ComputeAttackerToHitMods.java:310-346, Mek.java:2787-2795.
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IAttackIntentState,
  IDamageAppliedPayload,
  IGameEvent,
  IWeaponStatus,
} from '@/types/gameplay';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { aimableLocations } from '@/utils/gameplay/aimedShots';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { weaponRangeProfile } from '@/utils/gameplay/range';

import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';

const MEKS = 'battlemechs';
/** Targeting computer, two ER medium lasers, a Rotary AC/5 and an LRM 10. */
const ARGUS = `${MEKS}/4-clan-invasion/advanced/Argus AGS-4D`;
/** No targeting computer. */
const ATLAS = `${MEKS}/2-star-league/standard/Atlas AS7-D`;
/** Armor a medium laser can get through. */
const LIGHT = '1-age-of-war/standard/Stinger STG-3R';

const stateOf = ({ session }: ICatalogBattle, id = 'attacker') =>
  session.getSession().currentState.units[id];

function shutDownTarget(battle: ICatalogBattle): ICatalogBattle {
  do battle.session.advancePhase();
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement);
  if (getActivePhaseUnitId(battle.session.getSession()) === 'attacker')
    battle.session.passActivation('attacker');
  battle.session.giveUnitOrder('target', 'shut-down');
  battle.nextWeaponPhase();
  expect(stateOf(battle, 'target').shutdown).toBe(true);
  return battle;
}

function weaponNamed({ attacker }: ICatalogBattle, name: string) {
  const weapon = attacker.weapons.find((w) => w.name === name);
  if (!weapon) throw new Error(`No ${name}`);
  return weapon;
}

interface IShot {
  readonly aim?: AimedLocation;
  readonly mode?: WeaponFireMode;
  readonly dice?: readonly number[];
}

function fire(
  battle: ICatalogBattle,
  weapon: string,
  { aim, mode, dice = [] }: IShot = {},
) {
  const { id } = weaponNamed(battle, weapon);
  const from = battle.session.getSession().events.length;
  battle.session.applyVolley('attacker', [
    {
      targetId: 'target',
      weaponIds: [id],
      modesByWeaponId: mode ? { [id]: mode } : {},
      aimedLocation: aim,
    },
  ]);
  battle.load(dice);
  battle.session.advancePhase();
  const events = battle.session.getSession().events.slice(from);
  const payloads = <T>(type: GameEventType) =>
    events
      .filter((e: IGameEvent) => e.type === type)
      .map((e) => e.payload as T);
  const [declared] = payloads<IAttackDeclaredPayload>(
    GameEventType.AttackDeclared,
  );
  const shot = declared.weaponAttacks![0];
  return {
    aimedLocation: shot.aimedLocation,
    toHit: shot.toHitNumber ?? declared.toHitNumber,
    modifiers: Object.fromEntries(
      (shot.modifiers ?? declared.modifiers).map((m) => [m.name, m.value]),
    ),
    hits: payloads<IAttackResolvedPayload>(GameEventType.AttackResolved).map(
      ({ location }) => location,
    ),
    damaged: payloads<IDamageAppliedPayload>(GameEventType.DamageApplied).map(
      ({ location }) => location,
    ),
  };
}

const immobile = (unit = ATLAS, setting?: ICatalogBattleSetting) =>
  shutDownTarget(catalogBattle(unit, 3, ATLAS, [], setting));

const HIT = [6, 6];

describe('a shot aimed at an immobile target', () => {
  it.each([
    [6, [3, 3]],
    [8, [4, 4]],
  ])('hits the location on an aim roll of %i', (_roll, aimRoll) => {
    const { damaged, aimedLocation } = fire(immobile(), 'Medium Laser', {
      aim: 'left_leg',
      dice: [...HIT, ...aimRoll],
    });
    expect(aimedLocation).toBe('left_leg');
    expect(damaged).toEqual(['left_leg']);
  });

  it.each([
    [5, [2, 3]],
    [9, [4, 5]],
  ])('rolls an ordinary location after an aim roll of %i', (_roll, aimRoll) => {
    const { damaged } = fire(immobile(), 'Medium Laser', {
      aim: 'left_leg',
      dice: [...HIT, ...aimRoll, 5, 5],
    });
    expect(damaged).toEqual(['left_arm']);
  });

  it('costs nothing, but the head takes +3 instead of -4', () => {
    const plain = fire(immobile(), 'Medium Laser');
    const torso = fire(immobile(), 'Medium Laser', { aim: 'center_torso' });
    const head = fire(immobile(), 'Medium Laser', { aim: 'head' });

    expect(plain.modifiers['Target Immobile']).toBe(-4);
    expect(torso.toHit).toBe(plain.toHit);
    expect(head.toHit).toBe(plain.toHit + 7);
    expect(head.modifiers).toMatchObject({ 'Aimed at Head': 3 });
    expect(head.modifiers).not.toHaveProperty('Target Immobile');
  });

  it('keeps the -1 of a targeting computer', () => {
    const { modifiers } = fire(immobile(ARGUS), 'ER Medium Laser', {
      aim: 'center_torso',
    });
    expect(modifiers).toMatchObject({
      'Target Immobile': -4,
      'Targeting Computer': -1,
    });
    expect(modifiers).not.toHaveProperty('Aimed Shot');
  });

  it('is not made by missiles or by more than one shot', () => {
    expect(
      fire(immobile(), 'LRM 20', { aim: 'head' }).aimedLocation,
    ).toBeUndefined();
    expect(
      fire(immobile(ARGUS), 'Rotary AC/5', { aim: 'head', mode: 'Burst2' })
        .aimedLocation,
    ).toBeUndefined();
    expect(
      fire(immobile(ARGUS), 'Rotary AC/5', { aim: 'left_arm' }).aimedLocation,
    ).toBe('left_arm');
  });
});

describe('a shot aimed with a targeting computer', () => {
  const moving = (setting?: ICatalogBattleSetting, unit = ARGUS) =>
    catalogBattle(unit, 3, ATLAS, [], setting);

  it('takes +3 instead of -1 and hits the location', () => {
    const plain = fire(moving(), 'ER Medium Laser');
    const aimed = fire(moving(), 'ER Medium Laser', {
      aim: 'right_arm',
      dice: [...HIT, 3, 4],
    });
    expect(plain.modifiers['Targeting Computer']).toBe(-1);
    expect(aimed.toHit).toBe(plain.toHit + 4);
    expect(aimed.modifiers).toMatchObject({ 'Aimed Shot': 3 });
    expect(aimed.damaged).toEqual(['right_arm']);
  });

  it('cannot aim at the head, nor without a computer', () => {
    expect(
      fire(moving(), 'ER Medium Laser', { aim: 'head' }).aimedLocation,
    ).toBeUndefined();
    expect(
      fire(moving({}, ATLAS), 'Medium Laser', { aim: 'left_leg' })
        .aimedLocation,
    ).toBeUndefined();
  });

  it('takes 2 more by enhanced imaging alone, and 1 less with both', () => {
    const setting = { attackerPilot: { abilities: ['ei_implant'] } };
    const alone = fire(moving(setting, ATLAS), 'Medium Laser', {
      aim: 'left_leg',
    });
    const both = fire(moving(setting), 'ER Medium Laser', { aim: 'left_leg' });
    expect(alone.modifiers).toMatchObject({
      'Aimed Shot': 3,
      'Enhanced Imaging Aim': 2,
    });
    expect(both.modifiers).toMatchObject({
      'Aimed Shot': 3,
      'Neural Interface Aim': -1,
    });
  });
});

it('offers pulse lasers and clusters to neither, and no lost location', () => {
  const battle = catalogBattle(ARGUS, 3);
  const unit = stateOf(battle);
  const target = stateOf(battle, 'target');
  const offered = (name: string, mode?: string, at = target) =>
    aimableLocations(unit, at, { id: name, name, mode });

  expect(offered('ER Medium Laser')).toHaveLength(7);
  expect(offered('Medium Pulse Laser')).toEqual([]);
  expect(offered('Medium Laser', 'Pulse')).toEqual([]);
  expect(offered('LB 10-X AC', 'Cluster')).toEqual([]);
  expect(offered('LB 10-X AC', 'Direct')).toHaveLength(7);
  expect(offered('Gauss Rifle')).toHaveLength(7);
  const down = { ...target, shutdown: true, destroyedLocations: ['left_arm'] };
  expect(offered('Medium Pulse Laser', undefined, down)).toHaveLength(7);
  expect(offered('Medium Pulse Laser', undefined, down)).not.toContain(
    'left_arm',
  );
  for (const name of ['SRM 6', 'Streak SRM 4', 'Narc Missile Beacon', 'HAG/20'])
    expect(offered(name, undefined, down)).toEqual([]);
});

it('shows the number of the aimed shot before it is fired', () => {
  const battle = catalogBattle(ARGUS, 3);
  const laser = weaponNamed(battle, 'ER Medium Laser');
  const status: IWeaponStatus = {
    id: laser.id,
    name: laser.name,
    location: 'left_arm',
    destroyed: false,
    firedThisTurn: false,
    heat: laser.heat,
    damage: laser.damage,
    ranges: weaponRangeProfile(laser),
  };
  const intent: IAttackIntentState = {
    focusedTargetId: 'target',
    composedTwist: null,
    assignments: [{ weaponId: laser.id, targetId: 'target' }],
    aimedLocations: { target: 'left_leg' },
  };
  const shown = projectComposerAssignments(intent, {
    active: true,
    attackerId: 'attacker',
    unit: stateOf(battle),
    weapons: [status],
    session: battle.session.getSession(),
    grid: battle.session.getGrid(),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
  }).forecasts.get(laser.id)?.finalToHit;
  expect(shown).toBe(
    fire(battle, 'ER Medium Laser', { aim: 'left_leg' }).toHit,
  );
});

it('the computer aims at the weakest location of an immobile target', () => {
  const aims = (battle: ICatalogBattle) => {
    battle.session.runAITurn(GameSide.Opponent);
    const from = battle.session.getSession().events.length;
    battle.session.runAITurn(GameSide.Player);
    return battle.session
      .getSession()
      .events.slice(from)
      .filter(({ type }) => type === GameEventType.AttackDeclared)
      .flatMap((e) => (e.payload as IAttackDeclaredPayload).weaponAttacks ?? [])
      .flatMap(({ aimedLocation }) => aimedLocation ?? []);
  };
  // An Atlas has its AC/20 in the right torso and thinnest armor in the torsos.
  expect(new Set(aims(immobile()))).toEqual(new Set(['right_torso']));
  expect(aims(catalogBattle(ATLAS, 3, ATLAS))).toEqual([]);
});

it('the computer aims by targeting computer at thin armor', () => {
  const battle = catalogBattle(ARGUS, 3, `${MEKS}/${LIGHT}`, [], {
    attackerPilot: { gunnery: 2 },
  });
  battle.nextWeaponPhase();
  const from = battle.session.getSession().events.length;
  battle.session.runAITurn(GameSide.Player);
  const [declared] = battle.session
    .getSession()
    .events.slice(from)
    .filter(({ type }) => type === GameEventType.AttackDeclared)
    .map((e) => e.payload as IAttackDeclaredPayload);
  expect(
    declared.weaponAttacks!.flatMap(({ aimedLocation }) => aimedLocation ?? []),
  ).toEqual(['right_leg', 'right_leg']);
});

it('the computer does not aim through partial cover', () => {
  const { q, r } = stateOf(immobile(), 'target').position;
  const behindAHill = immobile(ATLAS, { hills: [{ q, r: r + 1 }] });
  const from = behindAHill.session.getSession().events.length;
  behindAHill.session.runAITurn(GameSide.Opponent);
  behindAHill.session.runAITurn(GameSide.Player);
  const declared = behindAHill.session
    .getSession()
    .events.slice(from)
    .filter(({ type }) => type === GameEventType.AttackDeclared)
    .flatMap((e) => (e.payload as IAttackDeclaredPayload).weaponAttacks ?? []);
  expect(declared.length).toBeGreaterThan(0);
  expect(declared.filter(({ aimedLocation }) => aimedLocation)).toEqual([]);
});

describe('a shot aimed at a vehicle', () => {
  const TANK = 'vehicles/Ajax Assault Tank Prime';
  const VTOL = 'vehicles/Aeron Strike VTOL';
  const SUPERHEAVY = 'vehicles/Devastator II Superheavy Tank';
  const facing = (target = TANK) => catalogBattle(ARGUS, 3, target);
  /** `turn` is how far the target faces away from the attacker, clockwise. */
  const offered = (battle: ICatalogBattle, turn = 0) => {
    const target = stateOf(battle, 'target');
    return aimableLocations(
      stateOf(battle),
      { ...target, facing: (target.facing + turn) % 6 },
      { id: 'ER Medium Laser', name: 'ER Medium Laser' },
    );
  };

  it("offers the vehicle's own locations", () => {
    const sides = ['front', 'left_side', 'right_side'];
    expect(offered(facing())).toEqual([...sides, 'turret']);
    expect(offered(facing(VTOL))).toEqual([...sides, 'rotor']);
    // Six armor sides, seen from the front: every one but the rear.
    expect(offered(facing(SUPERHEAVY)).slice(0, 5)).toEqual([
      'front',
      'front_left',
      'front_right',
      'rear_left',
      'rear_right',
    ]);
  });

  it.each([
    ['front', 0, ['front', 'left_side', 'right_side']],
    ['left', 2, ['front', 'left_side', 'rear']],
    ['rear', 3, ['left_side', 'right_side', 'rear']],
    ['right', 4, ['front', 'right_side', 'rear']],
  ])(
    'leaves out the side facing away from a shot from the %s',
    (_from, turn, sides) => {
      expect(offered(facing(), turn)).toEqual([...sides, 'turret']);
      expect(offered(facing(VTOL), turn)).toEqual([...sides, 'rotor']);
    },
  );

  it('refuses an order that aims at the far side', () => {
    expect(
      fire(facing(), 'ER Medium Laser', { aim: 'rear' }).aimedLocation,
    ).toBeUndefined();
  });

  it('hits the location on an aim roll of 6 to 8', () => {
    const { damaged, aimedLocation } = fire(facing(), 'ER Medium Laser', {
      aim: 'turret',
      dice: [...HIT, 3, 4],
    });
    expect(aimedLocation).toBe('turret');
    expect(damaged).toEqual(['Turret']);
  });

  it('rolls an ordinary location after any other aim roll', () => {
    const plain = fire(facing(), 'ER Medium Laser', { dice: [...HIT, 3, 4] });
    const missed = fire(facing(), 'ER Medium Laser', {
      aim: 'turret',
      dice: [...HIT, 2, 3, 3, 4],
    });
    expect(missed.damaged).toEqual(plain.damaged);
    expect(missed.damaged).not.toContain('Turret');
  });

  it('is offered no location of a Mek, and a Mek none of a vehicle', () => {
    expect(
      fire(facing(), 'ER Medium Laser', { aim: 'left_leg' }).aimedLocation,
    ).toBeUndefined();
    expect(
      fire(catalogBattle(ARGUS, 3), 'ER Medium Laser', { aim: 'turret' })
        .aimedLocation,
    ).toBeUndefined();
  });
});

it('lets each weapon at one target have its own aim', () => {
  const battle = catalogBattle(ARGUS, 3);
  const [one, two] = battle.attacker.weapons
    .filter(({ name }) => name === 'ER Medium Laser')
    .map(({ id }) => id);
  battle.session.applyVolley('attacker', [
    {
      targetId: 'target',
      weaponIds: [one, two],
      modesByWeaponId: {},
      aimedLocation: 'left_arm',
      aimedLocationsByWeaponId: { [two]: 'right_leg' },
    },
  ]);
  const aims = battle.session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.AttackDeclared)
    .flatMap((e) => (e.payload as IAttackDeclaredPayload).weaponAttacks ?? [])
    .map(({ weaponId, aimedLocation }) => [weaponId, aimedLocation]);
  expect(aims).toEqual([
    [one, 'left_arm'],
    [two, 'right_leg'],
  ]);
});

it('counts each weapon at its own aim, before and after firing', () => {
  const battle = immobile(ARGUS);
  const [one, two] = battle.attacker.weapons
    .filter(({ name }) => name === 'ER Medium Laser')
    .map(({ id }) => id);
  const laser = weaponNamed(battle, 'ER Medium Laser');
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
  const { forecasts } = projectComposerAssignments(
    {
      focusedTargetId: 'target',
      composedTwist: null,
      assignments: [
        { weaponId: one, targetId: 'target' },
        { weaponId: two, targetId: 'target', aim: 'head' },
      ],
      aimedLocations: { target: 'left_leg' },
    },
    {
      active: true,
      attackerId: 'attacker',
      unit: stateOf(battle),
      weapons: [status(one), status(two)],
      session: battle.session.getSession(),
      grid: battle.session.getGrid(),
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
  battle.session.applyVolley('attacker', [
    {
      targetId: 'target',
      weaponIds: [one, two],
      modesByWeaponId: {},
      aimedLocationsByWeaponId: { [one]: 'left_leg', [two]: 'head' },
    },
  ]);
  const [torso, head] = battle.session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.AttackDeclared)
    .flatMap((e) => (e.payload as IAttackDeclaredPayload).weaponAttacks ?? [])
    .map(({ toHitNumber }) => toHitNumber!);
  expect(head).toBe(torso + 7);
  expect([one, two].map((id) => forecasts.get(id)?.finalToHit)).toEqual([
    torso,
    head,
  ]);
});
