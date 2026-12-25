/**
 * MegaMek 48fcb2f64a1b, Compute.java:1317,1538-1548,1676-1686,1724-1875,
 * ComputeTerrainMods.java:379-382. The target is facing away so attacks
 * cannot accidentally inherit a direction from a neighbor.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameUnit, IGameSession, IGameEvent } from '@/types/gameplay';

import { extractWeapons } from '@/engine/adapters/CompendiumAdapter.weapons';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { selectPlannableWeapons } from '@/simulation/ai/AttackAIWeaponSelection';
import { toAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  GameEventType,
  GameSide,
  RangeBracket,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { deriveSharedCombatRangeHexes } from '@/utils/gameplay/combatProjection.shared';
import { combatProjectionStateInputs } from '@/utils/gameplay/combatProjection.state';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import {
  declareAttack,
  hydrateGameSessionFromEvents,
  resolveAllAttacks,
} from '@/utils/gameplay/gameSession';
import {
  makeInfantryUnit,
  SAMPLE_BA_INIT,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import blackWolf from '../../../../../public/data/units/battlearmor/Black Wolf Battle Armor [Heavy Mortar](Sqd4).json';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
  newEvents,
} from './attackSessionFixtures';
import {
  declaration,
  declaredBy,
  forecast,
  plan,
  simulate,
} from './rangedAttackAgreementFixtures';

const grid = makeGrid(8);
const hex = { q: 0, r: 0 };
const rifle = makeMediumLaser('inf-laser-rifle', {
  name: 'Laser Rifle',
  location: 'TROOPERS',
  heat: 0,
  shortRange: 1,
  mediumRange: 2,
  longRange: 3,
});
const autoRifle = { ...rifle, id: 'platoon-rifle-1', name: 'Auto-Rifle' };
const fieldGun = { ...rifle, id: 'field', location: 'FIELD_GUNS' };
const squadLaser = makeMediumLaser('suit-1');
const platoon = {
  unitType: UnitType.INFANTRY,
  infantryInit: { ...makeInfantryUnit(), primaryWeapon: 'Laser Rifle' },
};
const squad = {
  unitType: UnitType.BATTLE_ARMOR,
  battleArmorInit: SAMPLE_BA_INIT,
};

function battle(details: Partial<IGameUnit> = platoon) {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: hex,
        facing: Facing.South,
        details,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: hex,
        facing: Facing.Northwest,
      },
    ],
  });
}

function inputFor(session: IGameSession, weapons: readonly IWeapon[]) {
  return {
    session,
    attackerId: 'p1',
    targetId: 'e1',
    weaponIds: weapons.map((w) => w.id),
    weaponsByUnit: new Map([['p1', weapons]]),
    grid,
  };
}

function project(session: IGameSession, weapons: readonly IWeapon[]) {
  const input = inputFor(session, weapons);
  return projectCommittedAttack({
    input,
    weaponAttacks: buildWeaponAttacks(input.weaponIds, weapons),
    targetHex: hex,
  });
}

function planned(session: IGameSession, weapons: readonly IWeapon[]) {
  const { p1, e1 } = session.currentState.units;
  return selectPlannableWeapons(
    toAIUnitState(p1, weapons),
    toAIUnitState(e1, []),
    { grid },
  ).map((w) => w.id);
}

function outcomes(events: readonly IGameEvent[]) {
  return events
    .filter((e) => e.type === GameEventType.AttackResolved)
    .map((e) => e.payload);
}

// Actual Java range, special penalties and heavy burst from the damage cap.
// InfantryArchaicDaggerWeapon, InfantryRifleFederatedBarrettM42BWeapon,
// InfantrySupportLaserWeapon and InfantrySupportGrenadeLauncherWeapon.
it.each([
  ['blade-dagger-knife-bayonet-registry', 'Blade (Dagger/Knife/Bayonet)', 5],
  ['infantryfederatedbarrettm42b-registry', 'Barrett M42B', 1],
  ['auto-pistol-registry', 'Auto-Pistol', 4],
  ['support-laser-registry', 'Support Laser', 2],
  ['grenade-launcher-registry', 'Grenade Launcher', 1],
  ['infantrylrm-registry', 'LRM Launcher (Corean Farshot)', 3],
  // Editor options are the same weapons, so they get the same numbers.
  ['inf-support-laser', 'Support Laser', 2],
  ['inf-lrm5', 'LRM Launcher', 3],
] as const)(
  'prices the individual point-blank flags for %s',
  (id, name, expected) => {
    const weapon = { ...rifle, id, name };
    const session = battle();
    expect(project(session, [weapon])?.toHitNumber).toBe(expected);
    expect(forecast(session, weapon)).toBe(expected);
  },
);

describe.each([
  { kind: 'platoon laser', details: platoon, weapon: rifle, expected: 2 },
  {
    kind: 'platoon ballistic',
    details: {
      ...platoon,
      infantryInit: { ...platoon.infantryInit, primaryWeapon: 'Auto-Rifle' },
    },
    weapon: autoRifle,
    expected: 2,
  },
  { kind: 'squad', details: squad, weapon: squadLaser, expected: 4 },
  {
    kind: 'squad with minimum range',
    details: squad,
    weapon: { ...squadLaser, minRange: 2 },
    expected: 7,
  },
])('$kind sharing a hex', ({ details, weapon, expected }) => {
  it('projects the eligible mount and the same forecast as the bot', () => {
    const session = battle(details);
    expect(project(session, [weapon])).toMatchObject({
      attackable: true,
      firingArc: 'front',
      inArc: true,
      toHitNumber: expected,
      validTargetUnitIds: ['e1'],
      weaponIdsAvailable: [weapon.id],
      weaponRangeOptions: [
        {
          weaponId: weapon.id,
          available: true,
          inArc: true,
          toHitNumber: expected,
        },
      ],
    });
    expect(planned(session, [weapon])).toEqual([weapon.id]);
    expect(forecast(session, weapon)).toBe(expected);
  });
  it.each(['interactive', 'gridless', 'complete', 'runner'] as const)(
    'declares the same target number in %s',
    (path) => {
      const shot = declaredBy(path, battle(details), weapon);
      expect(shot.weapons).toEqual([weapon.id]);
      expect(shot.toHitNumber).toBe(expected);
    },
  );
  it('resolves a saved declaration and a simulated hit once using the front table', () => {
    const session = battle(details);
    const input = inputFor(session, [weapon]);
    const live = applyInteractiveSessionAttack(input);
    const declared = hydrateGameSessionFromEvents(session.id, live.events);
    const die = jest.fn(() => 4);
    const resolved = resolveAllAttacks(
      declared,
      () => roll2d6(die),
      input.weaponsByUnit,
      grid,
    );
    const runner = simulate(session, weapon, plan(weapon), 4);
    for (const events of [newEvents(declared, resolved), runner.events]) {
      expect(outcomes(events)).toMatchObject([
        {
          weaponId: weapon.id,
          attackerArc: 'front',
          hit: true,
          toHitNumber: expected,
        },
      ]);
      expect(
        events.filter((e) => e.type === GameEventType.DamageApplied),
      ).toHaveLength(1);
      expect(events.some((e) => e.type === GameEventType.AmmoConsumed)).toBe(
        false,
      );
    }
    expect(die.mock.calls).toHaveLength(runner.d6Roller.mock.calls.length);
    expect(resolveAllAttacks(resolved).events).toHaveLength(
      resolved.events.length,
    );
  });
});

it.each([
  { kind: 'Mech', details: {}, weapon: rifle },
  {
    kind: 'field gun with a personal weapon name',
    details: platoon,
    weapon: fieldGun,
  },
  {
    kind: 'ordinary vehicle-scale mount',
    details: platoon,
    weapon: squadLaser,
  },
  {
    kind: 'unidentified',
    details: platoon,
    weapon: { ...rifle, id: 'unknown', name: 'Unknown' },
  },
  {
    kind: 'man-portable TAG',
    details: platoon,
    weapon: { ...rifle, id: 'infantrytag', name: 'TAG (Light, Man-Portable)' },
  },
])('rejects $kind before any draw', ({ details, weapon }) => {
  const session = battle(details);
  expect(planned(session, [weapon])).toEqual([]);
  expect(project(session, [weapon])?.attackInvalidReason).toBe('SameHex');
  const result = applyInteractiveSessionAttack(inputFor(session, [weapon]));
  const runner = simulate(session, weapon);
  for (const events of [newEvents(session, result), runner.events]) {
    expect(events).toMatchObject([
      { type: GameEventType.AttackInvalid, payload: { reason: 'SameHex' } },
    ]);
  }
  expect(runner.d6Roller).not.toHaveBeenCalled();
});

it.each([
  ['support-laser-registry', 'Support Laser'],
  ['blade-dagger-knife-bayonet-registry', 'Blade (Dagger/Knife/Bayonet)'],
] as const)(
  'applies the recorded secondary %s even when firing only the primary',
  (secondaryWeaponId, secondaryWeapon) => {
    const session = battle({
      ...platoon,
      infantryInit: {
        ...platoon.infantryInit,
        secondaryWeapon,
        secondaryWeaponId,
        secondaryWeaponCount: 1,
      },
    });
    expect(project(session, [rifle])).toMatchObject({
      toHitNumber: 3,
      weaponRangeOptions: [{ toHitNumber: 3 }],
    });
    expect(forecast(session, rifle)).toBe(3);
    for (const path of [
      'interactive',
      'gridless',
      'complete',
      'runner',
    ] as const) {
      expect(declaredBy(path, session, rifle).toHitNumber).toBe(3);
    }
  },
);

it('does not count encumbrance twice or apply a secondary burst bonus', () => {
  const secondaryWeaponId = 'machine-gun-portable-registry';
  const session = battle({
    ...platoon,
    infantryInit: {
      ...platoon.infantryInit,
      secondaryWeapon: 'Machine Gun (Portable)',
      secondaryWeaponId,
      secondaryWeaponCount: 1,
    },
  });
  expect(forecast(session, rifle)).toBe(3);
  expect(
    forecast(session, {
      ...rifle,
      id: 'support-laser-registry',
      name: 'Support Laser',
    }),
  ).toBe(2);
});

it('refreshes the cached tactical prediction when the recorded loadout changes', () => {
  const initial = battle();
  const support = battle({
    ...platoon,
    infantryInit: {
      ...platoon.infantryInit,
      secondaryWeapon: 'Support Laser',
      secondaryWeaponCount: 1,
    },
  });
  const units = initial.currentState.units;
  const tokens = initial.units.map((unit) =>
    unitStateToToken(unit.id, units[unit.id], unit, {
      isValidTarget: unit.id === 'e1',
    }),
  );
  const weapons = [
    {
      ...rifle,
      location: 'TROOPERS',
      ranges: { short: 1, medium: 2, long: 3 },
      firedThisTurn: false,
    },
  ];
  const projection = (session: IGameSession) =>
    deriveSharedCombatRangeHexes({
      attacker: tokens[0],
      tokens,
      hexes: [hex],
      grid,
      weapons,
      ...combatProjectionStateInputs(initial.currentState, session.events),
    })[0].toHitNumber;
  expect([initial, support, initial].map(projection)).toEqual([2, 3, 2]);
});

it('keeps a field piece out of an otherwise legal shared-hex volley', () => {
  const session = battle();
  const weapons = [fieldGun, rifle];
  expect(planned(session, weapons)).toEqual([rifle.id]);
  expect(project(session, weapons)).toMatchObject({
    weaponIdsAvailable: [rifle.id],
    weaponRangeOptions: [{ available: false }, { available: true }],
  });
  const live = applyInteractiveSessionAttack(inputFor(session, weapons));
  expect(
    newEvents(session, live).find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload,
  ).toMatchObject({ weapons: [rifle.id] });
});

it('rechecks field-gun locations without trusting just the recorded display name', () => {
  const session = battle();
  const roster = [fieldGun];
  const attack = declareAttack(
    session,
    'p1',
    'e1',
    buildWeaponAttacks([fieldGun.id], roster),
    0,
    RangeBracket.Short,
  );
  const roll = jest.fn(() => roll2d6(() => 4));
  const resolved = resolveAllAttacks(
    attack,
    roll,
    new Map([['p1', roster]]),
    grid,
  );
  expect(newEvents(session, resolved)).toContainEqual(
    expect.objectContaining({
      type: GameEventType.AttackInvalid,
      payload: expect.objectContaining({ reason: 'SameHex' }),
    }),
  );
  expect(roll).not.toHaveBeenCalled();
});

it.each([
  ['Auto-Rifle', 1],
  ['unrelated', 0],
] as const)(
  'respects explicit %s bins without requiring a field piece bin for personal fire',
  (weaponType, spent) => {
    const session = battle({
      ...platoon,
      ammoConstruction: [
        {
          weaponType,
          binId: 'bin',
          location: 'TROOPERS',
          maxRounds: 1,
          damagePerRound: 1,
          isExplosive: false,
        },
      ],
    });
    const input = inputFor(session, [autoRifle]);
    const declared = applyInteractiveSessionAttack(input);
    const live = resolveAllAttacks(
      declared,
      () => roll2d6(() => 4),
      input.weaponsByUnit,
      grid,
    );
    const runner = simulate(session, autoRifle, plan(autoRifle), 4);
    for (const result of [live.currentState, runner.state]) {
      expect(result.units.p1.ammoState?.bin.remainingRounds).toBe(1 - spent);
    }
    expect(outcomes(newEvents(session, live))).toHaveLength(1);
    expect(outcomes(runner.events)).toHaveLength(1);
    expect(planned(session, [autoRifle])).toEqual([autoRifle.id]);
  },
);

it('rejects a field piece when only the unit knows its location', () => {
  const weapon = { ...fieldGun, location: undefined };
  const session = battle({
    ...platoon,
    weaponLocationById: { [weapon.id]: 'FIELD_GUNS' },
  });
  expect(planned(session, [weapon])).toEqual([]);
  const runner = simulate(session, weapon);
  expect(runner.d6Roller).not.toHaveBeenCalled();
  const input = inputFor(session, [weapon]);
  for (const board of [grid, undefined]) {
    const live = applyInteractiveSessionAttack({ ...input, grid: board });
    expect(newEvents(session, live)).toMatchObject([
      { type: GameEventType.AttackInvalid, payload: { reason: 'SameHex' } },
    ]);
  }
  expect(project(session, [weapon])?.attackInvalidReason).toBe('SameHex');
});

it('preserves explicit empty bins through live planning, display and resolution', () => {
  const session = battle({
    ...platoon,
    ammoConstruction: [
      {
        weaponType: autoRifle.name,
        binId: 'empty',
        location: 'TROOPERS',
        maxRounds: 0,
        damagePerRound: 1,
        isExplosive: false,
      },
    ],
  });
  const input = inputFor(session, [autoRifle]);
  expect(planned(session, [autoRifle])).toEqual([]);
  const runner = simulate(session, autoRifle);
  const roll = jest.fn(() => roll2d6(() => 4));
  const live = resolveAllAttacks(
    applyInteractiveSessionAttack(input),
    roll,
    input.weaponsByUnit,
    grid,
  );
  for (const events of [runner.events, newEvents(session, live)]) {
    expect(events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.AttackInvalid,
        payload: expect.objectContaining({ reason: 'OutOfAmmo' }),
      }),
    );
    expect(outcomes(events)).toHaveLength(0);
  }
  expect(roll).not.toHaveBeenCalled();
  expect(runner.d6Roller).not.toHaveBeenCalled();
  expect(project(session, [autoRifle])?.weaponIdsAvailable).toEqual([]);
  expect(
    newEvents(session, live).some(
      (e) => e.type === GameEventType.AttackDeclared,
    ),
  ).toBe(false);
});

// Compute.java:1317,1672-1686. CLBAMortarHeavy.java:60,75 is not
// InfantryWeapon, even though its display name matches Mortar (Heavy).
it('charges an adapted Black Wolf its minimum range instead of a platoon discount', () => {
  const equipment = blackWolf.equipment.filter(
    (m) => m.id === 'clbaheavymortar',
  );
  const [mortar] = extractWeapons(equipment, 'p1', blackWolf);
  expect(mortar).toMatchObject({ name: 'Mortar (Heavy)', minRange: 2 });
  const session = battle({
    ...squad,
    ammoConstruction: [
      {
        binId: 'mortar',
        weaponType: mortar.ammoWeaponType!,
        location: 'LEFT_ARM',
        maxRounds: 3,
        damagePerRound: 1,
        isExplosive: false,
      },
    ],
  });
  // The minimum range, and +3 for a mortar on direct fire.
  expect(project(session, [mortar])?.toHitNumber).toBe(10);
  expect(forecast(session, mortar)).toBe(10);
  for (const path of [
    'interactive',
    'gridless',
    'complete',
    'runner',
  ] as const) {
    expect(declaredBy(path, session, mortar).toHitNumber).toBe(10);
  }
});

it.each(['Machine Gun', 'Flamer', 'Support PPC'])(
  'does not assign the platoon range table to a suit mount named %s',
  (name) => {
    const weapon = { ...squadLaser, name };
    expect(forecast(battle(squad), weapon)).toBe(4);
  },
);

it.each([false, true])(
  'retains each personal weapon’s modifiers in a gridless volley (reversed %s)',
  (reverse) => {
    const dagger = {
      ...rifle,
      id: 'blade-dagger-knife-bayonet-registry',
      name: 'Blade (Dagger/Knife/Bayonet)',
    };
    const weapons = reverse ? [dagger, rifle] : [rifle, dagger];
    const session = battle();
    const live = applyInteractiveSessionAttack({
      ...inputFor(session, weapons),
      grid: undefined,
    });
    const shot = declaration(newEvents(session, live));
    expect(
      shot.weaponAttacks?.map((w) => w.toHitNumber ?? shot.toHitNumber),
    ).toEqual(reverse ? [5, 2] : [2, 5]);
  },
);

it('does not turn the attacker itself into a target', () => {
  const session = battle();
  const result = applyInteractiveSessionAttack({
    ...inputFor(session, [rifle]),
    targetId: 'p1',
  });
  expect(newEvents(session, result)).toMatchObject([
    { type: GameEventType.AttackInvalid, payload: { reason: 'InvalidTarget' } },
  ]);
});
