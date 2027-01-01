/**
 * The GM control plane's preview / approve state (K11): one
 * discriminated union, one transition map, and a token per preview so a stale
 * or duplicate control action is refused (the reducer returns the same state).
 */

import type { GmLedgerPreview } from '../GmCampaignInterventionControlPlane.helpers';

import {
  INITIAL_GM_CONTROL_PLANE_STATE,
  reduceGmControlPlane,
  viewGmControl,
  type GmControlAction,
  type IGmControlPlaneState,
} from '../gmControlPlaneState';

function previewOf(
  status: GmLedgerPreview['status'] = 'ready',
  interventionId = 'gm-preview',
): GmLedgerPreview {
  return {
    interventionId,
    status,
    domain: 'economy',
    kind: 'undo',
    actorId: 'gm',
    targetRefs: [],
    affectedStateRefs: [],
    projectedEvents: [],
    conflicts: [],
  };
}

function run(...actions: readonly GmControlAction[]): IGmControlPlaneState {
  return actions.reduce(reduceGmControlPlane, INITIAL_GM_CONTROL_PLANE_STATE);
}

const generated = (preview = previewOf()): GmControlAction => ({
  type: 'preview-generated',
  preview,
});

describe('gmControlPlaneState', () => {
  it('walks previewed -> approving -> applied under the preview token', () => {
    const applied = run(
      generated(),
      { type: 'approve-started', token: 1 },
      { type: 'approve-applied', token: 1 },
    );

    expect(applied.control.kind).toBe('applied');
    expect(viewGmControl(applied.control)).toMatchObject({
      status: 'Approved and applied to campaign state.',
      canApprove: false,
      canGenerate: true,
      approvedApplied: true,
    });
  });

  it('refuses every action carrying a stale token', () => {
    const second = run(generated(), generated());

    for (const action of [
      { type: 'approve-started', token: 1 },
      { type: 'approve-blocked', token: 1, reason: 'stale' },
    ] as const) {
      expect(reduceGmControlPlane(second, action)).toBe(second);
    }

    const approving = reduceGmControlPlane(second, {
      type: 'approve-started',
      token: 2,
    });
    for (const action of [
      { type: 'approve-applied', token: 1 },
      { type: 'approve-refused', token: 1, reason: 'stale' },
      { type: 'approve-unconfirmed', token: 1, reason: 'stale' },
      { type: 'approve-failed', token: 1, reason: 'stale' },
    ] as const) {
      expect(reduceGmControlPlane(approving, action)).toBe(approving);
    }
  });

  it('keeps a failed apply terminal for its preview', () => {
    const failed = run(
      generated(),
      { type: 'approve-started', token: 1 },
      { type: 'approve-failed', token: 1, reason: 'disk full' },
    );

    expect(
      reduceGmControlPlane(failed, { type: 'approve-started', token: 1 }),
    ).toBe(failed);
    expect(viewGmControl(failed.control)).toMatchObject({
      status: 'Apply failed.',
      canApprove: false,
      canGenerate: true,
    });
    expect(viewGmControl(failed.control).reason).toContain('disk full');
  });

  it('does not advise a new preview for an approval that is not confirmed', () => {
    const unconfirmed = run(
      generated(),
      { type: 'approve-started', token: 1 },
      { type: 'approve-unconfirmed', token: 1, reason: 'Ask the host.' },
    );

    expect(
      reduceGmControlPlane(unconfirmed, { type: 'approve-started', token: 1 }),
    ).toBe(unconfirmed);
    expect(viewGmControl(unconfirmed.control)).toMatchObject({
      status: 'Not confirmed by the co-op host.',
      reason: 'Ask the host.',
      canApprove: false,
      canGenerate: true,
    });
  });

  it('does not approve a blocked preview', () => {
    const blocked = run(generated(previewOf('blocked')));

    expect(
      reduceGmControlPlane(blocked, { type: 'approve-started', token: 1 }),
    ).toBe(blocked);
    expect(viewGmControl(blocked.control)).toMatchObject({
      canApprove: false,
      canGenerate: true,
    });
  });
});
