import type {
  ICommandCommitResult,
  ICommandReason,
  ICommandStateSummary,
  ICommandSubjectRef,
} from '@/types/command-screen';

import {
  buildCommitDiagnosticMetadata,
  projectCommandResultForPlayer,
} from '../commandScreenProjection';

const subject: ICommandSubjectRef = {
  id: 'unit-atlas-1',
  type: 'unit',
  label: 'Atlas AS7-D',
};

const summary = (label: string): ICommandStateSummary => ({
  label,
  entityRefs: [subject],
  fields: {
    heat: 0,
    location: '0505',
  },
});

const reason = (
  code: string,
  kind: ICommandReason['kind'],
  severity: ICommandReason['severity'] = 'error',
): ICommandReason => ({
  code,
  kind,
  severity,
  message: code,
  affectedRefs: [subject],
});

const makeCommit = (
  overrides: Partial<
    ICommandCommitResult<{ summary: string }, { gmNote: string }>
  > = {},
): ICommandCommitResult<{ summary: string }, { gmNote: string }> => ({
  commandId: 'gm.set-damage',
  previewId: 'preview-gm-1',
  domain: 'combat',
  status: 'committed',
  authority: 'host-gm',
  subjectRefs: [subject],
  publicEffect: {
    summary: 'Atlas damage corrected.',
  },
  privateMetadata: {
    gmNote: 'Correcting a missed crit from the previous turn.',
  },
  resultingState: summary('after gm correction'),
  ledgerRef: 'ledger-1',
  diagnosticEvent: 'command_gm_intervention_committed',
  committedAt: '2026-06-30T00:01:00.000Z',
  ...overrides,
});

describe('command screen projection helpers', () => {
  it('treats stale previews as drift-risk rejections', () => {
    const commit = makeCommit({
      status: 'drift',
      rejectionReason: reason('preview-state-stale', 'stale'),
      diagnosticEvent: 'command_commit_drift_detected',
    });

    expect(buildCommitDiagnosticMetadata(commit)).toMatchObject({
      status: 'drift',
      reasonCodes: ['preview-state-stale'],
      userVisibleStateChanged: false,
    });
  });

  it('projects GM-private command results to player-safe records', () => {
    const result = makeCommit();
    const playerResult = projectCommandResultForPlayer(result);

    expect(playerResult).toEqual({
      commandId: 'gm.set-damage',
      previewId: 'preview-gm-1',
      domain: 'combat',
      status: 'committed',
      subjectRefs: [subject],
      publicEffect: {
        summary: 'Atlas damage corrected.',
      },
      rejectionReason: undefined,
      resultingState: summary('after gm correction'),
      ledgerRef: 'ledger-1',
      diagnosticEvent: 'command_gm_intervention_committed',
      committedAt: '2026-06-30T00:01:00.000Z',
    });
    expect('privateMetadata' in playerResult).toBe(false);
    expect(buildCommitDiagnosticMetadata(result)).toMatchObject({
      userVisibleStateChanged: true,
    });
  });
});
