import type { NextApiHandler } from 'next';

import { createMocks } from 'node-mocks-http';

import { withSoloDatabase } from '@/lib/campaign/battle/__tests__/soloFixture';
import opponentForceRoute from '@/pages/api/encounters/[id]/opponent-force';
import playerForceRoute from '@/pages/api/encounters/[id]/player-force';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { EncounterStatus, PilotSkillTemplate } from '@/types/encounter';
import { ForceType } from '@/types/force';

// The database is real here: the repository skips every field that is
// undefined, so only a stored null clears one.
withSoloDatabase();

function newForce(name: string): string {
  const { id } = getForceRepository().createForce({
    name,
    forceType: ForceType.Lance,
  });
  if (!id) throw new Error(`Could not create ${name}`);
  return id;
}

function readyEncounter() {
  const service = getEncounterService();
  const { id } = service.createEncounter({ name: 'Two forces' });
  if (!id) throw new Error('Could not create the encounter');
  service.setPlayerForce(id, newForce('Player lance'));
  service.setOpponentForce(id, newForce('Opponent lance'));
  return { service, id, read: () => service.getEncounter(id) };
}

async function clear(route: NextApiHandler, id: string): Promise<number> {
  const { req, res } = createMocks({ method: 'DELETE', query: { id } });
  await route(req, res);
  return res.statusCode;
}

it('clears a stored opponent force and nothing else', async () => {
  const { id, read } = readyEncounter();
  expect(read()?.opponentForce?.forceName).toBe('Opponent lance');

  expect(await clear(opponentForceRoute, id)).toBe(200);

  expect(read()?.opponentForce).toBeFalsy();
  expect(read()?.playerForce?.forceName).toBe('Player lance');
  expect(read()?.status).toBe(EncounterStatus.Draft);
});

it('clears a stored player force and nothing else', async () => {
  const { id, read } = readyEncounter();

  expect(await clear(playerForceRoute, id)).toBe(200);

  expect(read()?.playerForce).toBeFalsy();
  expect(read()?.opponentForce?.forceName).toBe('Opponent lance');
  expect(read()?.status).toBe(EncounterStatus.Draft);
});

it('drops the settings for a generated opponent when a force is chosen', () => {
  const { service, id, read } = readyEncounter();
  service.updateEncounter(id, {
    opForConfig: {
      targetBV: 5000,
      pilotSkillTemplate: PilotSkillTemplate.Regular,
    },
  });
  expect(read()?.opForConfig?.targetBV).toBe(5000);

  service.setOpponentForce(id, newForce('Chosen lance'));

  expect(read()?.opponentForce?.forceName).toBe('Chosen lance');
  expect(read()?.opForConfig).toBeUndefined();
});
