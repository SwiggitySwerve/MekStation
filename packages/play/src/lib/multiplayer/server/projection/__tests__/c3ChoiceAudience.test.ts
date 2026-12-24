import type { IGameEvent, IGameState } from '@/types/gameplay';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import type { IAuthorizedViewer } from '../../authorization/AuthorizedViewer';

import { MATCH_WIRE_V2_DECISIONS } from '../MatchWireAudienceCatalog';
import { createMatchWireSealedChoiceAudienceContext } from '../MatchWireSealedChoices';

const choice = {
  id: 'choice',
  gameId: 'match',
  sequence: 1,
  turn: 1,
  phase: GamePhase.Initiative,
  type: GameEventType.C3NetworkChosen,
  actorId: 'slave',
  payload: { unitId: 'slave', peerId: 'master' },
} as unknown as IGameEvent;

const state = {
  units: { slave: { id: 'slave', side: GameSide.Player } },
  sideAssignments: [
    { playerId: 'host', side: GameSide.Player },
    { playerId: 'rival', side: GameSide.Opponent },
  ],
} as unknown as IGameState;

const viewer = (principalId: string) =>
  ({ principalId, role: 'player' }) as unknown as IAuthorizedViewer;

describe('who hears of a C3 choice', () => {
  it('is sent to the chooser and not to the rival', () => {
    expect(MATCH_WIRE_V2_DECISIONS[GameEventType.C3NetworkChosen].kind).toBe(
      'sealed-to-actor-until-revealed',
    );
    const context = createMatchWireSealedChoiceAudienceContext(
      [choice],
      state,
      choice.sequence,
      [],
      { fogOfWar: false },
    );
    const hears = (id: string) =>
      context.isSealedChoiceRevealed(choice, viewer(id)) ||
      context.isActorOwnedByViewer(viewer(id), choice);
    expect(hears('host')).toBe(true);
    expect(hears('rival')).toBe(false);
  });
});
