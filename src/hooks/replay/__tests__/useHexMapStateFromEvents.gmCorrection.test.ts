import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';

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
