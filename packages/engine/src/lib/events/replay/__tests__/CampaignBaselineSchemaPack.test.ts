/**
 * Campaign baseline schema pack contract (replay-safety PR 3).
 *
 * Pins: the pack's discriminants exactly equal the canonical campaign event
 * union (per the frozen schema-pack-inventory row for task/PR 3); every
 * variant has a valid fixture that parses at baseline v1 and a
 * missing/extra/ill-typed mutation matrix — including nested roster, pilot,
 * contract, salvage, and whole-snapshot payloads — that fails validation
 * rather than establishing support; unknown discriminants fail closed.
 *
 * U35j pins: an unknown extra field and an ill-typed or out-of-range
 * `sourceVersion` on a roster unit are refused; and the pipeline fingerprint
 * changes for, and only for, histories that hold a payload nesting the roster
 * unit.
 * What the producers write is parsed in the server's
 * JournalCampaignEventStore.campaignSchemaPack.test.ts.
 */

import type { CampaignEventType } from '@/types/campaign/CampaignSync';

import {
  INVALID_ROSTER_UNIT_SOURCE_VERSIONS,
  VALID_CAMPAIGN_EVENT_PAYLOADS,
} from '../__fixtures__/CampaignBaselineSchemaPack.fixture';
import {
  CAMPAIGN_BASELINE_EVENT_TYPES,
  CAMPAIGN_BASELINE_SCHEMA_PACK,
} from '../CampaignBaselineSchemaPack';
import {
  ReplaySchemaRegistry,
  UnsupportedReplayHistoryError,
} from '../ReplaySchemaRegistry';
import { refusal } from './CampaignBaselineSchemaPack.test-helpers';

/** The frozen task/PR-3 inventory row (schema-pack-inventory.md). */
const INVENTORY_CAMPAIGN_DISCRIMINANTS = [
  'CampaignDayAdvanced',
  'FundsChanged',
  'PilotHired',
  'ContractAccepted',
  'RosterUnitChanged',
  'SalvageAllocated',
  'ParticipantRemoved',
  'MissionForceChosen',
  'BattleResultRecorded',
  'CampaignSnapshotPublished',
] as const;

const LIVE_CAMPAIGN_DISCRIMINANTS = [
  ...INVENTORY_CAMPAIGN_DISCRIMINANTS,
  'CampaignMissionLaunched',
] as const;

type MutablePayload = Record<string, unknown>;

const clone = (value: unknown): MutablePayload =>
  JSON.parse(JSON.stringify(value)) as MutablePayload;

/**
 * Per-variant mutation matrix: one missing required field, one extra field,
 * one ill-typed field — several targeting nested shapes on purpose.
 */
const MUTATIONS: Readonly<
  Record<string, readonly ((payload: MutablePayload) => void)[]>
> = {
  CampaignMissionLaunched: [
    (p) => delete p['missionId'],
    (p) => delete p['missionMatchId'],
    (p) => delete p['acceptedHead'],
    (p) => delete p['deployingPlayerIds'],
    (p) => (p['unexpected'] = true),
    (p) => (p['missionId'] = 42),
    (p) => (p['missionMatchId'] = 42),
    (p) => (p['acceptedHead'] = 'root'),
    (p) => (p['deployingPlayerIds'] = [42]),
    (p) => delete (p['acceptedHead'] as MutablePayload)['branchId'],
    (p) => delete (p['acceptedHead'] as MutablePayload)['revision'],
    (p) => delete (p['acceptedHead'] as MutablePayload)['effectiveGeneration'],
    (p) => ((p['acceptedHead'] as MutablePayload)['unexpected'] = true),
    (p) => ((p['acceptedHead'] as MutablePayload)['branchId'] = 42),
    (p) => ((p['acceptedHead'] as MutablePayload)['revision'] = '4'),
    (p) => ((p['acceptedHead'] as MutablePayload)['revision'] = 1.5),
    (p) => ((p['acceptedHead'] as MutablePayload)['revision'] = -1),
    (p) => ((p['acceptedHead'] as MutablePayload)['effectiveGeneration'] = '2'),
    (p) => ((p['acceptedHead'] as MutablePayload)['effectiveGeneration'] = 1.5),
    (p) => ((p['acceptedHead'] as MutablePayload)['effectiveGeneration'] = -1),
  ],
  CampaignDayAdvanced: [
    (p) => delete p['newDay'],
    (p) => (p['unexpected'] = true),
    (p) => (p['newDay'] = 'twelve'),
  ],
  FundsChanged: [
    (p) => delete p['balance'],
    (p) => (p['unexpected'] = true),
    (p) => (p['delta'] = Number.NaN),
  ],
  PilotHired: [
    (p) => delete (p['pilot'] as MutablePayload)['name'],
    (p) => ((p['pilot'] as MutablePayload)['callsign'] = 'Black Widow'),
    (p) => (p['cost'] = '150000'),
  ],
  ContractAccepted: [
    (p) => delete (p['contract'] as MutablePayload)['employerFactionId'],
    (p) => ((p['contract'] as MutablePayload)['payout'] = 1),
    (p) => (p['contract'] = 'contract-1'),
  ],
  RosterUnitChanged: [
    (p) => delete (p['unit'] as MutablePayload)['designation'],
    (p) => (p['unexpected'] = true),
    (p) => ((p['unit'] as MutablePayload)['status'] = 'scrapped'),
  ],
  SalvageAllocated: [
    (p) => delete p['poolRemaining'],
    (p) => ((p['recoveredUnit'] as MutablePayload)['tonnage'] = 100),
    (p) => (p['recoveredUnit'] = 42),
  ],
  ParticipantRemoved: [
    (p) => delete p['participantId'],
    (p) => (p['unexpected'] = true),
    (p) => (p['reason'] = 42),
  ],
  BattleResultRecorded: [
    (p) => delete p['battleId'],
    (p) => (p['unexpected'] = true),
    (p) => (p['contractPay'] = '250000'),
  ],
  MissionForceChosen: [
    (p) => delete p['playerId'],
    (p) => (p['unexpected'] = true),
    (p) => (p['choice'] = 'reserve'),
  ],
  CampaignSnapshotPublished: [
    (p) => delete (p['state'] as MutablePayload)['salvagePool'],
    (p) => ((p['state'] as MutablePayload)['weather'] = 'clear'),
    (p) => {
      const units = (p['state'] as MutablePayload)[
        'rosterUnits'
      ] as MutablePayload;
      (units['unit-atlas-1'] as MutablePayload)['status'] = 7;
    },
  ],
};

describe('campaign baseline schema pack', () => {
  const registry = new ReplaySchemaRegistry({
    events: CAMPAIGN_BASELINE_SCHEMA_PACK,
  });

  it('registers discriminants exactly equal to the canonical campaign union', () => {
    const packTypes = [...CAMPAIGN_BASELINE_EVENT_TYPES].sort();
    expect(packTypes).toEqual([...LIVE_CAMPAIGN_DISCRIMINANTS].sort());
    expect(
      [...CAMPAIGN_BASELINE_SCHEMA_PACK.map((e) => e.eventType)].sort(),
    ).toEqual(packTypes);
    expect(Object.isFrozen(CAMPAIGN_BASELINE_SCHEMA_PACK)).toBe(true);
  });

  it.each(LIVE_CAMPAIGN_DISCRIMINANTS)(
    '%s parses its valid fixture at baseline v1 and round-trips deterministically',
    (eventType) => {
      const fixture = VALID_CAMPAIGN_EVENT_PAYLOADS[eventType];
      const first = registry.upcast(eventType, 1, fixture);
      const second = registry.upcast(eventType, 1, fixture);

      expect(first.eventType).toBe(eventType);
      expect(first.schemaVersion).toBe(1);
      expect(first.payload).toEqual(fixture);
      expect(second.payload).toEqual(first.payload);
      expect(Object.isFrozen(first.payload)).toBe(true);
    },
  );

  it.each(LIVE_CAMPAIGN_DISCRIMINANTS)(
    '%s rejects its missing/extra/ill-typed mutation matrix',
    (eventType) => {
      const mutations = MUTATIONS[eventType];
      expect(mutations.length).toBeGreaterThanOrEqual(3);
      for (const mutate of mutations) {
        const payload = clone(VALID_CAMPAIGN_EVENT_PAYLOADS[eventType]);
        mutate(payload);
        let code: string | null = null;
        try {
          registry.upcast(eventType, 1, payload);
        } catch (error) {
          if (error instanceof UnsupportedReplayHistoryError) code = error.code;
          else throw error;
        }
        expect(code).toBe('invalid-payload');
      }
    },
  );

  it('fails closed on unknown discriminants and unknown versions', () => {
    expect(() => registry.upcast('CampaignRenamed', 1, {})).toThrow(
      UnsupportedReplayHistoryError,
    );
    expect(() =>
      registry.upcast(
        'FundsChanged',
        2,
        VALID_CAMPAIGN_EVENT_PAYLOADS['FundsChanged'],
      ),
    ).toThrow(UnsupportedReplayHistoryError);
  });

  it('fingerprints the campaign pipeline deterministically', () => {
    const versions = LIVE_CAMPAIGN_DISCRIMINANTS.map((eventType) => ({
      eventType,
      schemaVersion: 1,
    }));
    const fingerprint = registry.fingerprintPipeline(versions);
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(registry.fingerprintPipeline([...versions].reverse())).toBe(
      fingerprint,
    );
  });
});

/** The payloads that nest the roster unit. */
const ROSTER_UNIT_EVENT_TYPES = [
  'RosterUnitChanged',
  'SalvageAllocated',
  'CampaignSnapshotPublished',
] as const satisfies readonly CampaignEventType[];

type RosterUnitEventType = (typeof ROSTER_UNIT_EVENT_TYPES)[number];

/** Where each valid fixture holds its pinned roster unit. */
const ROSTER_UNIT_PATHS: Readonly<
  Record<RosterUnitEventType, readonly string[]>
> = {
  RosterUnitChanged: ['unit'],
  SalvageAllocated: ['recoveredUnit'],
  CampaignSnapshotPublished: ['state', 'rosterUnits', 'unit-atlas-1'],
};

/**
 * A deep copy of `eventType`'s valid fixture whose pinned roster unit has
 * `sourceVersion` set to `value`.
 */
function withSourceVersion(
  eventType: RosterUnitEventType,
  value: unknown,
): MutablePayload {
  const payload = clone(VALID_CAMPAIGN_EVENT_PAYLOADS[eventType]);
  const unit = ROSTER_UNIT_PATHS[eventType].reduce<MutablePayload>(
    (node, key) => node[key] as MutablePayload,
    payload,
  );
  unit['sourceVersion'] = value;
  return payload;
}

describe('campaign baseline schema pack: roster units production writes', () => {
  const registry = new ReplaySchemaRegistry({
    events: CAMPAIGN_BASELINE_SCHEMA_PACK,
  });
  it('still refuses an unknown extra field on a roster unit', () => {
    const payload = clone(VALID_CAMPAIGN_EVENT_PAYLOADS['RosterUnitChanged']);
    (payload['unit'] as MutablePayload)['tonnage'] = 100;

    expect(refusal('RosterUnitChanged', payload)).toEqual([
      { code: 'unrecognized_keys', path: ['unit'], keys: ['tonnage'] },
    ]);
  });

  it.each(
    ROSTER_UNIT_EVENT_TYPES.flatMap((eventType) =>
      INVALID_ROSTER_UNIT_SOURCE_VERSIONS.map(
        (value) => [eventType, value] as const,
      ),
    ),
  )('%s refuses sourceVersion %p', (eventType, value) => {
    const issues = refusal(eventType, withSourceVersion(eventType, value));

    expect(issues?.map((issue) => issue.path)).toEqual([
      [...ROSTER_UNIT_PATHS[eventType], 'sourceVersion'],
    ]);
    let code: string | null = null;
    try {
      registry.upcast(eventType, 1, withSourceVersion(eventType, value));
    } catch (error) {
      if (error instanceof UnsupportedReplayHistoryError) code = error.code;
      else throw error;
    }
    expect(code).toBe('invalid-payload');
  });

  it('changes the pipeline fingerprint for, and only for, histories holding a roster unit', () => {
    // The registrations as they stood before the roster unit gained
    // sourceVersion: every schema id was campaign.<type>.v1.
    const before = new ReplaySchemaRegistry({
      events: CAMPAIGN_BASELINE_SCHEMA_PACK.map((registration) => ({
        ...registration,
        schemas: registration.schemas.map((schema) => ({
          ...schema,
          schemaId: `campaign.${registration.eventType}.v1`,
        })),
      })),
    });
    // A history holding each given type once, at stored version 1.
    const history = (types: readonly string[]) =>
      types.map((eventType) => ({ eventType, schemaVersion: 1 }));
    const untouched = CAMPAIGN_BASELINE_EVENT_TYPES.filter(
      (eventType) =>
        !(ROSTER_UNIT_EVENT_TYPES as readonly string[]).includes(eventType),
    );

    expect(registry.fingerprintPipeline(history(untouched))).toBe(
      before.fingerprintPipeline(history(untouched)),
    );
    for (const eventType of ROSTER_UNIT_EVENT_TYPES) {
      expect(registry.fingerprintPipeline(history([eventType]))).not.toBe(
        before.fingerprintPipeline(history([eventType])),
      );
    }
  });
});
