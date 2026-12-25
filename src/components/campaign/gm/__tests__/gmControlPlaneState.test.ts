/**
 * The GM control plane's preview / approve / manual-takeover state (K11): one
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
    conflicts:
      status === 'requires-manual-takeover'
        ? [
            {
              code: 'conflict',
              message: 'Needs a GM.',
              affectedRefs: [],
              requiresManualTakeover: true,
            },
          ]
        : [],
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
      { type: 'manual-recorded', token: 1, conflicts: [] },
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

  it('only approves a ready preview and only takes over a conflicted one', () => {
    const conflicted = run(generated(previewOf('requires-manual-takeover')));
    const ready = run(generated());

    expect(
      reduceGmControlPlane(conflicted, { type: 'approve-started', token: 1 }),
    ).toBe(conflicted);
    expect(
      reduceGmControlPlane(ready, {
        type: 'manual-recorded',
        token: 1,
        conflicts: [],
      }),
    ).toBe(ready);
    expect(viewGmControl(conflicted.control)).toMatchObject({
      canApprove: false,
      canTakeManualControl: true,
    });
  });

  it('records a manual takeover once per preview', () => {
    const manual = run(generated(previewOf('requires-manual-takeover')), {
      type: 'manual-recorded',
      token: 1,
      conflicts: ['Needs a GM.'],
    });

    expect(
      reduceGmControlPlane(manual, {
        type: 'manual-recorded',
        token: 1,
        conflicts: ['Needs a GM.'],
      }),
    ).toBe(manual);
    expect(viewGmControl(manual.control)).toMatchObject({
      status: 'Manual takeover recorded.',
      canTakeManualControl: false,
      manualTakeover: {
        reason: 'Manual takeover selected; no campaign state changed.',
        conflicts: ['Needs a GM.'],
      },
    });
  });
});
