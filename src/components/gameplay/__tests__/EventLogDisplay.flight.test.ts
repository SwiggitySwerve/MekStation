/** Event log wording for a vehicle that is brought down or loses height. */
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { GamePhase } from '@/types/gameplay';
import { createVTOLCrashCheckEvent } from '@/utils/gameplay/gameEvents';

const context = {
  gameId: 'game-1',
  sequence: 1,
  turn: 3,
  phase: GamePhase.WeaponAttack,
};
const flight = { unitId: 'vtol', altitude: 3, fallDamage: 0 };
const rolled = { targetNumber: 9, roll: 5 };

it.each([
  [{ ...flight, fallDamage: 30 }, 'Crashed from altitude 3: 30 damage'],
  [
    { ...flight, ...rolled, fallDamage: 12, result: 'crashed' as const },
    'Crashed from altitude 3: 12 damage (rolled 5 against 9)',
  ],
  [
    { ...flight, targetNumber: 9, roll: 10, result: 'landed' as const },
    'Made a forced landing (rolled 10 against 9)',
  ],
  [
    { ...flight, ...rolled, result: 'dropped' as const, altitudeAfter: 2 },
    'Dropped to altitude 2 (rolled 5 against 9)',
  ],
])('%j reads as its outcome', (payload, text) => {
  expect(formatEvent(createVTOLCrashCheckEvent(context, payload)).text).toBe(
    text,
  );
});
