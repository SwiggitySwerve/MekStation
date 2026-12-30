/**
 * The GM rewind preview flow on the networked surface. The control follows the
 * authority projection's `viewerRole`, not the raw player id, and a preview
 * request that throws reads as unavailable.
 */

import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { GmCombatRewindCommitResult } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import type { INetworkedGameSurfaceProps } from '../NetworkedGameSurface';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { openMatchDetails } from './matchDetails.test-support';

function buildSession() {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    { id: 'match-rewind-fixture', createdAt: '2026-09-02T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  session = advancePhase(session);
  return session;
}

const SEATS: readonly IMatchSeat[] = [
  {
    slotId: 'alpha-1',
    side: 'Alpha',
    seatNumber: 1,
    occupant: { playerId: 'pid_host', displayName: 'Host' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'bravo-1',
    side: 'Bravo',
    seatNumber: 1,
    occupant: { playerId: 'pid_guest', displayName: 'Guest' },
    kind: 'human',
    ready: true,
  },
];

function surface(overrides: Partial<INetworkedGameSurfaceProps> = {}) {
  const authoritative = buildSession();
  return (
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(authoritative.events)}
      mirrorEvents={authoritative.events}
      seats={SEATS}
      playerId="pid_host"
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
      {...overrides}
    />
  );
}

function renderSurface(overrides: Partial<INetworkedGameSurfaceProps> = {}) {
  const view = render(surface(overrides));
  openMatchDetails();
  return view;
}

const PREVIEW_ANSWER = {
  kind: 'preview',
  matchId: 'match-rewind-fixture',
  targetRevision: 3,
  priorHead: { branchId: 'root', revision: 7, effectiveGeneration: 1 },
  changedViewerIds: ['pid_host', 'pid_guest'],
  entries: [
    { artifactKind: 'checkpoint', artifactId: 'cp-1', sourceRevision: 5 },
  ],
} as const;

const COMMITTED_ANSWER: GmCombatRewindCommitResult = {
  kind: 'committed',
  matchId: 'match-rewind-fixture',
  activatedBranchId: 'candidate-1',
  priorBranchId: 'root',
  effectiveGeneration: 2,
  invalidations: [
    { artifactKind: 'checkpoint', artifactId: 'cp-1', sourceRevision: 5 },
  ],
};

const COMMIT_REFUSED: GmCombatRewindCommitResult = {
  kind: 'refused',
  reason: 'campaign-receipt-delivered',
  detail: 'raw operator text',
};

describe('NetworkedGameSurface — who gets the rewind control', () => {
  it('offers it to the host GM', () => {
    renderSurface();
    expect(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    ).toBeInTheDocument();
  });

  it('offers it to nobody else at the table', () => {
    renderSurface({ playerId: 'pid_guest' });
    expect(
      screen.queryByTestId('networked-gm-rewind-preview-btn'),
    ).not.toBeInTheDocument();
  });

  it('offers confirm to nobody else at the table', () => {
    renderSurface({
      playerId: 'pid_guest',
      onPreviewRewind: jest.fn().mockResolvedValue(PREVIEW_ANSWER),
      onConfirmRewind: jest.fn().mockResolvedValue(COMMITTED_ANSWER),
    });
    expect(
      screen.queryByTestId('networked-gm-rewind-preview-btn'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('gm-rewind-confirm')).not.toBeInTheDocument();
  });

  it('offers it to no spectator, even one holding the host id', () => {
    renderSurface({ spectator: true });
    expect(
      screen.queryByTestId('networked-gm-rewind-preview-btn'),
    ).not.toBeInTheDocument();
  });
});

describe('NetworkedGameSurface — the preview flow', () => {
  it('drops a preview as soon as the opponent concedes', async () => {
    const battle = buildSession();
    const props = {
      mirrorSession: buildMirrorSession(battle.events),
      mirrorEvents: battle.events,
      onPreviewRewind: jest.fn().mockResolvedValue(PREVIEW_ANSWER),
      onConfirmRewind: jest.fn(),
    };
    const { rerender } = renderSurface(props);
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-confirm')).toBeEnabled(),
    );
    rerender(surface({ ...props, mirrorEvents: [...battle.events] }));
    expect(screen.getByTestId('gm-rewind-confirm')).toBeEnabled();
    const events = [
      ...battle.events,
      createGameEndedEvent(
        battle.id,
        battle.events.at(-1)!.sequence + 1,
        battle.currentState.turn,
        battle.currentState.phase,
        GameSide.Player,
        'concede',
      ),
    ];
    rerender(
      surface({
        ...props,
        mirrorEvents: events,
        mirrorSession: buildMirrorSession(events),
      }),
    );
    expect(screen.queryByTestId('gm-rewind-preview-dialog')).toBeNull();
    expect(screen.getByTestId('match-result')).toHaveTextContent('VICTORY');
    expect(props.onConfirmRewind).not.toHaveBeenCalled();
  });

  it('ignores a late preview after the battle advances and requires a new one', async () => {
    const battle = buildSession();
    let answer!: (result: typeof PREVIEW_ANSWER) => void;
    const pending = new Promise<typeof PREVIEW_ANSWER>((resolve) => {
      answer = resolve;
    });
    const onPreviewRewind = jest
      .fn()
      .mockReturnValueOnce(pending)
      .mockResolvedValue(PREVIEW_ANSWER);
    const props = {
      onPreviewRewind,
      onConfirmRewind: jest.fn(),
      mirrorEvents: battle.events,
      mirrorSession: buildMirrorSession(battle.events),
    };
    const { rerender } = renderSurface(props);
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    expect(screen.getByTestId('gm-rewind-pending')).toBeVisible();
    const { events } = advancePhase(battle);
    rerender(
      surface({
        ...props,
        mirrorEvents: events,
        mirrorSession: buildMirrorSession(events),
      }),
    );
    await act(async () => answer(PREVIEW_ANSWER));
    expect(screen.queryByTestId('gm-rewind-preview-dialog')).toBeNull();
    if (!screen.queryByTestId('networked-gm-rewind-preview-btn'))
      openMatchDetails();
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-confirm')).toBeEnabled(),
    );
    expect(onPreviewRewind).toHaveBeenCalledTimes(2);
    expect(props.onConfirmRewind).not.toHaveBeenCalled();
  });

  it('shows the blast radius the producer answered with', async () => {
    const onPreviewRewind = jest.fn().mockResolvedValue(PREVIEW_ANSWER);
    renderSurface({ onPreviewRewind });
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId('gm-rewind-preview-blast-radius'),
      ).toHaveTextContent('1 saved record'),
    );
    expect(onPreviewRewind).toHaveBeenCalledTimes(1);
  });

  it('replaces Match Details, focuses Confirm and returns to the menu on Escape', async () => {
    const onPreviewRewind = jest.fn().mockResolvedValue(PREVIEW_ANSWER);
    const onConfirmRewind = jest.fn().mockResolvedValue(COMMITTED_ANSWER);
    renderSurface({ onPreviewRewind, onConfirmRewind });
    const opener = screen.getByTestId('networked-gm-rewind-preview-btn');
    expect(opener.querySelector('[data-icon-name="rewind"]')).toBeVisible();
    await userEvent.click(opener);
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-confirm')).toHaveFocus(),
    );
    expect(screen.getByTestId('gm-rewind-preview-blast-radius')).toBeVisible();
    // The controls sit in a detail panel that may be transformed; an overlay
    // inside it would cover only that panel and leave the board live.
    const overlay = screen.getByTestId('gm-rewind-preview-overlay');
    expect(overlay.querySelector('[data-icon-name="rewind"]')).toBeVisible();
    expect(overlay.parentElement).toBe(document.body);
    const viewport = screen.getByTestId('networked-map-viewport');
    expect(viewport).toHaveAttribute('inert');
    expect(viewport).toHaveAttribute('data-battle-covered');
    expect(screen.queryByTestId('networked-surface-side')).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(viewport).not.toHaveAttribute('inert');
    expect(viewport).not.toHaveAttribute('data-battle-covered');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('compact-menu')).toHaveFocus();
    expect(onConfirmRewind).not.toHaveBeenCalled();
  });

  it('opens no dialog when no producer is wired', async () => {
    renderSurface();
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByTestId('networked-gm-rewind-unavailable'),
    ).toBeInTheDocument();
  });

  it('keeps the dialog open on a refusal and phrases it for the GM', async () => {
    const onPreviewRewind = jest.fn().mockResolvedValue({
      kind: 'refused',
      reason: 'PROJECTION_REBUILDING',
      detail: 'raw operator text',
    });
    renderSurface({ onPreviewRewind });
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-refusal')).toBeInTheDocument(),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('raw operator text');
  });

  it('treats a producer that throws as a preview it could not get', async () => {
    const onPreviewRewind = jest
      .fn()
      .mockRejectedValue(new Error('socket hang up at 127.0.0.1'));
    renderSurface({ onPreviewRewind });
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-refusal')).toHaveTextContent(
        /could not answer/i,
      ),
    );
    expect(document.body.textContent).not.toContain('socket hang up');
  });

  it('confirm calls the producer once and phrases committed', async () => {
    const onPreviewRewind = jest.fn().mockResolvedValue(PREVIEW_ANSWER);
    const onConfirmRewind = jest.fn().mockResolvedValue(COMMITTED_ANSWER);
    renderSurface({ onPreviewRewind, onConfirmRewind });
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-confirm')).toBeEnabled(),
    );
    await userEvent.click(screen.getByTestId('gm-rewind-confirm'));
    expect(onConfirmRewind).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-committed')).toHaveTextContent(
        /taken back/i,
      ),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('networked-surface-side')).toBeNull();
  });

  it('keeps the answer on screen while the page catches up after the rewind', async () => {
    const answers = {
      onPreviewRewind: jest.fn().mockResolvedValue(PREVIEW_ANSWER),
      onConfirmRewind: jest.fn().mockResolvedValue(COMMITTED_ANSWER),
    };
    const { rerender } = renderSurface(answers);
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-confirm')).toBeEnabled(),
    );
    await userEvent.click(screen.getByTestId('gm-rewind-confirm'));
    await screen.findByTestId('gm-rewind-committed');
    rerender(surface({ ...answers, status: 'paused' }));
    expect(screen.getByTestId('gm-rewind-committed')).toBeInTheDocument();
    // The page then drops its copy of the battle and builds it again.
    rerender(surface({ ...answers, mirrorSession: null, mirrorEvents: [] }));
    expect(screen.getByTestId('gm-rewind-committed')).toBeInTheDocument();
    rerender(surface({ ...answers, status: 'paused' }));
    await userEvent.click(screen.getByTestId('gm-rewind-cancel'));
    // No panel opens during a pause.
    expect(screen.queryByTestId('networked-gm-rewind-preview-btn')).toBeNull();
    rerender(surface(answers));
    openMatchDetails();
    expect(screen.getByTestId('networked-gm-rewind-preview-btn')).toBeEnabled();
  });

  it('a campaign-receipt-delivered refusal keeps the dialog open with its phrasing', async () => {
    const onPreviewRewind = jest.fn().mockResolvedValue(PREVIEW_ANSWER);
    const onConfirmRewind = jest.fn().mockResolvedValue(COMMIT_REFUSED);
    renderSurface({ onPreviewRewind, onConfirmRewind });
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-confirm')).toBeEnabled(),
    );
    await userEvent.click(screen.getByTestId('gm-rewind-confirm'));
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-refusal')).toHaveTextContent(
        /campaign has already taken delivery/i,
      ),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('raw operator text');
    expect(screen.queryByTestId('gm-rewind-committed')).not.toBeInTheDocument();
  });

  it('closes on cancel and applies nothing', async () => {
    const onPreviewRewind = jest.fn().mockResolvedValue(PREVIEW_ANSWER);
    const onConfirmRewind = jest.fn();
    renderSurface({ onPreviewRewind, onConfirmRewind });
    await userEvent.click(
      screen.getByTestId('networked-gm-rewind-preview-btn'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-cancel')).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByTestId('gm-rewind-cancel'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onConfirmRewind).not.toHaveBeenCalled();
  });
});
