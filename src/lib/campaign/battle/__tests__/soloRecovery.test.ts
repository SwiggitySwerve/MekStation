/**
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { decideCommandBatch } from '@/lib/multiplayer/server/ServerMatchHostDecision';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { hashState } from '@/utils/events/hashUtils';

import { chooseCampaignAction } from '../campaignAutomation';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
} from '../soloEncounter';
import { restart, setupSolo, withSoloDatabase } from './soloFixture';

jest.mock('@/lib/multiplayer/server/ServerMatchHostDecision', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/ServerMatchHostDecision')
  >('@/lib/multiplayer/server/ServerMatchHostDecision');
  return { ...actual, decideCommandBatch: jest.fn(actual.decideCommandBatch) };
});

withSoloDatabase();

it('rechecks unknown histories once per open database, and never trusts a claimed checksum or caller object', async () => {
  const { access, selection } = setupSolo('journal');
  const request = {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'verified',
  };
  const match = await launchSoloEncounter(access, request);
  const { id } = match.session;
  const decisions = jest.mocked(decideCommandBatch);
  decisions.mockClear();
  const live = commitSoloAction(
    access,
    id,
    match.session.events.length,
    chooseCampaignAction(match),
  );
  expect(decisions).toHaveBeenCalledTimes(1);
  const expected = JSON.parse(JSON.stringify(live));
  Object.assign(live.deployment, { forceId: 'caller-edited' });
  expect(loadSoloBattle(access, id)).toEqual(expected);
  expect(await launchSoloEncounter(access, request)).toEqual(expected);
  expect(decisions).toHaveBeenCalledTimes(1);

  restart();
  expect(loadSoloBattle(access, id)).toEqual(expected);
  expect(loadSoloBattle(access, id)).toEqual(expected);
  expect(decisions).toHaveBeenCalledTimes(2);
  expect(() =>
    loadSoloBattle({ ...access, credential: '0'.repeat(64) }, id),
  ).toThrow(/owner/);

  const db = getSQLiteService().getDatabase();
  const row = db
    .prepare('SELECT save FROM solo_battles WHERE match_id=?')
    .get(id) as { save: string };
  const { digest, ...body } = JSON.parse(row.save);
  body.commands[0].action = { kind: 'Concede', side: 'player' };
  const replace = db.prepare('UPDATE solo_battles SET save=? WHERE match_id=?');
  for (const checksum of [digest, hashState(body)]) {
    replace.run(JSON.stringify({ ...body, digest: checksum }), id);
    expect(() => loadSoloBattle(access, id)).toThrow();
  }
  replace.run(row.save, id);
  expect(loadSoloBattle(access, id)).toEqual(expected);
});
