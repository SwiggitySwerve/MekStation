import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';
/**
 * What the local owner, acting as the player, may hold of a solo campaign
 * battle: the props for SoloBattleBoard. The game is open-information, so
 * the board, units, rules and every revealed event pass through, without
 * the minefields nobody has been shown. The
 * opponent's tactical declarations stay sealed until the match-wire reveal
 * boundary, and the state is refolded from the visible events so a pending
 * declaration cannot surface through positions, locks or turnEvents.
 * The seed, the accepted dice records, the command history and the
 * opponent's combat profiles stay on the server.
 */
import type { ISoloPlayerView } from '@/lib/campaign/battle/soloBattleContract';

import {
  withoutDiceRecord,
  withoutHiddenMinefields,
} from '@/lib/battle-session/hiddenMinefields';
import { soloPlayerEvents } from '@/lib/battle-session/sealedChoices';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import { GameStatus } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

export function soloPlayerView(battle: ICampaignBattle): ISoloPlayerView {
  const { session, deployment } = battle;
  const { events, currentState } = session;
  const visible = soloPlayerEvents(session).map((event) =>
    withoutDiceRecord(withoutHiddenMinefields(event)),
  );
  // The event-log owner folds from the verified opening, keeps the gaps
  // and serves the opening without its seed.
  return {
    session: hydrateGameSessionFromEvents(session.id, visible, {
      display: true,
    }),
    playerAdapted: deployment.playerAdapted,
    activeUnitId:
      currentState.status === GameStatus.Active
        ? campaignActivation(session)
        : null,
    expectedEvents: events.length,
  };
}
