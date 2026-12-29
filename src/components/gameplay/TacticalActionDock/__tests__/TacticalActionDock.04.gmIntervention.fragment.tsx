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

import { BattleSurface } from '../../compactBattle/BattleSurface';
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
    },
    publicEffect: {
      summary: 'Atlas · Heat: 9 · Left Arm: armor 4, structure 5',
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
      summary: 'Atlas · Heat: 9 · Left Arm: armor 4, structure 5',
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
    expect(
      screen
        .getByTestId('command-btn-gm.set-lifecycle')
        .querySelector('[data-icon-name="rescued"]'),
    ).toBeTruthy();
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

  function openGmCommand(
    commandId: string,
    menu?: HTMLElement,
    quadBin?: 'left_arm' | 'left_leg',
  ) {
    const previewFor = jest.fn(() => makePreview());
    const demo = createDemoSession();
    const location = quadBin ?? 'left_torso';
    useGameplayStore.setState({
      session: {
        ...demo,
        currentState: {
          ...demo.currentState,
          units: {
            'unit-player-1': {
              ...demo.currentState.units['unit-player-1'],
              id: 'unit-player-1',
              isQuad: !!quadBin,
              armor: { head: 9, center_torso_rear: 6 },
              structure: { head: 3, center_torso: 16 },
              ammoState: Object.fromEntries(
                [4, 5].map((remainingRounds, index) => [
                  `${location}-${index}-ac-20-ammo`,
                  {
                    binId: `${location}-${index}-ac-20-ammo`,
                    weaponType: 'ac-20',
                    location,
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
    const dock = (
      <TacticalActionDock
        ctx={{ ...makeCtx(), selectedUnitId: 'unit-player-1' }}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview: previewFor }}
        sessionOrders={menu && <button>Declare Result</button>}
      />
    );
    render(
      menu ? (
        <BattleSurface.Provider value={{ gmTools: true, menu } as never}>
          {dock}
        </BattleSurface.Provider>
      ) : (
        dock
      ),
    );
    fireEvent.click(screen.getByTestId(`command-btn-${commandId}`));
    return previewFor;
  }
  const expand = (name: string) => {
    const field = screen.getByTestId('gm-value-' + name);
    if (field.getAttribute('aria-expanded') !== 'true') fireEvent.click(field);
    return document.getElementById(field.getAttribute('aria-controls')!)!;
  };
  const choose = (name: string, value: string) => {
    const field = screen.getByTestId('gm-value-' + name);
    if (field instanceof HTMLInputElement)
      fireEvent.change(field, { target: { value } });
    else
      fireEvent.click(
        expand(name).querySelector('button[value="' + value + '"]')!,
      );
  };

  it('keeps session orders in the menu during a GM correction', () => {
    const menu = document.createElement('div');
    openGmCommand('gm.set-damage', menu);
    expect(screen.getByLabelText('Armor')).toBeInTheDocument();
    expect(within(menu).getByText('Declare Result')).toBeTruthy();
  });

  it('marks only the changed field without a second number until it is restored', () => {
    openGmCommand('gm.set-damage');
    const field = screen.getByLabelText('Armor');
    const initial = (field as HTMLInputElement).value;
    expect(screen.getByTestId('gm-value-armor')).not.toHaveAttribute(
      'data-changed',
    );
    expect(screen.queryByRole('button', { name: 'Increase Armor' })).toBeNull();
    const adjust = screen.getByRole('button', { name: 'Adjust Armor' });
    fireEvent.click(adjust);
    expect(adjust).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Increase Armor' }));
    expect(field).toHaveValue(Number(initial) + 1);
    expect(field.parentElement!.querySelector('output')).toBeNull();
    expect(field).toHaveAttribute('data-changed');
    expect(screen.getByTestId('gm-value-structure')).not.toHaveAttribute(
      'data-changed',
    );
    choose('armor', '0' + initial);
    expect(screen.getByTestId('gm-value-armor')).not.toHaveAttribute(
      'data-changed',
    );
    choose('armor', '0');
    expect(
      screen.getByRole('button', { name: 'Decrease Armor' }),
    ).toBeDisabled();
  });

  it('opens just one pair of adjustment buttons and returns to the row on Escape', () => {
    openGmCommand('gm.set-damage');
    const adjust = (label: string) =>
      screen.getByRole('button', { name: 'Adjust ' + label });
    fireEvent.click(adjust('Armor'));
    fireEvent.click(adjust('Structure'));
    expect(adjust('Armor')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Increase Armor' })).toBeNull();
    const bubble = screen.getByRole('group', { name: 'Adjust Structure' });
    expect(
      within(bubble)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Decrease Structure', 'Increase Structure']);
    fireEvent.keyDown(bubble, { key: 'Escape' });
    expect(adjust('Structure')).toHaveFocus();
    expect(
      screen.queryByRole('group', { name: 'Adjust Structure' }),
    ).toBeNull();
    fireEvent.click(adjust('Armor'));
    fireEvent.pointerDown(document.body);
    expect(adjust('Armor')).toHaveAttribute('aria-expanded', 'false');
  });

  it('tracks the visible part of the GM location choices only when they overflow', () => {
    openGmCommand('gm.set-damage');
    const rows = expand('location').closest('[data-battle-scroll]')!;
    const rim = rows.previousElementSibling!;
    expect(rim).toHaveAttribute('data-wheel-rim');
    expect(rim).toHaveAttribute('aria-hidden', 'true');
    Object.defineProperties(rows, {
      clientHeight: { value: 88 },
      scrollHeight: { value: 352, configurable: true },
    });
    fireEvent.scroll(rows, { target: { scrollTop: 88 } });
    expect(rim).toHaveAttribute('data-scrolling');
    expect(rim.querySelector('path:last-child')).toHaveStyle({
      clipPath: 'inset(25% 0 50% 0)',
    });
    Object.defineProperty(rows, 'scrollHeight', { value: 88 });
    fireEvent.scroll(rows, { target: { scrollTop: 0 } });
    expect(rim).not.toHaveAttribute('data-scrolling');
  });

  it('fills armor and structure from the chosen location', () => {
    const previewFor = openGmCommand('gm.set-damage');
    expect(
      within(expand('location')).getByRole('button', { name: 'Head' }),
    ).toBeInTheDocument();
    choose('location', 'center_torso_rear');
    expect(screen.getByLabelText('Armor')).toHaveValue(6);
    expect(screen.getByLabelText('Structure')).toHaveValue(16);
    choose('armor', '2');
    expect(screen.getByLabelText('Armor')).toHaveAttribute('data-changed');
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
    choose('location', 'head');
    expect(screen.getByTestId('gm-value-armor')).not.toHaveAttribute(
      'data-changed',
    );
  });

  it.each([
    ['left_arm', 'Front Left Leg', 'FLL'],
    ['left_leg', 'Rear Left Leg', 'RLL'],
  ] as const)(
    'names the quad leg for bin slot %s in both picker states',
    (slot, full, short) => {
      const previewFor = openGmCommand('gm.set-heat-ammo', undefined, slot);
      const picker = screen.getByRole('button', { name: 'Ammo Bin' });
      const second = within(expand('bin')).getByRole('button', {
        name: `AC/20 · ${full} (2)`,
      });
      fireEvent.click(second);
      expect(picker).toHaveTextContent(`AC/20 · ${short} (2)`);
      expect(picker).toHaveAttribute('title', `AC/20 · ${full} (2)`);
      choose('rounds', '2');
      expect(previewFor).toHaveBeenLastCalledWith(
        expect.objectContaining({
          correction: expect.objectContaining({
            ammoState: {
              [`${slot}-1-ac-20-ammo`]: expect.objectContaining({
                remainingRounds: 2,
              }),
            },
          }),
        }),
      );
    },
  );

  it('lists the ammunition bins and asks for the rounds of one', () => {
    const previewFor = openGmCommand('gm.set-heat-ammo');
    const picker = screen.getByRole('button', { name: 'Ammo Bin' });
    expect(
      screen.getByLabelText('Rounds').closest('[data-gm-number]'),
    ).toContainElement(picker);
    expect(picker.closest('[data-battle-heading]')).toBeNull();
    expect(
      within(expand('bin'))
        .getAllByRole('button')
        .map((option) => option.textContent),
    ).toEqual(['AC/20 · Left Torso', 'AC/20 · Left Torso (2)']);
    choose('bin', 'left_torso-1-ac-20-ammo');
    expect(picker).toHaveFocus();
    expect(picker).toHaveTextContent('AC/20 · LT (2)');
    expect(picker).toHaveAttribute('title', 'AC/20 · Left Torso (2)');
    expect(screen.getByLabelText('Rounds')).toHaveValue(5);
    expect(screen.getByTestId('gm-value-rounds')).not.toHaveAttribute(
      'data-changed',
    );
    choose('rounds', '2');
    expect(screen.getByLabelText('Rounds')).toHaveAttribute('data-changed');
    expect(screen.getByTestId('gm-value-heat')).not.toHaveAttribute(
      'data-changed',
    );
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
    // Heat joins the rounds: one approval may set both.
    choose('heat', '7');
    expect(screen.getByLabelText('Rounds')).toHaveValue(2);
    expect(previewFor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correction: {
          family: 'heat-ammo',
          unitId: 'unit-player-1',
          heat: 7,
          ammoState: {
            'left_torso-1-ac-20-ammo': expect.objectContaining({
              remainingRounds: 2,
            }),
          },
        },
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
    const previews = previewFor.mock.calls.length;
    choose('first-mover', 'opponent');
    expect(previewFor).toHaveBeenCalledTimes(previews);
  });

  it('asks for the controller and rounds held of a named marker', () => {
    const previewFor = openGmCommand('gm.set-objective');
    expect(
      within(expand('objective')).getByRole('button', {
        name: 'Capture, hex 1,0',
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Rounds Held')).toHaveValue(1);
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
    expect(entry).toHaveTextContent('Leaves alive · recovered');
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

  it.each(['cancel', 'approve'] as const)(
    'releases ownership after %s without cancelling again on unmount',
    (action) => {
      const value = makePreview();
      const cancel = jest.fn();
      const approve = jest.fn(() => ({
        status: 'approved' as const,
        appended: true,
      }));
      const { unmount } = render(
        <TacticalActionDock
          ctx={makeCtx()}
          shellMode="gm"
          onAction={jest.fn()}
          gmIntervention={{
            preview: () => value,
            cancel,
            approve,
          }}
        />,
      );
      fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
      const name = action === 'cancel' ? 'Cancel' : 'Approve';
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.click(dialog.getByRole('button', { name }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      unmount();
      expect(cancel).toHaveBeenCalledTimes(action === 'cancel' ? 1 : 0);
    },
  );

  it('shortens the initiative preview without editing the approved effect', () => {
    const publicEffect = {
      summary:
        'Initiative is rolled. The winning side then chooses who acts first.',
      changedStateRefs: [],
    };
    const approve = jest.fn();
    render(
      <TacticalActionDock
        ctx={makeCtx({ phase: GamePhase.Initiative })}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{
          preview: () => makePreview({ publicEffect }),
          approve,
        }}
      />,
    );
    fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));
    expect(
      screen.getByTestId('gm-intervention-public-effect'),
    ).toHaveTextContent('Roll initiative · winner picks first side');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(approve).toHaveBeenCalledWith(
      expect.objectContaining({ publicEffect }),
    );
  });

  it('keeps the full attack reason for the GM while showing a short status', () => {
    const reason = 'Change what the attack did. This is how it stands.';
    const preview = makePreview({
      status: 'rejected',
      publicEffect: undefined,
      reason,
    });
    render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview: () => preview }}
      />,
    );
    fireEvent.click(screen.getByTestId('command-btn-gm.correct-attack'));
    const row = within(screen.getByTestId('gm-intervention-refusal'));
    expect(row.getByText('No change yet')).toHaveAttribute('title', reason);
    expect(row.getByText(reason)).toHaveClass('sr-only');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('keeps the unrolled initiative warning short', () => {
    const preview = makePreview({
      status: 'rejected',
      publicEffect: undefined,
      reason: 'Initiative has not been rolled for this turn.',
    });
    render(
      <TacticalActionDock
        ctx={makeCtx({ phase: GamePhase.Initiative })}
        shellMode="gm"
        onAction={jest.fn()}
        gmIntervention={{ preview: () => preview }}
      />,
    );
    fireEvent.click(screen.getByTestId('command-btn-gm.set-initiative'));
    expect(screen.getByTestId('gm-intervention-refusal')).toHaveTextContent(
      /^Initiative not rolled$/,
    );
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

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
    ).toHaveTextContent('Atlas · Heat 9 · Left Arm: armor 4, structure 5');
    // The battle log's icon stands for the word it knows.
    expect(within(dialog).getByText('Heat')).toHaveClass('sr-only');
    expect(
      within(dialog).queryByRole('button', { name: /takeover/i }),
    ).not.toBeInTheDocument();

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
      reason: 'Only the game master can do this.',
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
    ).toHaveTextContent('Only the game master can do this.');
    expect(dialog).not.toHaveTextContent(/rejected|Unavailable|Conflicts/);
    expect(
      within(dialog).getByRole('button', { name: 'Approve' }),
    ).toBeDisabled();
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
    expect(log).toHaveAccessibleName('Corrections the Players See');
    expect(log).toHaveTextContent('Heat 9');
    expect(within(log).getByText('Heat')).toHaveClass('sr-only');
    expect(within(log).getByText('Game master')).toHaveClass('sr-only');
    expect(log).not.toHaveTextContent('unit:atlas-1');
    expect(log).not.toHaveTextContent('Hidden ambush branch.');
    expect(log).not.toHaveTextContent('Secret GM correction reason.');
    expect(log).not.toHaveTextContent('The original hit would stand.');
  });
});
