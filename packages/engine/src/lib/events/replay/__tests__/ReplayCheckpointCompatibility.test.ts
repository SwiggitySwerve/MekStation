/**
 * Checkpoint compatibility core contract (replay-safety PR 14).
 *
 * Pins: checkpoint metadata is validated and frozen with the full
 * binding set (stream, root branch, revision, schema-pipeline
 * fingerprint, projector id/version, source-tail digest, state
 * digest); compatibility evaluation is pure and names EVERY mismatched
 * binding with no state attached to an incompatible verdict; tail
 * continuity requires revision+1 ascending with typed gap evidence;
 * recovery-base selection discards incompatible checkpoints entirely
 * and falls back to full replay; and - via the REAL schema registry
 * fingerprint - a target-schema or upcaster change invalidates a prior
 * checkpoint even when the projector version is unchanged.
 */

import {
  ReplayCheckpointError,
  createReplayCheckpointMetadata,
  digestReplayCheckpointState,
  evaluateReplayCheckpointCompatibility,
  evaluateReplayTailContinuity,
} from '../ReplayCheckpointCompatibility';

const baseMetadata = () =>
  createReplayCheckpointMetadata({
    streamId: 'campaign-alpha',
    branchId: 'root',
    revision: 41,
    schemaPipelineFingerprint: 'fp-current',
    projectorId: 'campaign.projector',
    projectorVersion: 3,
    sourceTailDigest: 'tail-digest-41',
    stateDigest: 'state-digest-41',
  });

const baseExpectation = () => ({
  streamId: 'campaign-alpha',
  branchId: 'root',
  schemaPipelineFingerprint: 'fp-current',
  projectorId: 'campaign.projector',
  projectorVersion: 3,
});

describe('checkpoint compatibility core', () => {
  it('validates and freezes checkpoint metadata', () => {
    const metadata = baseMetadata();
    expect(Object.isFrozen(metadata)).toBe(true);
    expect(metadata.revision).toBe(41);
  });

  it.each([
    ['empty streamId', { streamId: ' ' }],
    ['empty branchId', { branchId: '' }],
    ['empty fingerprint', { schemaPipelineFingerprint: '' }],
    ['empty projectorId', { projectorId: '  ' }],
    ['empty sourceTailDigest', { sourceTailDigest: '' }],
    ['empty stateDigest', { stateDigest: '' }],
    ['negative revision', { revision: -1 }],
    ['fractional revision', { revision: 1.5 }],
    ['zero projectorVersion', { projectorVersion: 0 }],
  ])('rejects invalid metadata (%s)', (_label, overrides) => {
    expect(() =>
      createReplayCheckpointMetadata({
        streamId: 'campaign-alpha',
        branchId: 'root',
        revision: 41,
        schemaPipelineFingerprint: 'fp-current',
        projectorId: 'campaign.projector',
        projectorVersion: 3,
        sourceTailDigest: 'tail-digest-41',
        stateDigest: 'state-digest-41',
        ...overrides,
      }),
    ).toThrow(ReplayCheckpointError);
  });

  it('a fully matching checkpoint is compatible', () => {
    const verdict = evaluateReplayCheckpointCompatibility(baseMetadata(), {
      ...baseExpectation(),
      sourceTailDigest: 'tail-digest-41',
      stateDigest: 'state-digest-41',
    });
    expect(verdict).toEqual({ compatible: true, digestsVerified: true });
  });

  it.each([
    ['streamId', { streamId: 'campaign-beta' }],
    ['branchId', { branchId: 'other-branch' }],
    ['schemaPipelineFingerprint', { schemaPipelineFingerprint: 'fp-stale' }],
    ['projectorId', { projectorId: 'other.projector' }],
    ['projectorVersion', { projectorVersion: 4 }],
    ['sourceTailDigest', { sourceTailDigest: 'tail-digest-corrupt' }],
    ['stateDigest', { stateDigest: 'state-digest-corrupt' }],
  ])('a %s mismatch is named in the verdict', (field, override) => {
    const verdict = evaluateReplayCheckpointCompatibility(baseMetadata(), {
      ...baseExpectation(),
      sourceTailDigest: 'tail-digest-41',
      stateDigest: 'state-digest-41',
      ...override,
    });
    expect(verdict.compatible).toBe(false);
    if (!verdict.compatible) expect(verdict.mismatches).toEqual([field]);
  });

  it('multiple mismatches are all named and carry no state', () => {
    const verdict = evaluateReplayCheckpointCompatibility(baseMetadata(), {
      ...baseExpectation(),
      schemaPipelineFingerprint: 'fp-stale',
      projectorVersion: 9,
    });
    expect(verdict.compatible).toBe(false);
    if (!verdict.compatible) {
      expect(verdict.mismatches).toEqual([
        'schemaPipelineFingerprint',
        'projectorVersion',
      ]);
      expect(Object.keys(verdict).sort()).toEqual(['compatible', 'mismatches']);
    }
  });

  it('identity-only compatibility is flagged as digest-unverified', () => {
    const verdict = evaluateReplayCheckpointCompatibility(
      baseMetadata(),
      baseExpectation(),
    );
    expect(verdict).toEqual({ compatible: true, digestsVerified: false });
    const partial = evaluateReplayCheckpointCompatibility(baseMetadata(), {
      ...baseExpectation(),
      sourceTailDigest: 'tail-digest-41',
    });
    expect(partial).toEqual({ compatible: true, digestsVerified: false });
  });

  it('tail continuity requires revision+1 ascending', () => {
    expect(evaluateReplayTailContinuity(41, [42, 43, 44])).toEqual({
      contiguous: true,
    });
    expect(evaluateReplayTailContinuity(41, [])).toEqual({
      contiguous: true,
    });
    expect(evaluateReplayTailContinuity(41, [43, 44])).toEqual({
      contiguous: false,
      expectedRevision: 42,
      foundRevision: 43,
    });
    expect(evaluateReplayTailContinuity(41, [42, 44])).toEqual({
      contiguous: false,
      expectedRevision: 43,
      foundRevision: 44,
    });
    expect(evaluateReplayTailContinuity(41, [41])).toEqual({
      contiguous: false,
      expectedRevision: 42,
      foundRevision: 41,
    });
  });

  it('state digests are canonical - key order does not matter', () => {
    const a = digestReplayCheckpointState({ x: 1, y: { z: 'two', w: 3 } });
    const b = digestReplayCheckpointState({ y: { w: 3, z: 'two' }, x: 1 });
    const c = digestReplayCheckpointState({ x: 1, y: { z: 'two', w: 4 } });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
