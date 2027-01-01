/** A signed raid with weekly battles, and the launches a host's page sends for it. */
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { newContractRules } from '@/lib/campaign/contracts/contractCompletion';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import type { Fixture } from './settleCoopBattle.harness';

import { missionRequest } from './coopMissionCreate.fixture';
import { MissionReplySchema, post } from './coopMissionCreate.harness';
import { campaignBody } from './settleCoopBattle.harness';

const battleOf = (id: string): IContractBattle => ({
  id,
  // Each was opened alone before the company was hosted.
  encounterId: `solo-${id}`,
  forceId: 'force-host',
  role: CombatRole.FRONTLINE,
  enemy: 'Kurita',
  scenarioType: 'standup',
  conditions: {},
  strengthPercent: 50,
  offeredOn: '3025-07-04',
  dueOn: '3025-07-10',
});

/** The contract; without battle ids it was signed without weekly battles. */
export function raidOf(battleIds?: readonly string[]): IContract {
  const base = createContract({
    id: 'mission-1',
    name: 'Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
    startDate: '3025-07-01T12:00:00.000Z',
    endDate: '3025-10-01T12:00:00.000Z',
  });
  return {
    ...base,
    ...newContractRules(base, { useAtBScenarios: battleIds !== undefined }),
    ...(battleIds && { battles: battleIds.map(battleOf) }),
  };
}

export function savedRaid(fixture: Fixture): IContract {
  const contract = campaignBody(fixture).missions.find(
    ([id]) => id === 'mission-1',
  )?.[1];
  if (!contract) throw new Error('The raid is not on the campaign');
  return contract as IContract;
}

/** What the page of a host sends that launches this battle now. */
export function launchOf(fixture: Fixture, scenarioId: string) {
  const body = missionRequest(fixture.entry);
  return {
    ...body,
    config: { ...body.config, contractId: 'mission-1', scenarioId },
  };
}

export async function sendLaunch(
  fixture: Fixture,
  body: ReturnType<typeof launchOf>,
) {
  const { status, body: reply } = await post(body, fixture.host);
  return status === 201
    ? { status, matchId: MissionReplySchema.parse(reply).matchId }
    : { status, code: (reply as { code?: string }).code };
}

export const refusedWith = (code: string) => ({ status: 409, code });
