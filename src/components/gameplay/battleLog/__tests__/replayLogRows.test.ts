import { mountKey } from '@/lib/battle-session/battleWeaponNames';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';
import { SHAKE_OFF_SWARM_REASON } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { FIRE_CHECK_REASON } from '@/utils/gameplay/unitsInFire';

import { openingSign } from '../BattleLogWords';
import { replayLog } from '../replayLogRows';

const T = GameEventType;
const event = (id: number, type: GameEventType, payload: unknown) =>
  ({
    id: `e${id}`,
    gameId: 'g',
    sequence: id,
    timestamp: '',
    turn: Math.ceil(id / 60),
    phase: GamePhase.WeaponAttack,
    type,
    payload,
  }) as IGameEvent;
const opening = event(0, T.GameCreated, {
  units: [
    { id: 'p1', name: 'Atlas AS7-D', side: GameSide.Player },
    { id: 'o1', name: 'Locust LCT-1V', side: GameSide.Opponent },
  ],
});
const declared = {
  attackerId: 'p1',
  targetId: 'o1',
  weapons: ['m'],
  toHitNumber: 7,
  modifiers: [],
  weaponAttacks: [{ weaponId: 'm', weaponName: 'LRM 10' }],
};
const shot = {
  attackerId: 'p1',
  targetId: 'o1',
  weaponId: 'm',
  roll: 9,
  toHitNumber: 7,
  hit: true,
};
const hit = (damage: number, location: string) => ({
  unitId: 'o1',
  damage,
  location,
  armorRemaining: 5,
  structureRemaining: 5,
  locationDestroyed: false,
});
const rows = (
  events: readonly IGameEvent[],
  weapons?: Record<string, string>,
) =>
  replayLog(events, {}, weapons)
    .flatMap((turn) => turn.rows)
    .slice(1)
    .map(({ text, result }) => [text, result].filter(Boolean).join(': '));

it('puts a cluster volley and all its damage on one row', () => {
  const groups = [hit(5, 'left_arm'), hit(4, 'right_torso')];
  const events = [
    opening,
    event(1, T.AttackDeclared, declared),
    event(2, T.AttackResolved, { ...shot, damage: 9, hitGroups: groups }),
    ...groups.map((payload, i) => event(3 + i, T.DamageApplied, payload)),
  ];
  expect(rows(events)).toEqual(['LRM 10: 5 LA, 4 RT']);
  // A second equal hit was not part of the volley.
  events.push(event(5, T.DamageApplied, groups[0]));
  expect(rows(events)).toEqual(['LRM 10: 5 LA, 4 RT', 'Damaged: 5 LA']);
});

it('says that hard flying took structure, and names no place', () => {
  const strained = {
    unitId: 'o1',
    location: 'StructuralIntegrity',
    damage: 1,
    armorRemaining: 0,
    structureRemaining: 4,
    locationDestroyed: false,
  };
  expect(rows([opening, event(1, T.DamageApplied, strained)])).toEqual([
    'Structure damaged: 4 structural integrity left',
  ]);
});

it('tells a hit on an enemy not known exactly without what is left of it', () => {
  // A hidden battle leaves out the armor and structure left.
  const shown = (damage: number, location: string, locationDestroyed = false) =>
    event(1, T.DamageApplied, {
      unitId: 'o1',
      damage,
      location,
      locationDestroyed,
    });
  expect(rows([opening, shown(5, 'left_arm')])).toEqual(['Damaged: 5 LA']);
  expect(rows([opening, shown(5, 'left_arm', true)])).toEqual([
    'LA destroyed: 5 LA',
  ]);
  expect(rows([opening, shown(3, 'platoon')])).toEqual([
    'Platoon loses 3 troopers',
  ]);
  expect(rows([opening, shown(2, 'trooper_1')])).toEqual([
    'Trooper 1 damaged: 2 damage',
  ]);
});

it('tells what the game master showed in one short row with the eye', () => {
  const revealed = (id: number, payload: object) =>
    event(id, T.UnitRevealed, { unitId: 'o1', ...payload });
  const log = replayLog([
    opening,
    revealed(1, { detail: 'contact' }),
    revealed(2, { detail: 'identified' }),
    revealed(3, { detail: 'exact', toSide: GameSide.Player }),
  ]).flatMap((turn) => turn.rows);
  expect(
    log.slice(1).map(({ actor, text, result }) => [actor?.name, text, result]),
  ).toEqual([
    ['Locust', 'Shown (GM)', 'Position'],
    ['Locust', 'Shown (GM)', 'Rough Condition'],
    ['Locust', 'Shown (GM) to Player', 'Everything'],
  ]);
  expect(openingSign(log[1].text)?.icon).toBe('eye');
});

it('tells what a side found itself with the same eye', () => {
  const found = event(1, T.UnitRevealed, {
    unitId: 'o1',
    detail: 'contact',
    bySight: true,
  });
  const row = replayLog([opening, found]).flatMap((turn) => turn.rows)[1];
  expect([row.actor?.name, row.text, row.result]).toEqual([
    'Locust',
    'Found',
    'Position',
  ]);
  expect(openingSign(row.text)?.icon).toBe('eye');
});

it('says that an old recording did not apply a blow to a vehicle', () => {
  const vehicle = event(0, T.GameCreated, {
    units: [{ id: 'o1', name: 'Scorpion', side: 'opponent', vehicleInit: {} }],
  });
  const blow = { unitId: 'o1', damage: 5, location: 'left_arm' };
  expect(
    rows([
      vehicle,
      event(1, T.DamageApplied, { ...blow, locationDestroyed: false }),
    ]),
  ).toEqual(['Hit for 5, not applied in this older recording']);
});

it('shows a critical hit taken back beside the hit, with the icon of a repair', () => {
  const hit = {
    unitId: 'o1',
    location: 'left_arm',
    slotIndex: 5,
    componentType: 'weapon',
    componentName: 'Medium Laser',
    effect: 'Weapon destroyed',
    destroyed: true,
  };
  const events = [
    opening,
    event(1, T.CriticalHitResolved, hit),
    event(2, T.GmCorrectionApplied, {
      family: 'equipment',
      unitId: 'o1',
      hitSequence: 1,
      location: 'left_arm',
      componentName: 'Medium Laser',
      componentDamage: { weaponsDestroyed: [] },
      gear: {},
      slots: [],
    }),
  ];
  expect(rows(events)).toEqual([
    'Medium Laser destroyed: LA',
    'Medium Laser: hit taken back (GM): LA',
  ]);
  expect(replayLog(events).at(-1)!.rows.at(-1)).toMatchObject({
    sign: 'repair',
    actor: { id: 'o1' },
  });
});

it('shows a corrected attack as a shot marked GM, beside the shot as rolled', () => {
  const events = [
    opening,
    event(1, T.AttackDeclared, declared),
    event(2, T.AttackResolved, { ...shot, damage: 9, location: 'left_arm' }),
  ];
  const ruled = {
    family: 'attack',
    unitId: 'o1',
    attackerId: 'p1',
    attackSequence: 2,
    weaponId: 'm',
    changes: [{ location: 'left_arm', armor: 9, structure: 5 }],
  };
  events.push(event(3, T.GmCorrectionApplied, { ...ruled, hit: false }));
  events.push(
    event(4, T.GmCorrectionApplied, {
      ...ruled,
      hit: true,
      location: 'right_leg',
      damage: 4,
    }),
  );
  expect(rows(events)).toEqual([
    'LRM 10: 9 LA',
    'LRM 10 (GM): Miss',
    'LRM 10 (GM): 4 RL',
  ]);
  const corrected = replayLog(events).at(-1)!.rows.at(-2)!;
  expect(corrected).toMatchObject({
    icon: 'miss',
    actor: { id: 'p1' },
    target: { id: 'o1' },
  });
  // A viewer who was not told what it did reads only that it was corrected.
  const cut = event(3, T.GmCorrectionApplied, {
    family: 'attack',
    unitId: 'o1',
  });
  expect(rows([...events.slice(0, 3), cut]).at(-1)).toBe(
    'Attack corrected (GM)',
  );
});

it.each([
  [{ hit: false }, { location: 'left_arm', damage: 5 }, 'Miss → 5 LA'],
  [{ hit: true, location: 'nose', damage: 8 }, undefined, '8 Nose → Miss'],
  [
    {
      hit: true,
      location: 'trooper_1',
      damage: 13,
      groups: [
        { location: 'trooper_1', damage: 11 },
        { location: 'trooper_3', damage: 2 },
      ],
    },
    { location: 'trooper_2', damage: 11 },
    '11 Trooper 1, 2 Trooper 3 → 11 Trooper 2',
  ],
  [
    { hit: true, location: 'platoon', damage: 7 },
    { location: 'platoon', damage: 1 },
    '7 troopers → 1 trooper',
  ],
  [{ hit: true }, undefined, 'Hit → Miss'],
])('shows what the attack did before and after: %j to %j', (was, now, told) => {
  const corrected = event(1, T.GmCorrectionApplied, {
    family: 'attack',
    unitId: 'o1',
    attackerId: 'p1',
    attackSequence: 0,
    hit: now !== undefined,
    ...now,
    was,
    changes: [],
  });
  expect(rows([opening, corrected])).toEqual([
    `Unidentified shot (GM): ${told}`,
  ]);
});

it('shows a declared volley until its results arrive', () => {
  const events = [opening, event(1, T.AttackDeclared, declared)];
  expect(rows(events)).toEqual([
    expect.stringMatching(/^Aimed 1 weapon at Locust/),
  ]);
  events.push(event(2, T.AttackResolved, { ...shot, hit: false }));
  expect(rows(events)).toEqual(['LRM 10: Miss']);
});

it('names a weapon revealed after its shot only when told to', () => {
  const events = [opening, event(1, T.AttackResolved, { ...shot, hit: false })];
  expect(rows(events)).toEqual(['Unidentified shot: Miss']);
  expect(rows(events, { [mountKey('p1', 'm')]: 'LRM 10' })).toEqual([
    'LRM 10: Miss',
  ]);
});

it('tells an ammunition explosion and the end of the battle in short', () => {
  const blast = { unitId: 'p1', location: 'left_torso', damage: 40 };
  expect(
    rows([
      opening,
      event(1, T.AmmoExplosion, { ...blast, weaponType: 'LRM 20' }),
      event(2, T.AmmoExplosion, blast),
      event(3, T.GameEnded, { winner: 'draw', reason: 'turn_limit' }),
    ]),
  ).toEqual([
    'Ammo explosion: LRM 20: 40 LT',
    'Ammo explosion: 40 LT',
    'Game ended · Draw: round limit',
  ]);
});

it('says how a move went, what a slide covered and which roll shook a squad off', () => {
  const events = [
    opening,
    event(1, T.MovementDeclared, {
      unitId: 'p1',
      movementType: 'walk',
      mpUsed: 3,
      backwardHexes: [2],
    }),
    event(2, T.MovementInterrupted, {
      unitId: 'p1',
      cause: 'skid',
      hexesMoved: 5,
    }),
    event(3, T.PSRResolved, {
      unitId: 'p1',
      reason: SHAKE_OFF_SWARM_REASON,
      passed: false,
    }),
    event(4, T.PSRResolved, {
      unitId: 'p1',
      reason: FIRE_CHECK_REASON,
      passed: false,
    }),
  ];
  expect(rows(events)).toEqual([
    'Walked partly backwards: 3 MP',
    'Skidded: 5 hexes',
    'Shake off swarm: Failed',
    'Fire check: Failed',
  ]);
});

it('names the side of a vehicle that shots, missiles and blows hit', () => {
  const events = [
    opening,
    event(1, T.AttackDeclared, declared),
    event(2, T.AttackResolved, {
      ...shot,
      damage: 9,
      hitGroups: [hit(5, 'Front Right'), hit(4, 'Turret')],
    }),
    event(3, T.AttackResolved, { ...shot, damage: 5, location: 'Left' }),
    event(4, T.PhysicalAttackResolved, {
      attackerId: 'p1',
      targetId: 'o1',
      attackType: 'kick',
      roll: 7,
      toHitNumber: 5,
      hit: true,
      damage: 16,
      location: 'Rear',
    }),
  ];
  expect(rows(events)).toEqual([
    'LRM 10: 5 Front Right, 4 Turret',
    'LRM 10: 5 Left Side',
    'Kick: 16 Rear',
  ]);
});
