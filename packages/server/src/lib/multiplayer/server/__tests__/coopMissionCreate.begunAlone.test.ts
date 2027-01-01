/**
 * A battle that was begun in single-player before the company was hosted is
 * launched in no hosted match until its result is on the campaign. Neither game
 * is dropped, so only one of the two may start.
 */
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import type { Fixture } from './settleCoopBattle.harness';

import { namesOfPlayers } from '../playerNames';
import { openRouteFixture } from './coopMissionCreate.harness';
import {
  launchOf,
  raidOf,
  refusedWith,
  savedRaid,
  sendLaunch,
} from './raidBattles.test-helpers';
import { saveMission } from './saveMission.test-helpers';

jest.mock('../playerNames', () => {
  const actual =
    jest.requireActual<typeof import('../playerNames')>('../playerNames');
  return { ...actual, namesOfPlayers: jest.fn(actual.namesOfPlayers) };
});

const BEGUN = refusedWith('COOP_MISSION_BATTLE_BEGUN_ALONE');
const OPENED = { status: 201 };

let fixture: Fixture;

const database = () => getSQLiteService().getDatabase();

/** A match of this encounter was started; `status` is what the server saw last. */
function begin(
  encounterId: string,
  status: 'launched' | 'completed',
  session = `alone-${encounterId}`,
): void {
  getEncounterRepository().createEncounter({
    id: encounterId,
    name: encounterId,
  });
  database()
    .prepare(
      'UPDATE encounters SET status = ?, game_session_id = ? WHERE id = ?',
    )
    .run(status, session, encounterId);
}

/** Changes the saved campaign as a page's save would leave it. */
function put(field: string, value: unknown): void {
  database()
    .prepare(
      `UPDATE campaigns SET payload = json_set(payload, '$.body.${field}', json(?)) WHERE id = ?`,
    )
    .run(JSON.stringify(value), fixture.entry.campaignId);
}

const launch = (scenarioId: string) =>
  sendLaunch(fixture, launchOf(fixture, scenarioId));
const hosted = async () =>
  (await fixture.store.listMatches()).filter((meta) => meta.coopMission).length;

beforeEach(async () => {
  fixture = await openRouteFixture();
  saveMission(fixture.entry.campaignId, raidOf(['scn-1', 'scn-2']));
});
afterEach(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});

describe.each(['launched', 'completed'] as const)(
  'a weekly battle whose single-player encounter is %s',
  (status) => {
    it('is not launched, and holds up no other battle', async () => {
      begin('solo-scn-1', status);
      expect(await launch('scn-1')).toEqual(BEGUN);
      expect(await hosted()).toBe(0);
      expect(await launch('scn-2')).toMatchObject(OPENED);
    });

    it('is not launched when it began while the launch was prepared', async () => {
      jest.mocked(namesOfPlayers).mockImplementationOnce(async () => {
        begin('solo-scn-1', status);
        return new Map();
      });
      expect(await launch('scn-1')).toEqual(BEGUN);
      expect(await hosted()).toBe(0);
    });

    it('is launched once the campaign has closed that game', async () => {
      // As a corrected battle leaves it: the game is over, the battle open.
      begin('solo-scn-1', status);
      put('processedBattleIds', ['alone-solo-scn-1']);
      expect(await launch('scn-1')).toMatchObject(OPENED);
    });

    it('is launched when another encounter took the place of that one', async () => {
      begin('older', status);
      const raid = savedRaid(fixture);
      saveMission(fixture.entry.campaignId, {
        ...raid,
        battles: raid.battles?.map((battle) => ({
          ...battle,
          replacedEncounterIds: ['older'],
        })),
      });
      expect(await launch('scn-1')).toMatchObject(OPENED);
    });
  },
);

it('launches a battle whose encounter was only prepared', async () => {
  getEncounterRepository().createEncounter({ id: 'solo-scn-1', name: 'Alone' });
  expect(await launch('scn-1')).toMatchObject(OPENED);
});

it('launches a battle again whose hosted match was closed without a result', async () => {
  begin('solo-scn-1', 'launched', `coop-${'0'.repeat(64)}`);
  expect(await launch('scn-1')).toMatchObject(OPENED);
});

it.each(['launched', 'completed'] as const)(
  'launches an engagement of the player’s own beside one that is %s: each is a fight of its own',
  async (status) => {
    begin('own', status);
    saveMission(fixture.entry.campaignId, {
      ...raidOf(),
      scenarioIds: ['prepared', 'own'],
    });
    expect(await launch('prepared')).toMatchObject(OPENED);
  },
);
