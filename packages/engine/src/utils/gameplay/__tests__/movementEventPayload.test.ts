import {
  Facing,
  MovementType,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';

describe('movement event path payloads', () => {
  it('serializes the committed path and movement mode', () => {
    const path = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
      { q: 2, r: -1 },
    ];

    const event = createMovementDeclaredEvent(
      'game-1',
      1,
      1,
      'unit-a',
      path[0],
      path[2],
      Facing.Southeast,
      MovementType.Run,
      3,
      1,
      path,
    );
    const payload = event.payload as IMovementDeclaredPayload;
    const parsed = JSON.parse(JSON.stringify(event)) as {
      readonly payload: Pick<IMovementDeclaredPayload, 'mode' | 'path'>;
    };

    expect(payload.path).toEqual(path);
    expect(payload.mode).toBe(MovementType.Run);
    expect(parsed.payload.path).toEqual(path);
    expect(parsed.payload.mode).toBe(MovementType.Run);
  });
});
