import type {
  ICommandCommitResult,
  ICommandReason,
  ICommandStateSummary,
  ICommandSubjectRef,
} from '@/types/command-screen';

import { projectCommandResultForPlayer } from '../commandScreenProjection';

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

const gmNote = 'Correcting a missed crit from the previous turn.';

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
  privateMetadata: { gmNote },
  resultingState: summary('after gm correction'),
  ledgerRef: 'ledger-1',
  diagnosticEvent: 'command_gm_intervention_committed',
  committedAt: '2026-06-30T00:01:00.000Z',
  ...overrides,
});

describe('projectCommandResultForPlayer', () => {
  it('reports drift for stale previews without exposing GM-only fields', () => {
    const commit = makeCommit({
      status: 'drift',
      rejectionReason: reason('preview-state-stale', 'stale'),
      diagnosticEvent: 'command_commit_drift_detected',
    });

    const playerResult = projectCommandResultForPlayer(commit);
    expect(playerResult).toMatchObject({
      status: 'drift',
      rejectionReason: reason('preview-state-stale', 'stale'),
      diagnosticEvent: 'command_commit_drift_detected',
    });
    expect(JSON.stringify(playerResult)).not.toContain(gmNote);
    expect(playerResult).not.toHaveProperty('privateMetadata');
    expect(playerResult).not.toHaveProperty('authority');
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
    expect(playerResult).not.toHaveProperty('privateMetadata');
    expect(playerResult).not.toHaveProperty('authority');
  });
});
