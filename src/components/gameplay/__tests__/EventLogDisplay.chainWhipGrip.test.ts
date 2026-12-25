/**
 * How the two logs tell a chain whip's grapple of an arm, and the roll that
 * keeps the grip; and that a gripped arm's weapon is not shown as lost.
 */
import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { projectRecordSheetWeapons } from '@/components/gameplay/recordSheetLiveFacts';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IUnitGameState,
  type IWeaponStatus,
} from '@/types/gameplay';

const event = (id: number, type: GameEventType, payload: unknown) =>
  ({
    id: `e${id}`,
    gameId: 'g',
    sequence: id,
    timestamp: '',
    turn: 1,
    phase: GamePhase.PhysicalAttack,
    type,
    payload,
  }) as IGameEvent;

const grip = (hit: boolean, check?: 'hold') =>
  event(1, GameEventType.PhysicalAttackResolved, {
    attackerId: 'p1',
    targetId: 'o1',
    attackType: 'grapple',
    hit,
    roll: hit ? 9 : 4,
    toHitNumber: 7,
    chainWhipGrapple: {
      attackerArm: 'right',
      targetArm: 'left',
      ...(check && { check }),
    },
  });

const names: Record<string, string> = { p1: 'Night Stalker', o1: 'Atlas' };
const opening = event(0, GameEventType.GameCreated, {
  units: [
    { id: 'p1', name: names.p1, side: GameSide.Player },
    { id: 'o1', name: names.o1, side: GameSide.Opponent },
  ],
});

describe('chain whip grip in the logs', () => {
  it.each([
    [
      true,
      undefined,
      "Chain whip grapple: right arm holds Atlas's left arm (rolled 9, needed 7+)",
      'Held',
    ],
    [
      false,
      undefined,
      'Chain whip grapple MISSED (rolled 4, needed 7+)',
      'Miss',
    ],
    [
      true,
      'hold' as const,
      'Chain whip keeps its grip on Atlas (rolled 9, needed 7+)',
      'Held',
    ],
    [
      false,
      'hold' as const,
      'Chain whip loses its grip: Atlas is free (rolled 4, needed 7+)',
      'Lost',
    ],
  ])('hit %s, check %s', (hit, check, line, result) => {
    expect(formatEvent(grip(hit, check), {}, names).text).toBe(line);
    const row = replayLog([opening, grip(hit, check)], {})
      .flatMap((turn) => turn.rows)
      .at(-1);
    expect(row).toMatchObject({
      text: check ? 'Chain whip grip' : 'Chain whip grapple',
      result,
    });
  });
});

it('says that the holder lets go by moving, once', () => {
  const move = (id: number, unitId: string, mpUsed: number) =>
    event(id, GameEventType.MovementDeclared, {
      unitId,
      from: { q: 0, r: 0 },
      to: { q: 0, r: 0 },
      facing: 0,
      movementType: 'walk',
      mpUsed,
      heatGenerated: 1,
    });
  const rows = replayLog(
    [
      opening,
      grip(true),
      move(2, 'p1', 0),
      move(3, 'o1', 1),
      move(4, 'p1', 1),
      move(5, 'p1', 1),
    ],
    {},
  )
    .flatMap((turn) => turn.rows)
    .slice(-4);
  expect(rows.map(({ text }) => text.includes('chain whip lets go'))).toEqual([
    false,
    false,
    true,
    false,
  ]);
  expect(rows[2].target?.name).toBe('Atlas');
});

it('does not show a weapon held back by the grip as destroyed', () => {
  const unit = {
    grappledUnitId: 'o1',
    grappleSide: 'left',
    isChainWhipGrappled: true,
    ammoState: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    jammedWeapons: [],
  } as unknown as IUnitGameState;
  const [row] = projectRecordSheetWeapons(
    [
      {
        id: 'gun',
        name: 'Medium Laser',
        location: 'left_arm',
      } as IWeaponStatus,
    ],
    unit,
  );
  expect(row?.destroyed).toBeFalsy();
});
