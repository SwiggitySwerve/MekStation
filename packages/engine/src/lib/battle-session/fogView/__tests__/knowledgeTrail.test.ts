/** The game master's own fold agrees with what the sides are really told. */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType, GameSide } from '@/types/gameplay';
import { applyEvent, createInitialGameState } from '@/utils/gameplay/gameState';
import { buildVisibilityState } from '@/utils/gameplay/visibility';

import { FoldedGrid } from '../foldedGrid';
import { knowledgeAfter, NO_KNOWLEDGE } from '../knowledge';
import { KnowledgeTrail } from '../knowledgeTrail';
import {
  deviceView,
  fogBattle,
  recordedFold,
  severalSidedBattle,
} from './fogBattle.test-helpers';

const RECORD = fogBattle();
const END = RECORD.findIndex(({ type }) => type === GameEventType.GameEnded);
/** Right after a change of phase no order is still held back. */
const CHECKS = RECORD.slice(0, END).flatMap(({ type }, index) =>
  type === GameEventType.PhaseChanged ? [index + 1] : [],
);

const contactsTold = (side: GameSide, steps: number) =>
  (
    deviceView(recordedFold(side).frames.slice(0, steps)).state.fogView as {
      readonly contacts: unknown;
    }
  ).contacts;

describe('KnowledgeTrail', () => {
  it('knows at each phase what each side was told, growing with the record', () => {
    const trail = new KnowledgeTrail();
    expect(CHECKS.length).toBeGreaterThan(5);
    for (const steps of CHECKS) {
      const known = trail.after(RECORD.slice(0, steps));
      for (const side of [GameSide.Player, GameSide.Opponent])
        expect(known[side]).toEqual(contactsTold(side, steps));
    }
  });

  it.each([
    ['two sides', RECORD],
    ['four sides', severalSidedBattle(4)],
  ])(
    'judges sight again wherever it can have changed, with %s',
    (_, record: readonly IGameEvent[]) => {
      const opening = record[0].payload as IGameCreatedPayload;
      const board = new FoldedGrid();
      const trail = new KnowledgeTrail();
      let state = createInitialGameState(record[0].gameId);
      let knowledge = NO_KNOWLEDGE;
      record.forEach((event, index) => {
        state = applyEvent(state, event);
        const sight = buildVisibilityState(state, {
          grid: board.at(opening, state),
          optionalRules: opening.config.optionalRules,
          rosterUnits: opening.units,
        });
        knowledge = knowledgeAfter(knowledge, event, sight);
        expect(trail.after(record.slice(0, index + 1))).toEqual(knowledge);
      });
    },
  );

  it('goes back when an order is put in its earlier place', () => {
    const steps = CHECKS.at(-1)!;
    const move = RECORD.findIndex(
      ({ type }) => type === GameEventType.MovementDeclared,
    );
    const trail = new KnowledgeTrail();
    trail.after(RECORD.slice(0, steps).filter((_, index) => index !== move));
    expect(trail.after(RECORD.slice(0, steps))).toEqual(
      new KnowledgeTrail().after(RECORD.slice(0, steps)),
    );
  });
});
