import { act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type {
  IGmCascadePreview,
  IGmPrivateMetadata,
  IGmPublicEffect,
  IPlayerVisibleInterventionRecord,
} from '@/types/interventions';

import { createDemoSession } from '@/__fixtures__/gameplay';
import {
  capturePreviewFreshness,
  validateGmCascadePreviewFreshness,
} from '@/lib/interventions/GmCascadePreviewFreshness';
import { useGameplayStore } from '@/stores/useGameplayStore';

import * as H from './TacticalActionDock.test-helpers';

const { GamePhase, TacticalActionDock, fireEvent, makeCtx, render, screen } = H;

type GmPreview = IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>;

function makePreview(overrides: Partial<GmPreview> = {}): GmPreview {
  return {
    interventionId: 'gm-preview-1',
    status: 'ready',
    domain: 'combat',
    kind: 'fix',
    actorId: 'gm-1',
    targetRefs: ['unit:atlas-1'],
    affectedStateRefs: ['unit:atlas-1', 'unit:atlas-1:damage'],
    privateMetadata: {
      reason: 'Secret GM correction reason.',
      defaultOutcome: 'The original hit would stand.',
      hiddenNotes: 'Hidden ambush branch.',
      manualTakeoverNotes: 'Use manual takeover if armor mapping changed.',
    },
    publicEffect: {
      summary: 'Atlas damage corrected by the GM.',
      changedStateRefs: ['unit:atlas-1:damage'],
    },
    projectedEvents: [],
    conflicts: [],
    ...overrides,
  };
}

function makePlayerLogRecord(
  overrides: Partial<IPlayerVisibleInterventionRecord<IGmPublicEffect>> = {},
): IPlayerVisibleInterventionRecord<IGmPublicEffect> {
  return {
    id: 'record-1',
    domain: 'combat',
    kind: 'fix',
    status: 'approved',
    actorId: 'gm-1',
    targetRefs: ['unit:atlas-1'],
    publicEffect: {
      summary: 'Atlas damage corrected by the GM.',
      changedStateRefs: ['unit:atlas-1:damage'],
    },
    createdAt: '2026-06-20T07:00:00.000Z',
    approvedAt: '2026-06-20T07:01:00.000Z',
    ...overrides,
  };
}

describe('TacticalActionDock GM intervention surface', () => {
  it('asks for a new preview with each value the GM enters', async () => {
    const user = userEvent.setup();
    const previewFor = jest.fn(() => makePreview());
    useGameplayStore.setState({
      session: {
        ...createDemoSession(),
        currentState: {
          ...createDemoSession().currentState,
          units: {
            'unit-player-1': {
              ...createDemoSession().currentState.units['unit-player-1'],
              id: 'unit-player-1',
              heat: 3,
            },
          },
        },
      },
    });
    render(
      <TacticalActionDock
        ctx={{ ...makeCtx(), selectedUnitId: 'unit-player-1' }}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview: previewFor }}
      />,
    );
    await user.click(screen.getByTestId('command-btn-gm.set-heat-ammo'));
    const heat = screen.getByTestId('gm-value-heat');
    expect(heat).toHaveValue(3);
    fireEvent.change(heat, { target: { value: '11' } });
    expect(previewFor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correction: {
          family: 'heat-ammo',
          unitId: 'unit-player-1',
          heat: 11,
        },
      }),
    );
    expect(screen.getByTestId('gm-value-heat')).toHaveValue(11);
    useGameplayStore.setState({ session: null });
  });

  function openGmCommand(commandId: string) {
    const previewFor = jest.fn(() => makePreview());
    const demo = createDemoSession();
    useGameplayStore.setState({
      session: {
        ...demo,
        currentState: {
          ...demo.currentState,
          units: {
            'unit-player-1': {
              ...demo.currentState.units['unit-player-1'],
              id: 'unit-player-1',
              armor: { head: 9, center_torso_rear: 6 },
              structure: { head: 3, center_torso: 16 },
              ammoState: Object.fromEntries(
                [4, 5].map((remainingRounds, index) => [
                  `left_torso-${index}-ac-20-ammo`,
                  {
                    binId: `left_torso-${index}-ac-20-ammo`,
                    weaponType: 'ac-20',
                    location: 'left_torso',
                    remainingRounds,
                    maxRounds: 5,
                    isExplosive: true,
                  },
                ]),
              ),
            },
          },
          objectives: {
            '1,0': {
              id: 'objective-1',
              hexKey: '1,0',
              objectiveType: 'capture',
              owningSide: 'neutral',
              controlSide: 'neutral',
              controlRule: 'sole-occupancy',
              holdTurnsRequired: 3,
              holdProgress: 1,
            },
          },
        },
      },
    });
    render(
      <TacticalActionDock
        ctx={{ ...makeCtx(), selectedUnitId: 'unit-player-1' }}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview: previewFor }}
      />,
    );
    fireEvent.click(screen.getByTestId(`command-btn-${commandId}`));
    return previewFor;
  }
  const choose = (name: string, value: string) =>
    fireEvent.change(screen.getByTestId(`gm-value-${name}`), {
      target: { value },
    });

  it('fills armor and structure from the chosen location', () => {
    const previewFor = openGmCommand('gm.set-damage');
    expect(screen.getByRole('option', { name: 'Head' })).toBeInTheDocument();
    choose('location', 'center_torso_rear');
    expect(screen.getByLabelText('Armor')).toHaveValue(6);
    expect(screen.getByLabelText('Structure')).toHaveValue(16);
    choose('armor', '2');
    expect(previewFor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correction: {
          family: 'damage-critical',
          unitId: 'unit-player-1',
          armor: { center_torso_rear: 2 },
          structure: { center_torso: 16 },
        },
      }),
    );
  });

  it('lists the ammunition bins and asks for the rounds of one', () => {
    const previewFor = openGmCommand('gm.set-heat-ammo');
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual([
      'AC/20 Ammo, Left Torso, 4 of 5 rounds',
      'AC/20 Ammo, Left Torso (2), 5 of 5 rounds',
    ]);
    choose('bin', 'left_torso-1-ac-20-ammo');
    expect(screen.getByLabelText('Rounds')).toHaveValue(5);
    choose('rounds', '2');
    expect(previewFor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correction: {
          family: 'heat-ammo',
          unitId: 'unit-player-1',
          ammoState: {
            'left_torso-1-ac-20-ammo': expect.objectContaining({
              remainingRounds: 2,
            }),
          },
        },
      }),
    );
    // One correction at a time: the other field goes back to what is so.
    choose('heat', '7');
    expect(screen.getByLabelText('Rounds')).toHaveValue(5);
    expect(previewFor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correction: { family: 'heat-ammo', unitId: 'unit-player-1', heat: 7 },
      }),
    );
  });

  it('asks who won initiative and who moves first', () => {
    const previewFor = openGmCommand('gm.set-initiative');
    choose('first-mover', 'opponent');
    expect(screen.getByLabelText('Initiative Winner')).toBeVisible();
    expect(previewFor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correction: {
          family: 'turn-order',
          initiativeWinner: 'player',
          firstMover: 'opponent',
        },
      }),
    );
  });

  it('asks for the controller and turns held of a named marker', () => {
    const previewFor = openGmCommand('gm.set-objective');
    expect(
      screen.getByRole('option', { name: 'Capture, hex 1,0' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Turns Held')).toHaveValue(1);
    choose('controller', 'opponent');
    expect(previewFor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correction: {
          family: 'objective-state',
          objectiveId: 'objective-1',
          patch: { controlSide: 'opponent', holdProgress: 1 },
        },
      }),
    );
  });

  it('says what a rescue does and asks for nothing', () => {
    openGmCommand('gm.set-lifecycle');
    const entry = screen.getByTestId('gm-value-entry');
    expect(entry).toHaveTextContent(
      'The unit leaves the battle alive and counts as recovered.',
    );
    expect(entry.querySelector('input, select')).toBeNull();
    useGameplayStore.setState({ session: null });
  });

  it('cancels each pending preview before requesting its replacement in one batch', () => {
    const first = makePreview({ interventionId: 'first' });
    const second = makePreview({ interventionId: 'second' });
    const order: string[] = [];
    const preview = jest
      .fn()
      .mockImplementationOnce(() => {
        order.push('preview:first');
        return first;
      })
      .mockImplementationOnce(() => {
        order.push('preview:second');
        return second;
      });
    const cancel = jest.fn((value: GmPreview) => {
      order.push(`cancel:${value.interventionId}`);
    });
    const { unmount } = render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview, cancel }}
      />,
    );

    act(() => {
      fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
      fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
    });
    expect(order).toEqual(['preview:first', 'cancel:first', 'preview:second']);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(first);
    unmount();
    expect(cancel.mock.calls.map(([value]) => value)).toEqual([first, second]);
  });

  it('cancels on unmount through the service that created the preview', () => {
    const value = makePreview();
    const originalCancel = jest.fn();
    const replacementCancel = jest.fn();
    const preview = jest.fn(() => value);
    const ctx = makeCtx();
    const onAction = jest.fn();
    const { rerender, unmount } = render(
      <TacticalActionDock
        ctx={ctx}
        shellMode="gm"
        onAction={onAction}
        gmIntervention={{ preview, cancel: originalCancel }}
      />,
    );
    fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
    rerender(
      <TacticalActionDock
        ctx={ctx}
        shellMode="gm"
        onAction={onAction}
        gmIntervention={{ preview, cancel: replacementCancel }}
      />,
    );
    expect(originalCancel).not.toHaveBeenCalled();
    unmount();
    expect(originalCancel).toHaveBeenCalledTimes(1);
    expect(originalCancel).toHaveBeenCalledWith(value);
    expect(replacementCancel).not.toHaveBeenCalled();
  });

  it('keeps a D-6 stale preview pending until replacement without refreshing its fingerprint', () => {
    let state = { turn: 1, phase: GamePhase.Movement };
    const preview = jest.fn(() =>
      makePreview({ freshness: capturePreviewFreshness(state) }),
    );
    const cancel = jest.fn();
    const approve = jest.fn((value: GmPreview) => {
      const reason = validateGmCascadePreviewFreshness(value, state);
      return reason
        ? { status: 'blocked' as const, appended: false, reason }
        : { status: 'approved' as const, appended: true };
    });
    const { unmount } = render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview, approve, cancel }}
      />,
    );
    fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
    const original = preview.mock.results[0].value;
    const fingerprint = original.freshness;
    state = { ...state, turn: 2 };
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(
      screen.getByRole('dialog', { name: 'Advance Phase (GM)' }),
    ).toBeVisible();
    expect(
      screen.getByTestId('gm-intervention-approval-issue'),
    ).toHaveTextContent('Something has changed since');
    expect(approve).toHaveBeenCalledWith(original);
    expect(original.freshness).toBe(fingerprint);
    expect(cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(original);
    expect(
      screen.queryByTestId('gm-intervention-approval-issue'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each(['cancel', 'approve', 'manual takeover'] as const)(
    'releases ownership after %s without cancelling again on unmount',
    (action) => {
      const value = makePreview({
        status:
          action === 'manual takeover' ? 'requires-manual-takeover' : 'ready',
      });
      const cancel = jest.fn();
      const approve = jest.fn(() => ({
        status: 'approved' as const,
        appended: true,
      }));
      const manualTakeover = jest.fn();
      const { unmount } = render(
        <TacticalActionDock
          ctx={makeCtx()}
          shellMode="gm"
          onAction={jest.fn()}
          gmIntervention={{
            preview: () => value,
            cancel,
            approve,
            manualTakeover,
          }}
        />,
      );
      fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
      const name =
        action === 'cancel'
          ? 'Cancel GM intervention preview'
          : action === 'approve'
            ? 'Approve'
            : 'Manual Takeover';
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      unmount();
      expect(cancel).toHaveBeenCalledTimes(action === 'cancel' ? 1 : 0);
    },
  );

  it('opens an accessible GM confirmation from the preview service', () => {
    const onAction = jest.fn();
    const approve = jest.fn();
    const preview = jest.fn(() => makePreview());
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);

    render(
      <TacticalActionDock
        ctx={makeCtx({ phase: GamePhase.Movement })}
        shellMode="gm"
        onAction={onAction}
        gmIntervention={{ preview, approve }}
      />,
    );

    fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));

    expect(preview).toHaveBeenCalledWith(
      expect.objectContaining({ commandId: 'gm.advance-phase' }),
    );
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog', {
      name: 'Advance Phase (GM)',
    });
    expect(dialog).toHaveAttribute('data-gm-preview-status', 'ready');
    expect(
      within(dialog).getByTestId('gm-intervention-private-detail'),
    ).toHaveTextContent('Hidden ambush branch.');
    // Neither the status word nor the recorded reason is shown.
    expect(dialog).not.toHaveTextContent('Secret GM correction reason.');
    expect(dialog).not.toHaveTextContent(/\bready\b/);
    expect(
      within(dialog).getByTestId('gm-intervention-public-effect'),
    ).toHaveTextContent('Atlas damage corrected by the GM.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(approve).toHaveBeenCalledWith(
      expect.objectContaining({
        interventionId: 'gm-preview-1',
      }),
    );

    confirmSpy.mockRestore();
  });

  it('shows service-level rejection and disables approval', () => {
    const rejected = makePreview({
      status: 'rejected',
      privateMetadata: undefined,
      publicEffect: undefined,
      conflicts: [],
      reason: 'Only the owning GM can request GM intervention previews.',
    });

    render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview: jest.fn(() => rejected) }}
      />,
    );

    fireEvent.click(screen.getByTestId('command-btn-gm.set-initiative'));

    const dialog = screen.getByRole('dialog', {
      name: 'Set Initiative (GM)',
    });
    expect(dialog).toHaveAttribute('data-gm-preview-status', 'rejected');
    expect(
      within(dialog).getByTestId('gm-intervention-refusal'),
    ).toHaveTextContent(
      'Why It CannotOnly the owning GM can request GM intervention previews.',
    );
    expect(dialog).not.toHaveTextContent(/rejected|Unavailable|Conflicts/);
    expect(
      within(dialog).getByRole('button', { name: 'Approve' }),
    ).toBeDisabled();
  });

  it('shows manual takeover state and routes the manual takeover control', () => {
    const manualTakeover = jest.fn();
    const manualPreview = makePreview({
      status: 'requires-manual-takeover',
      conflicts: [
        {
          code: 'reload-conflict',
          message: 'Armor mapping changed and needs GM resolution.',
          affectedRefs: ['unit:atlas-1:armor'],
          requiresManualTakeover: true,
        },
      ],
    });

    render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{
          preview: jest.fn(() => manualPreview),
          manualTakeover,
        }}
      />,
    );

    fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));

    const dialog = screen.getByRole('dialog', {
      name: 'Advance Phase (GM)',
    });
    expect(dialog).toHaveAttribute(
      'data-gm-preview-status',
      'requires-manual-takeover',
    );
    expect(dialog).toHaveTextContent(
      'Armor mapping changed and needs GM resolution.',
    );
    expect(
      within(dialog).getByRole('button', { name: 'Approve' }),
    ).toBeDisabled();

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Manual Takeover' }),
    );
    expect(manualTakeover).toHaveBeenCalledWith(manualPreview);
  });

  it('renders player-facing log entries without GM-private fields', () => {
    render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{
          preview: jest.fn(() => makePreview()),
          playerLog: [makePlayerLogRecord()],
        }}
      />,
    );

    const log = screen.getByTestId('gm-intervention-player-log');
    expect(log).toHaveTextContent('Atlas damage corrected by the GM.');
    expect(log).not.toHaveTextContent('unit:atlas-1');
    expect(log).not.toHaveTextContent('Hidden ambush branch.');
    expect(log).not.toHaveTextContent('Secret GM correction reason.');
    expect(log).not.toHaveTextContent('The original hit would stand.');
  });
});
