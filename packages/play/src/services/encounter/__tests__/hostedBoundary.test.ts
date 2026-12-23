/**
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import { createHash } from 'node:crypto';

import { withSoloDatabase } from '@/lib/campaign/battle/__tests__/soloFixture';
import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import {
  coopMissionMatchId,
  isCoopMissionMatchId,
} from '@/lib/campaign/coop/coopMissionMatchId';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { linkHostedEncounter } from '@/services/encounter/HostedEncounterLink';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { isPublishedBattleHistory } from '@/utils/gameplay/battleOpening';
import {
  createGameSession,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSession';

import { buildGameConfigFromEncounter } from '../encounterToGameSession';

withSoloDatabase();

function setup() {
  const service = getEncounterService();
  const created = service.createEncounter({ name: 'Accepted mission' });
  if (!created.id) throw new Error(created.error);
  const id = created.id;
  const encounter = service.getEncounter(id)!;
  const matchId = coopMissionMatchId('camp', 'session', 'mission');
  const link = linkHostedEncounter(
    getSQLiteService().getDatabase(),
    {
      encounterId: id,
      matchId,
      campaignId: 'camp',
      sessionId: 'session',
      missionId: 'mission',
      contractId: null,
      scenarioId: null,
      requestFingerprint: 'from-durable-store',
    },
    { active: true, config: coopMissionMatchConfig(encounter) },
  );
  expect(link.kind).toBe('created');
  const standalone = (gameId: string, encounterId = id) =>
    startGame(
      createGameSession(
        { ...buildGameConfigFromEncounter(encounter), encounterId },
        [],
        { id: gameId },
      ),
      GameSide.Player,
    );
  return { service, id, matchId, standalone };
}

it('reserves exactly the stable co-op mission format and keeps ordinary ids starting with coop- usable', () => {
  const parts = ['café', 'room', '星'] as const;
  const id = coopMissionMatchId(...parts);
  expect(id).toBe(
    'coop-' + createHash('sha256').update(JSON.stringify(parts)).digest('hex'),
  );
  expect(isCoopMissionMatchId(id)).toBe(true);
  const { standalone } = setup();
  for (const matchId of ['coop-playground', 'coop-' + '1'.repeat(63), id]) {
    const { events } = standalone(matchId);
    expect(isPublishedBattleHistory(matchId, events)).toBe(matchId !== id);
  }
});
it('keeps the ordinary rules preview, restart and replay publication out of a hosted encounter', () => {
  const { service, id, standalone, matchId } = setup();
  const local = standalone('ordinary');
  expect(
    service.linkGameSession(id, local.id, local.events, { restart: true })
      .success,
  ).toBe(false);
  expect(service.canPublishEncounter(id, local.id, local.events)).toBe(false);
  expect(service.getEncounter(id)).toMatchObject({
    status: EncounterStatus.Launched,
    gameSessionId: matchId,
  });
  expect(() =>
    getEncounterRepository().battleRules(service.getEncounter(id)!),
  ).toThrow(/host/i);
  const forgery = standalone(matchId);
  expect(
    service.completeEncounter(
      id,
      matchId,
      endGame(forgery, GameSide.Player, 'concede').events,
    ).success,
  ).toBe(false);
});

it('retains an accepted hosted linkage while the original force references disappear', () => {
  const { service, id, matchId } = setup();
  const db = getSQLiteService().getDatabase();
  const repo = getEncounterRepository();
  db.prepare('UPDATE encounters SET player_force_json=? WHERE id=?').run(
    JSON.stringify({ forceId: 'missing-force' }),
    id,
  );
  repo.clearForceReference('missing-force');
  expect(service.getEncounter(id)).toMatchObject({
    status: EncounterStatus.Launched,
    gameSessionId: matchId,
  });
});
