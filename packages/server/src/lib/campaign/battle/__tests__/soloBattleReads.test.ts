/**
 * Every read checks the stored row again: who may read it, its checksum and
 * commands, and that its encounter names the same match.
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus } from '@/types/encounter';
import { hashState } from '@/utils/events/hashUtils';

import { chooseCampaignAction } from '../campaignAutomation';
import { CampaignActionRefused } from '../campaignBattle';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
} from '../soloEncounter';
import { setupSolo, withSoloDatabase } from './soloFixture';

withSoloDatabase();

async function start(campaignId: string) {
  const fixture = setupSolo('journal', campaignId);
  const { access } = fixture;
  const launch = async (scenarioId?: string) => {
    const opened = await launchSoloEncounter(access, {
      ...previewSoloEncounter(access, fixture.newEncounter(scenarioId)).request,
      launchId: `launch-${scenarioId}`,
    });
    const { id, events } = opened.session;
    return commitSoloAction(
      access,
      id,
      events.length,
      chooseCampaignAction(opened),
    );
  };
  return { ...fixture, launch };
}

it('refuses changed bytes, a missing command and a save moved from another match', async () => {
  const { access, launch } = await start('read-integrity');
  const first = await launch('scenario-A');
  const { id } = first.session;
  const ended = commitSoloAction(access, id, first.session.events.length, {
    kind: 'Concede',
    side: 'player',
  });
  const second = await launch('scenario-B');
  const db = getSQLiteService().getDatabase();
  const read = db.prepare('SELECT save FROM solo_battles WHERE match_id=?');
  const replace = db.prepare('UPDATE solo_battles SET save=? WHERE match_id=?');
  const { save } = read.get(id) as { save: string };

  const { digest, ...body } = JSON.parse(save);
  body.commands.pop();
  replace.run(JSON.stringify({ ...body, digest }), id);
  expect(() => loadSoloBattle(access, id)).toThrow(
    /Invalid campaign battle record/,
  );
  replace.run(JSON.stringify({ ...body, digest: hashState(body) }), id);
  expect(() => loadSoloBattle(access, id)).toThrow(/command boundary/);
  replace.run(save, id);
  expect(loadSoloBattle(access, id)).toEqual(ended);

  replace.run(save, second.session.id);
  expect(() => loadSoloBattle(access, second.session.id)).toThrow(
    /Stored solo encounter and match disagree/,
  );
});

it('checks the owner, the encounter and the command on every read', async () => {
  const first = await start('read-owner-one');
  const other = await start('read-owner-two');
  const { access } = first;
  const active = await first.launch();
  const { id, events } = active.session;
  const { encounterId } = active.session.config;

  expect(() =>
    loadSoloBattle({ ...access, credential: '0'.repeat(64) }, id),
  ).toThrow(/owner/i);
  expect(() => loadSoloBattle(other.access, id)).toThrow(/unavailable/i);

  const link = getSQLiteService()
    .getDatabase()
    .prepare('UPDATE encounters SET status=?, game_session_id=? WHERE id=?');
  for (const [status, match] of [
    [EncounterStatus.Ready, id],
    [EncounterStatus.Launched, null],
    [EncounterStatus.Launched, 'another-match'],
  ]) {
    link.run(status, match, encounterId);
    expect(() => loadSoloBattle(access, id)).toThrow(
      /Stored solo encounter and match disagree/,
    );
  }
  link.run(EncounterStatus.Launched, id, encounterId);

  expect(() =>
    commitSoloAction(access, id, events.length - 1, { kind: 'AdvancePhase' }),
  ).toThrow(/Stale battle action/);
  expect(() =>
    commitSoloAction(access, id, events.length, {
      kind: 'Concede',
      side: 'opponent',
    }),
  ).toThrow(CampaignActionRefused);
  expect(loadSoloBattle(access, id)).toEqual(active);
});
