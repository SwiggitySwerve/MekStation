import { within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type {
  IGmCascadePreview,
  IGmPrivateMetadata,
  IGmPublicEffect,
  IPlayerVisibleInterventionRecord,
} from '@/types/interventions';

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

    fireEvent.click(screen.getByTestId('command-btn-gm.advance-phase'));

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
    expect(
      within(dialog).getByTestId('gm-intervention-private-detail'),
    ).toHaveTextContent('Hidden GM-only table note.');
    expect(dialog).not.toHaveTextContent(
      'Private correction because imported armor was stale.',
    );
    expect(
      within(dialog).getByTestId('gm-intervention-public-effect'),
    ).toHaveTextContent('Atlas armor corrected by the GM.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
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

  it('leads back from the tools to the battle', () => {
    mockRoute = {
      pathname: '/gameplay/games/[id]',
      query: { id: 'battle-1', mode: 'gm' },
    };
    renderLayout({ session: H.createDemoSession(), shellMode: 'gm' });
    expect(
      screen.getByRole('link', { name: 'Close Game Master Tools' }),
    ).toHaveAttribute('href', '/gameplay/games/battle-1');
  });

  it('leaves the minimap off a phone, where it would cover the map', () => {
    const wide = window.innerWidth;
    const { unmount } = renderLayout({
      session: H.createDemoSession(),
      shellMode: 'gm',
    });
    expect(screen.getByTestId('minimap')).toBeInTheDocument();
    unmount();
    try {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: 390,
      });
      renderLayout({ session: H.createDemoSession(), shellMode: 'gm' });
      expect(screen.queryByTestId('minimap')).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: wide,
      });
    }
  });

  it('corrects any selected unit, also one whose turn it is not', () => {
    const preview = jest.fn(() => makePreview());
    const session = H.createDemoSession();
    renderLayout({
      session: {
        ...session,
        currentState: { ...session.currentState, sequencedTurns: true },
      },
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
  });
});
