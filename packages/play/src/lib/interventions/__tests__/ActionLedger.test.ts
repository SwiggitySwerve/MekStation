import type {
  IActionLedgerRecord,
  IInterventionLedgerRecord,
  IGmPrivateMetadata,
  IGmPublicEffect,
} from '@/types/interventions';

import { ActionLedger } from '../ActionLedger';

interface TestDomainPayload {
  readonly delta: number;
}

const makeGmInterventionRecord = (): IInterventionLedgerRecord<
  IGmPrivateMetadata,
  IGmPublicEffect,
  TestDomainPayload
> => ({
  id: 'gm-int-1',
  domain: 'combat',
  kind: 'fix',
  status: 'approved',
  actorId: 'gm-1',
  targetRefs: ['unit:atlas-1'],
  causedBy: ['normal-action-1'],
  supersedes: ['normal-action-1'],
  privateMetadata: {
    reason: 'GM-only damage correction.',
    defaultOutcome: 'The target would remain destroyed.',
    hiddenNotes: 'Hidden objective state stays private.',
    manualTakeoverNotes: 'GM chose the least disruptive repair.',
  },
  publicEffect: {
    summary: 'Atlas damage corrected.',
    changedStateRefs: ['unit:atlas-1', 'armor:center-torso'],
  },
  domainPayload: {
    delta: 4,
  },
  previewId: 'preview-gm-int-1',
  subjectIds: ['unit:atlas-1', 'armor:center-torso'],
  beforeSummary: 'Atlas CT armor 8',
  afterSummary: 'Atlas CT armor 12',
  resultingStateSummary: 'Atlas damage corrected.',
  redactionPolicy: 'gm-private-metadata',
  createdAt: '2026-06-22T00:00:00.000Z',
  approvedAt: '2026-06-22T00:01:00.000Z',
});

describe('ActionLedger', () => {
  it('keeps approved GM interventions in append order', () => {
    const ledger = new ActionLedger();

    ledger.appendGmInterventionRecord({
      ...makeGmInterventionRecord(),
      id: 'gm-int-0',
    });
    const gmAction = ledger.appendGmInterventionRecord(
      makeGmInterventionRecord(),
    );

    expect(gmAction).toMatchObject({
      sequence: 2,
      recordKind: 'gm-intervention',
      actorRole: 'gm',
      action: 'fix',
      interventionRecordId: 'gm-int-1',
      previewId: 'preview-gm-int-1',
      subjectIds: ['unit:atlas-1', 'armor:center-torso'],
      beforeSummary: 'Atlas CT armor 8',
      afterSummary: 'Atlas CT armor 12',
      resultingStateSummary: 'Atlas damage corrected.',
      redactionPolicy: 'gm-private-metadata',
      causedBy: ['normal-action-1'],
      supersedes: ['normal-action-1'],
    });
    expect(ledger.getRecords().map((record) => record.id)).toEqual([
      'action:gm-int-0',
      'action:gm-int-1',
    ]);
  });

  it('projects player-safe output without GM-private metadata', () => {
    const ledger = new ActionLedger();
    ledger.appendGmInterventionRecord(makeGmInterventionRecord());

    const playerProjection = ledger.projectForPlayer<IGmPublicEffect>();
    const gmProjection = ledger.projectForGm<
      IGmPublicEffect,
      IGmPrivateMetadata,
      TestDomainPayload
    >();

    expect(playerProjection).toHaveLength(1);
    expect(playerProjection[0]).toMatchObject({
      id: 'action:gm-int-1',
      publicEffect: {
        summary: 'Atlas damage corrected.',
        changedStateRefs: ['unit:atlas-1', 'armor:center-torso'],
      },
      previewId: 'preview-gm-int-1',
      subjectIds: ['unit:atlas-1', 'armor:center-torso'],
      beforeSummary: 'Atlas CT armor 8',
      afterSummary: 'Atlas CT armor 12',
      resultingStateSummary: 'Atlas damage corrected.',
      redactionPolicy: 'gm-private-metadata',
    });
    expect(JSON.stringify(playerProjection)).not.toContain(
      'GM-only damage correction',
    );
    expect(JSON.stringify(playerProjection)).not.toContain(
      'Hidden objective state',
    );
    expect(JSON.stringify(playerProjection)).not.toContain(
      'least disruptive repair',
    );

    expect(gmProjection[0].privateMetadata).toMatchObject({
      reason: 'GM-only damage correction.',
      defaultOutcome: 'The target would remain destroyed.',
      hiddenNotes: 'Hidden objective state stays private.',
      manualTakeoverNotes: 'GM chose the least disruptive repair.',
    });
    expect(gmProjection[0].domainPayload).toEqual({
      delta: 4,
    });
  });

  it('returns copies so callers cannot mutate the ledger through record reads', () => {
    const ledger = new ActionLedger();

    ledger.appendGmInterventionRecord(makeGmInterventionRecord());

    const records = ledger.getRecords() as IActionLedgerRecord[];
    records.pop();

    expect(ledger.getRecords()).toHaveLength(1);

    const [record] = ledger.getRecords() as IActionLedgerRecord[];
    expect(Object.isFrozen(record)).toBe(true);
    expect(Object.isFrozen(record.targetRefs)).toBe(true);
  });

  it('returns immutable player and GM projections that cannot mutate canonical records', () => {
    const ledger = new ActionLedger();
    ledger.appendGmInterventionRecord(makeGmInterventionRecord());

    const playerProjection = ledger.projectForPlayer<IGmPublicEffect>();
    const gmProjection = ledger.projectForGm<
      IGmPublicEffect,
      IGmPrivateMetadata,
      TestDomainPayload
    >();

    expect(Object.isFrozen(playerProjection[0])).toBe(true);
    expect(Object.isFrozen(playerProjection[0].targetRefs)).toBe(true);
    expect(Object.isFrozen(gmProjection[0])).toBe(true);
  });
});
