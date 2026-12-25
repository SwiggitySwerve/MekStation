/**
 * @jest-environment node
 *
 * A browser whose copy of a waiting battle's log is damaged saves the
 * campaign: the whole log this server has must outlive that save.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { packText } from '@/utils/textPacking';

import { readCampaign, saveCampaign } from '../CampaignPersistenceService';

const LOG = Array.from({ length: 30 }, (_, sequence) => ({
  id: `event-${sequence}`,
  type: 'turn_started',
}));

function waiting(log: unknown, extra: Partial<ICombatOutcome> = {}) {
  return {
    matchId: 'battle-1',
    report: { matchId: 'battle-1', log },
    unitDeltas: [],
    ...extra,
  } as unknown as ICombatOutcome;
}

const WHOLE = waiting(LOG);
const PACKED = packText(JSON.stringify(LOG));
const DAMAGED = PACKED.slice(0, -5);
const CAMPAIGN = buildPopulatedCampaign();

/** Saves the campaign with this result waiting; what is stored afterwards. */
function save(outcome: ICombatOutcome, baseVersion: number, name = 'Company') {
  const campaign = {
    ...CAMPAIGN,
    name,
    pendingBattleOutcomes: [outcome],
    processedBattleIds: [],
  } as ICampaign;
  const saved = saveCampaign(
    buildSerializedCampaign(campaign, 'device', baseVersion + 1),
    baseVersion,
  );
  expect(saved.kind).toBe('ok');
  const stored = readCampaign(campaign.id);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  return stored.record.body;
}

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'unreadable-log-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(folder, 'test.db') }).initialize();
});
afterEach(async () => {
  resetSQLiteService();
  await rm(folder, { recursive: true, force: true });
});

it.each([
  ['a result without its log', waiting([], { unreadableLog: DAMAGED })],
  ['a packed log that cannot be read', waiting(DAMAGED)],
])('keeps the stored log over %s', (_, sent) => {
  save(WHOLE, 0);

  const body = save(sent, 1, 'New Name');

  expect(body.pendingBattleOutcomes).toEqual([WHOLE]);
  expect(body.name).toBe('New Name');
});

it('stores a packed log that can be read as the plain list', () => {
  save(WHOLE, 0);

  expect(save(waiting(PACKED), 1).pendingBattleOutcomes).toEqual([WHOLE]);
});

it('says that the log is missing when no copy has it', () => {
  const lost = waiting([], { unreadableLog: DAMAGED });
  save(lost, 0);

  expect(save(lost, 1).pendingBattleOutcomes).toEqual([lost]);
});
