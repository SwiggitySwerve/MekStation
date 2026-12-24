/** The game master's own fold agrees with what the sides are really told. */
import { GameEventType, GameSide } from '@/types/gameplay';

import { KnowledgeTrail } from '../knowledgeTrail';
import {
  deviceView,
  fogBattle,
  framesFor,
  GRID,
} from './fogBattle.test-helpers';

const RECORD = fogBattle();
const END = RECORD.findIndex(({ type }) => type === GameEventType.GameEnded);
/** Right after a change of phase no order is still held back. */
const CHECKS = RECORD.slice(0, END).flatMap(({ type }, index) =>
  type === GameEventType.PhaseChanged ? [index + 1] : [],
);

const contactsTold = (side: GameSide, steps: number) =>
  (
    deviceView(framesFor(side, RECORD.slice(0, steps))).state.fogView as {
      readonly contacts: unknown;
    }
  ).contacts;

describe('KnowledgeTrail', () => {
  it('knows at each phase what each side was told, growing with the record', () => {
    const trail = new KnowledgeTrail();
    expect(CHECKS.length).toBeGreaterThan(5);
    for (const steps of CHECKS) {
      const known = trail.after(RECORD.slice(0, steps), GRID);
      for (const side of [GameSide.Player, GameSide.Opponent])
        expect(known[side]).toEqual(contactsTold(side, steps));
    }
  });

  it('goes back when an order is put in its earlier place', () => {
    const steps = CHECKS.at(-1)!;
    const move = RECORD.findIndex(
      ({ type }) => type === GameEventType.MovementDeclared,
    );
    const trail = new KnowledgeTrail();
    trail.after(
      RECORD.slice(0, steps).filter((_, index) => index !== move),
      GRID,
    );
    expect(trail.after(RECORD.slice(0, steps), GRID)).toEqual(
      new KnowledgeTrail().after(RECORD.slice(0, steps), GRID),
    );
  });
});
