/**
 * A battle recorded before a rules fix. The record is made here: play a
 * battle, then change one cooling result so that the heat left over is not
 * what today's engine produces from the same commands and dice.
 */
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameEventType, GameStatus } from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';

import {
  saveCampaignBattle,
  type ICampaignBattle,
  type ICampaignBattleSave,
} from '../campaignBattle';
import {
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
  simulateSoloBattle,
} from '../soloEncounter';
import { applySoloBattle } from '../soloSettlement';
import {
  replayCampaignBattle,
  rewindCampaignBattle,
} from './replayCampaignBattle';
import { restart, setupSolo, withSoloDatabase } from './soloFixture';
import { advanceSoloStep } from './soloPlayFixture';

withSoloDatabase();

const EXTRA_HEAT = 3;

/** This campaign's battle is still fought in its second turn. */
const LASTING_SEED = 2198;

/** Cool one unit less in the last heat phase, under a fresh checksum. */
function recordedByEarlierRules(battle: ICampaignBattle): {
  readonly save: ICampaignBattleSave;
  readonly unitId: string;
} {
  const { digest: _digest, ...body } = saveCampaignBattle(battle);
  const cooled = body.events.findLast(
    (event) => event.type === GameEventType.HeatDissipated,
  )!;
  const payload = cooled.payload as {
    unitId: string;
    amount: number;
    newTotal: number;
  };
  const earlier = {
    ...body,
    events: body.events.map((event) =>
      event === cooled
        ? {
            ...event,
            payload: {
              ...payload,
              amount: payload.amount + EXTRA_HEAT,
              newTotal: payload.newTotal + EXTRA_HEAT,
            },
          }
        : event,
    ) as typeof body.events,
  };
  return {
    save: { ...earlier, digest: hashState(earlier) },
    unitId: payload.unitId,
  };
}

it.each(['unfinished', 'finished'] as const)(
  'opens, rewinds and settles an %s battle recorded under earlier rules',
  async (stage) => {
    const { access, selection } = setupSolo(
      'journal',
      undefined,
      undefined,
      undefined,
      LASTING_SEED,
    );
    let battle = await launchSoloEncounter(access, {
      ...previewSoloEncounter(access, selection).request,
      launchId: 'earlier-rules',
    });
    const { id } = battle.session;
    while (battle.session.currentState.turn < 2)
      battle = advanceSoloStep(access, battle);
    if (stage === 'finished')
      battle = simulateSoloBattle(access, id, battle.session.events.length);

    const { save, unitId } = recordedByEarlierRules(battle);
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE solo_battles SET save=? WHERE match_id=?')
      .run(JSON.stringify(save), id);
    restart();

    const opened = loadSoloBattle(access, id);
    expect(saveCampaignBattle(opened)).toEqual(save);
    expect(saveCampaignBattle(replayCampaignBattle(opened))).not.toEqual(save);
    if (stage === 'unfinished')
      expect(opened.session.currentState.units[unitId].heat).toBe(
        battle.session.currentState.units[unitId].heat + EXTRA_HEAT,
      );

    const { through } = opened.commands.at(-1)!;
    const rewound = rewindCampaignBattle(opened, through);
    expect(rewound).toEqual(opened);
    expect(rewindCampaignBattle(opened, 1).commands).toEqual([]);

    if (stage === 'unfinished') simulateSoloBattle(access, id, through + 1);
    restart();
    const ended = loadSoloBattle(access, id);
    expect(ended.session.currentState.status).toBe(GameStatus.Completed);
    expect(ended.session.events.slice(0, through + 1)).toEqual(save.events);
    expect(applySoloBattle(access, id)).toMatchObject({ matchId: id });
  },
  60000,
);
