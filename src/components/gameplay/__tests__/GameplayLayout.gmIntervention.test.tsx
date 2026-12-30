import { within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type {
  IGmCascadePreview,
  IGmPrivateMetadata,
  IGmPublicEffect,
  IPlayerVisibleInterventionRecord,
} from '@/types/interventions';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { MovementType } from '@/types/gameplay';

import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

let mockRoute = {
  pathname: '/',
  query: {} as Record<string, string>,
};
jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn(), ...mockRoute }),
}));

const { GamePhase, fireEvent, renderLayout, screen } = H;

type GmPreview = IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>;

function makePreview(overrides: Partial<GmPreview> = {}): GmPreview {
  return {
    interventionId: 'gm-layout-preview-1',
    status: 'ready',
    domain: 'combat',
    kind: 'fix',
    actorId: 'gm-1',
    targetRefs: ['unit:unit-player-1'],
    affectedStateRefs: ['unit:unit-player-1:damage'],
    privateMetadata: {
      reason: 'Private correction because imported armor was stale.',
      defaultOutcome: 'The stale armor total would remain in combat.',
      hiddenNotes: 'Hidden GM-only table note.',
    },
    publicEffect: {
      summary: 'Atlas armor corrected by the GM.',
      changedStateRefs: ['unit:unit-player-1:armor'],
    },
    projectedEvents: [],
    conflicts: [],
    ...overrides,
  };
}

function makePlayerLogRecord(): IPlayerVisibleInterventionRecord<IGmPublicEffect> {
  return {
    id: 'gm-log-1',
    domain: 'combat',
    kind: 'fix',
    status: 'approved',
    actorId: 'gm-1',
    targetRefs: ['unit:unit-player-1'],
    publicEffect: {
      summary: 'Atlas armor corrected by the GM.',
      changedStateRefs: ['unit:unit-player-1:armor'],
    },
    createdAt: '2026-06-30T12:00:00.000Z',
    approvedAt: '2026-06-30T12:01:00.000Z',
  };
}

describe('GameplayLayout tactical GM intervention wiring', () => {
  it('routes GM previews, approval, and redacted player logs through the live action dock slot', () => {
    const session = H.createDemoSession();
    const movementSession: H.IGameSession = {
      ...session,
      currentState: {
        ...session.currentState,
        phase: GamePhase.Movement,
      },
    };
    const approve = jest.fn();
    const preview = jest.fn(() => makePreview());

    renderLayout({
      session: movementSession,
      selectedUnitId: 'unit-player-1',
      shellMode: 'gm',
      gmIntervention: {
        preview,
        approve,
        playerLog: [makePlayerLogRecord()],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Show battle orders' }));
    const advance = screen.getByTestId('command-btn-gm.advance-phase');
    expect(advance.querySelector('[data-icon-name="lock"]')).toBeVisible();
    fireEvent.click(advance);

    expect(preview).toHaveBeenCalledWith(
      expect.objectContaining({
        commandId: 'gm.advance-phase',
        ctx: expect.objectContaining({
          activeUnitId: 'unit-player-1',
          selectedUnitId: 'unit-player-1',
          phase: GamePhase.Movement,
        }),
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: 'Advance Phase (GM)',
    });
    expect(dialog).toHaveAttribute('data-gm-preview-status', 'ready');
    expect(dialog.querySelector('[data-icon-name="lock"]')).toBeVisible();
    expect(
      within(dialog).getByTestId('gm-intervention-private-detail'),
    ).toHaveTextContent('Hidden GM-only table note.');
    expect(dialog).not.toHaveTextContent(
      'Private correction because imported armor was stale.',
    );
    expect(
      within(dialog).getByTestId('gm-intervention-public-effect'),
    ).toHaveTextContent('Atlas armor corrected by the GM.');

    fireEvent.click(
      within(screen.getByTestId('order-corner')).getByRole('button', {
        name: 'Approve',
      }),
    );
    expect(approve).toHaveBeenCalledWith(
      expect.objectContaining({
        interventionId: 'gm-layout-preview-1',
      }),
    );

    const playerLog = screen.getByTestId('gm-intervention-player-log');
    expect(playerLog).toHaveTextContent('Atlas armor corrected by the GM.');
    expect(playerLog).not.toHaveTextContent('unit-player-1');
    expect(playerLog).not.toHaveTextContent('Hidden GM-only table note.');
    expect(playerLog).not.toHaveTextContent(
      'Private correction because imported armor was stale.',
    );
    expect(playerLog).not.toHaveTextContent(
      'The stale armor total would remain in combat.',
    );
  });

  it('has one way out of the tools: the way back is in the battle menu', () => {
    mockRoute = {
      pathname: '/gameplay/games/[id]',
      query: { id: 'battle-1', mode: 'gm' },
    };
    renderLayout({ session: H.createDemoSession(), shellMode: 'gm' });
    const way = { name: 'Close Game Master Tools' };
    expect(screen.queryByRole('link', way)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Battle menu' }));
    expect(screen.getByRole('link', way)).toHaveAttribute(
      'href',
      '/gameplay/games/battle-1',
    );
  });

  const width = window.innerWidth;
  const resize = (value: number) =>
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value,
    });

  describe.each([
    ['a phone', 390, 'compact-battle'],
    ['a wide screen', 1440, 'desktop-battle'],
  ])('in the battle layout on %s', (_screen, size, battle) => {
    beforeEach(() => resize(size));
    afterEach(() => {
      resize(width);
      useGameplayStore.getState().reset();
    });

    it('clears the map of the range, the arcs and the key of the unit whose turn it is', () => {
      const demo = H.createDemoSession();
      const session = {
        ...demo,
        currentState: {
          ...demo.currentState,
          phase: GamePhase.Movement,
          sequencedTurns: true as const,
        },
      };
      const show = (shellMode: 'combat' | 'gm') =>
        renderLayout({
          session,
          interactiveSession: H.createInteractiveSessionStub(session),
          selectedUnitId: 'unit-player-1',
          resolveMovementHover: () => ({
            movementRange: [
              {
                hex: { q: 1, r: 0 },
                mpCost: 1,
                movementType: MovementType.Walk,
                reachable: true,
              },
            ],
            hoverMovementInfo: undefined,
            highlightPath: [],
            hoverMpCost: undefined,
            hoverUnreachable: false,
          }),
          shellMode,
        });
      const drawn = () =>
        ['hex-overlay-1-0', 'firing-arc-overlay', 'map-paint-key'].filter(
          (id) => screen.queryByTestId(id),
        );
      const played = show('combat');
      expect(drawn()).toEqual(expect.arrayContaining(['firing-arc-overlay']));
      const before = drawn();
      played.unmount();
      show('gm');
      expect(screen.getByTestId(battle)).toBeInTheDocument();
      expect(before.length).toBeGreaterThan(1);
      expect(drawn()).toEqual([]);
    });

    it('shows only battle orders until a unit is picked', () => {
      const base = H.createDemoSession();
      const session = {
        ...base,
        currentState: {
          ...base.currentState,
          phase: GamePhase.Initiative,
          firstMover: undefined,
        },
      };
      useGameplayStore.setState({ session });
      renderLayout({
        session,
        interactiveSession: H.createInteractiveSessionStub(session),
        selectedUnitId: null,
        shellMode: 'gm',
        gmIntervention: {
          preview: jest.fn(() => makePreview()),
          approve: jest.fn(),
        },
      });
      if (battle === 'compact-battle')
        fireEvent.click(screen.getByTestId('compact-orders'));
      const iconRow = (label: string, count: number) => {
        const actions = within(
          screen.getByRole('group', { name: label }),
        ).getAllByRole('button');
        expect(actions).toHaveLength(count);
        for (const action of actions) {
          expect(action.textContent).toBe('');
          expect(action).toHaveAttribute('data-battle-action', 'quiet');
          expect(action.title).toMatch(/\(GM\)$/);
          expect(action).toHaveAccessibleName(action.title);
          expect(action.querySelector('[data-icon-name]')).toBeVisible();
        }
      };
      iconRow('Battle orders', 5);
      expect(screen.queryByRole('group', { name: 'Unit orders' })).toBeNull();
      expect(
        screen
          .getByTestId('command-btn-gm.advance-phase')
          .querySelector('[data-icon-name="roll"]'),
      ).toBeVisible();
      expect(
        screen
          .getByTestId('command-btn-gm.set-initiative')
          .querySelector('[data-icon-name="first"]'),
      ).toBeVisible();
      for (const id of [
        'correct-attack',
        'restore-equipment',
        'set-objective',
      ]) {
        const empty = screen.getByTestId('command-btn-gm.' + id);
        expect(empty).toHaveAttribute('data-empty-correction');
        expect(empty).toBeEnabled();
      }
      fireEvent.click(screen.getByTestId('unit-token-unit-player-1'));
      iconRow('Unit orders', 4);
      const unit = screen.getByRole('group', { name: 'Unit orders' });
      expect(
        within(unit).getByTestId('command-btn-gm.set-damage'),
      ).toBeVisible();
      expect(screen.queryByTestId('command-btn-gm.set-initiative')).toBeNull();
      fireEvent.click(
        screen.getByRole('button', { name: 'Show battle orders' }),
      );
      expect(screen.queryByTestId('command-btn-gm.set-damage')).toBeNull();
      expect(screen.getByTestId('command-btn-gm.set-initiative')).toBeVisible();
      const showUnit = screen.getByRole('button', { name: 'Show unit orders' });
      expect(showUnit.querySelector('[data-icon-name="mech"]')).toBeVisible();
      fireEvent.click(showUnit);
      expect(screen.getByTestId('command-btn-gm.set-damage')).toBeVisible();
      expect(screen.queryByTestId('command-btn-gm.set-initiative')).toBeNull();
    });

    it('leaves the minimap off until it is asked for, as it would cover the map', () => {
      const session = H.createDemoSession();
      renderLayout({
        session,
        interactiveSession: H.createInteractiveSessionStub(session),
        shellMode: 'gm',
      });
      expect(screen.queryByTestId('minimap')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('compact-map'));
      fireEvent.click(screen.getByRole('button', { name: 'Show minimap' }));
      expect(screen.getByTestId('minimap')).toBeInTheDocument();
    });

    it.each(H.BATTLE_KINDS)(
      'opens the tools over %s, without the orders of the unit',
      (_name, kind) => {
        const demo = H.createDemoSession();
        const session = kind({
          ...demo,
          currentState: {
            ...demo.currentState,
            phase: GamePhase.WeaponAttack,
          },
        });
        const preview = jest.fn(() => makePreview());
        const onUnitSelect = jest.fn();
        renderLayout({
          session,
          interactiveSession: H.createInteractiveSessionStub(session),
          selectedUnitId: 'unit-player-1',
          onUnitSelect,
          shellMode: 'gm',
          gmIntervention: { preview, approve: jest.fn() },
        });
        const panel = screen.getByTestId('compact-panel');
        if (battle === 'compact-battle') {
          // A phone keeps its map: the tools wait behind their button.
          expect(panel).not.toBeVisible();
          fireEvent.click(screen.getByTestId('compact-orders'));
        }
        expect(panel).toHaveAttribute('data-battle-panel', 'orders');
        expect(
          within(panel).getByRole('heading', { name: 'Game Master Tools' }),
        ).toBeVisible();
        expect(
          within(panel)
            .getAllByRole('button')
            .flatMap((button) => button.dataset.commandId ?? []),
        ).toEqual(
          expect.not.arrayContaining([expect.not.stringMatching(/^gm\./)]),
        );
        // The title says whose tools they are, so no button repeats it.
        const damage = screen.getByTestId('command-btn-gm.set-damage');
        expect(damage.textContent).toBe('');
        expect(damage).toHaveAttribute('title', 'Set Damage (GM)');
        expect(damage).toHaveAccessibleName('Set Damage (GM)');
        // A tap picks the unit to correct and leaves the player's selection.
        fireEvent.click(screen.getByTestId('unit-token-unit-opponent-1'));
        expect(onUnitSelect).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId('command-btn-gm.set-damage'));
        expect(preview).toHaveBeenLastCalledWith(
          expect.objectContaining({
            ctx: expect.objectContaining({ selectedUnitId: 'unit-opponent-1' }),
          }),
        );
        fireEvent.click(screen.getByTestId('gm-intervention-cancel'));
        // Closed, they open again from the corner, in every phase.
        fireEvent.click(screen.getByTestId('compact-panel-close'));
        expect(panel).not.toBeVisible();
        fireEvent.click(screen.getByTestId('compact-orders'));
        expect(panel).toBeVisible();
      },
    );
  });

  it.each(H.BATTLE_KINDS)(
    'corrects any selected unit of %s, also one whose turn it is not',
    (_name, kind) => {
      const preview = jest.fn(() => makePreview());
      const demo = H.createDemoSession();
      const session = kind({
        ...demo,
        currentState: { ...demo.currentState, phase: GamePhase.Movement },
      });
      renderLayout({
        session,
        interactiveSession: H.createInteractiveSessionStub(session),
        selectedUnitId: 'unit-opponent-1',
        shellMode: 'gm',
        gmIntervention: { preview, approve: jest.fn() },
      });
      fireEvent.click(screen.getByTestId('command-btn-gm.set-damage'));
      expect(preview).toHaveBeenLastCalledWith(
        expect.objectContaining({
          ctx: expect.objectContaining({ selectedUnitId: 'unit-opponent-1' }),
        }),
      );
    },
  );
});
