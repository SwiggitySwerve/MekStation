/**
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { randomBytes } from 'node:crypto';

import {
  deleteCampaign,
  listCampaignSummaries,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

import {
  restart,
  withSoloDatabase,
  nondefault,
  defaults,
} from '../../battle/__tests__/soloFixture';
import { executeSoloCampaignCommand } from '../campaignCommandPipeline';
import { readSoloSource, soloDatabase } from '../soloAuthority';
import { enrollSoloWorkspace, registerSoloWorkspace } from '../soloWorkspace';

withSoloDatabase();
const input = {
  name: 'Red Thunder',
  description: '',
  campaignType: CampaignType.MERCENARY,
  selectedPreset: CampaignPreset.STANDARD,
  selectedUnits: [
    {
      id: 'roster-1',
      name: 'Atlas AS7-D',
      unitRef: 'atlas-as7-d',
      tonnage: 100,
    },
  ],
  selectedPilots: [{ id: 'alpha', name: 'A' }],
  pilotAssignments: {},
  selection: nondefault,
};

it.each(['journal', 'snapshot'] as const)(
  'enrolls once on %s and refuses forged authority or an unverified whole-record change',
  (mode) => {
    const access = {
      campaignId: 'enroll-one',
      credential: randomBytes(32).toString('hex'),
    };
    const current = () => readSoloSource(soloDatabase(), access);
    enrollSoloWorkspace(access, input, mode);
    const source = current();
    expect(source.selection).toEqual({ ...nondefault, revision: 1 });
    expect(source.head.kind).toBe(mode === 'journal' ? 'head' : 'snapshot');
    expect(JSON.stringify(source.record)).not.toContain(access.credential);
    expect(listCampaignSummaries().summaries).toMatchObject([
      { id: access.campaignId, solo: { personnel: 1, forces: 1, missions: 0 } },
    ]);
    restart();
    enrollSoloWorkspace(access, input, mode);
    expect(current()).toEqual(source);
    expect(() =>
      enrollSoloWorkspace(access, { ...input, name: 'Impostor' }, mode),
    ).toThrow(/different/);
    expect(() =>
      enrollSoloWorkspace(
        { ...access, credential: '1'.repeat(64) },
        input,
        mode,
      ),
    ).toThrow(/owner/);
    expect(getPilotRepository().list()).toHaveLength(1);
    const { record } = source;
    const forged = {
      ...record,
      body: {
        ...record.body,
        processedBattleIds: ['fake'],
        rosterProjection: undefined,
      },
    };
    expect(saveCampaign(forged, record.version).kind).toBe('conflict');
    expect(deleteCampaign(access.campaignId)).toMatchObject({
      kind: 'blocked',
    });
    expect(current()).toEqual(source);
    const rule = executeSoloCampaignCommand(access, {
      kind: 'SetHouseRules',
      expected: source.head,
      commandId: 'reset',
      selection: defaults,
    });
    expect(current().selection).toEqual(rule.selection);
    expect(current().record.version).toBe(record.version + 1);
    expect(() => registerSoloWorkspace(access, 'a'.repeat(64))).toThrow(
      /transaction/,
    );
  },
);
it('rolls back pilots, enrollment and journal if the workspace cannot be registered', () => {
  const access = {
    campaignId: 'enroll-two',
    credential: randomBytes(32).toString('hex'),
  };
  const db = soloDatabase();
  db.exec('CREATE TABLE solo_campaign_workspaces (invalid TEXT NOT NULL)');
  expect(() => enrollSoloWorkspace(access, input, 'journal')).toThrow();
  expect(getPilotRepository().list()).toHaveLength(0);
  expect(listCampaignSummaries().summaries).toEqual([]);
  expect(
    db.prepare('SELECT count(*) AS n FROM event_journal_stream_heads').get(),
  ).toEqual({ n: 0 });
});
