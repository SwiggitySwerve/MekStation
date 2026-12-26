import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';
import {
  correctTroopers,
  seedAccumulator,
} from '../useHexMapStateFromEvents.tokens';

const event = (
  sequence: number,
  payload: Record<string, unknown>,
): IGameEvent =>
  ({
    id: `e${sequence}`,
    gameId: 'g',
    sequence,
    timestamp: '2026-12-24T00:00:00.000Z',
    turn: 1,
    phase: GamePhase.Movement,
    type: GameEventType.GmCorrectionApplied,
    actorId: 'player-1',
    payload,
  }) as unknown as IGameEvent;

it('shows a GM correction on the replay map', () => {
  const events = [
    event(1, { family: 'heat', unitId: 'player-1', heat: 7 }),
    event(2, {
      family: 'position-facing',
      unitId: 'player-1',
      position: { q: 2, r: -1 },
      facing: 2,
      secondaryFacing: 2,
    }),
  ];
  expect(deriveHexMapStateFromEvents(events, 2).tokens[0]).toMatchObject({
    position: { q: 2, r: -1 },
    facing: 2,
  });
});

it('shows a GM damage correction on the replay pips', () => {
  const damage = (sequence: number, armor: number, structure: number) =>
    event(sequence, {
      family: 'damage',
      unitId: 'player-1',
      location: 'left_arm',
      armor,
      structure,
    });
  const created = {
    ...event(1, {
      config: { mapRadius: 5 },
      units: [
        {
          id: 'player-1',
          name: 'Atlas',
          side: 'player',
          unitType: 'BattleMech',
          structureByLocation: { left_arm: 17 },
        },
      ],
    }),
    type: GameEventType.GameCreated,
  } as IGameEvent;
  const leftArm = (correction: IGameEvent) => {
    const [token] = deriveHexMapStateFromEvents(
      [created, correction],
      correction.sequence,
    ).tokens;
    return 'armorPipState' in token
      ? token.armorPipState?.locations
      : undefined;
  };

  expect(leftArm(damage(2, 5, 17))).toMatchObject({ leftArm: 'partial' });
  expect(leftArm(damage(2, 0, 17))).toMatchObject({ leftArm: 'structure' });
  expect(leftArm(damage(2, 5, 9))).toMatchObject({ leftArm: 'structure' });
  expect(leftArm(damage(2, 0, 0))).toMatchObject({ leftArm: 'destroyed' });
  const attack = event(2, {
    family: 'attack',
    unitId: 'player-1',
    attackerId: 'opponent-1',
    attackSequence: 1,
    hit: false,
    changes: [{ location: 'left_arm', armor: 0, structure: 17 }],
  });
  expect(leftArm(attack)).toMatchObject({ leftArm: 'structure' });
});

it('leaves tokens alone for a correction of no single unit', () => {
  const events = [
    event(1, { family: 'initiative', winner: 'player', firstMover: 'player' }),
    event(2, {
      family: 'objective',
      objectiveId: 'o',
      controlSide: 'player',
      holdProgress: 1,
    }),
    event(3, { family: 'rescue', unitId: 'player-1' }),
  ];
  expect(deriveHexMapStateFromEvents(events, 3).tokens).toEqual(
    deriveHexMapStateFromEvents(events.slice(2), 3).tokens,
  );
});

it('takes the mark of a critical hit off the replay map with the hit', () => {
  const slot = {
    unitId: 'player-1',
    location: 'left_arm',
    slotIndex: 4,
    componentType: 'weapon',
    componentName: 'Medium Laser',
  };
  const typed = (
    sequence: number,
    type: GameEventType,
    payload: Record<string, unknown>,
  ) => ({ ...event(sequence, payload), type }) as IGameEvent;
  const hit = (sequence: number) => [
    typed(sequence, GameEventType.CriticalHitResolved, {
      ...slot,
      effect: 'weapon_destroyed',
      destroyed: true,
    }),
    typed(sequence + 1, GameEventType.ComponentDestroyed, slot),
  ];
  const events = [
    typed(0, GameEventType.GameCreated, {
      config: { mapRadius: 5 },
      units: [
        {
          id: 'player-1',
          name: 'Atlas',
          side: 'player',
          unitType: 'BattleMech',
          structureByLocation: { left_arm: 17 },
        },
      ],
    }),
    ...hit(1),
    event(3, {
      family: 'equipment',
      unitId: 'player-1',
      hitSequence: 1,
      location: 'left_arm',
      componentName: 'Medium Laser',
      componentDamage: {},
      gear: {},
      slots: [],
    }),
    ...hit(4),
  ];
  const leftArm = (cursor: number) => {
    const [token] = deriveHexMapStateFromEvents(events, cursor).tokens;
    if (!('armorPipState' in token)) return undefined;
    const pips = token.armorPipState?.locations;
    return pips && 'leftArm' in pips ? pips.leftArm : undefined;
  };
  const whole = leftArm(0);
  expect(leftArm(2)).toBe('structure');
  expect(leftArm(3)).toBe(whole);
  // The same slot is hit again afterwards.
  expect(leftArm(5)).toBe('structure');
});

it('shows corrected troopers on the replay tokens', () => {
  const created = {
    ...event(1, {
      config: { mapRadius: 5 },
      units: [
        {
          id: 'squad',
          name: 'Elemental',
          side: 'player',
          unitType: 'Battle Armor',
          battleArmorInit: { squadSize: 5, armorPointsPerTrooper: 10 },
        },
        {
          id: 'platoon',
          name: 'Rifles',
          side: 'player',
          unitType: 'Infantry',
          infantryInit: { platoonStrength: 28, fieldGuns: [] },
        },
      ],
    }),
    type: GameEventType.GameCreated,
  } as IGameEvent;
  const damage = (
    sequence: number,
    unitId: string,
    location: string,
    structure: number,
  ) =>
    event(sequence, {
      family: 'damage',
      unitId,
      location,
      armor: 0,
      structure,
    });
  const hit = {
    ...event(2, {
      unitId: 'squad',
      location: 'trooper_1',
      damage: 11,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
    type: GameEventType.DamageApplied,
  } as IGameEvent;
  const killed = {
    ...event(3, { unitId: 'squad', trooperIndex: 0, survivingTroopers: 4 }),
    type: GameEventType.TrooperKilled,
  } as IGameEvent;
  const events = [
    created,
    hit,
    killed,
    damage(4, 'squad', 'trooper_2', 1),
    damage(5, 'squad', 'trooper_1', 1),
    damage(6, 'squad', 'trooper_3', 0),
    damage(7, 'platoon', 'platoon', 12),
    ...(
      [
        ['squad', 'trooper_3', 1],
        ['platoon', 'platoon', 20],
      ] as const
    ).map(([unitId, location, structure], index) =>
      event(8 + index, {
        family: 'attack',
        unitId,
        attackerId: 'foe',
        attackSequence: 2,
        hit: false,
        changes: [{ location, armor: 0, structure }],
      }),
    ),
  ];
  const at = (sequence: number) =>
    deriveHexMapStateFromEvents(events, sequence).tokens;
  const troopers = [3, 4, 5, 6].map((sequence) => {
    const [squad] = at(sequence);
    return 'trooperCount' in squad && squad.trooperCount;
  });
  expect(troopers).toEqual([4, 4, 5, 4]);
  expect(at(7)[1]).toMatchObject({ infantryCount: 12 });
  // An attack taken back gives its troopers back.
  expect(at(9)).toMatchObject([{ trooperCount: 5 }, { infantryCount: 20 }]);
});

it('counts a trooper who was dead before the battle when a correction brings him back', () => {
  const squad = seedAccumulator({
    id: 'squad',
    name: 'Elemental',
    side: GameSide.Player,
    unitType: UnitType.BATTLE_ARMOR,
    battleArmorInit: { squadSize: 5, armorPointsPerTrooper: 10 },
    campaignCondition: { structure: { trooper_4: 1, trooper_5: 0 } },
  } as unknown as IGameUnit);
  expect(squad.perType?.trooperCount).toBe(4);
  correctTroopers(squad, 'trooper_4', 1);
  expect(squad.perType?.trooperCount).toBe(4);
  correctTroopers(squad, 'trooper_5', 1);
  expect(squad.perType?.trooperCount).toBe(5);
});
