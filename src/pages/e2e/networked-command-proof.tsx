import { useCallback, useEffect, useMemo, useState } from 'react';

import type { GmRewindPreviewOutcome } from '@/components/multiplayer/gmRewindPreviewPhrasing';
import type { ICommandCommitResult } from '@/types/command-screen';
import type {
  IGameEvent,
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { buildPlayerSafeCommandResultEvent } from '@/lib/command-screen';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { useLobbyBattleRoster } from '@/pages-modules/multiplayer/useLobbyMovementCapabilities';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

type ViewerRole = 'host' | 'guest';

interface IStoredProofState {
  readonly role: ViewerRole;
  readonly events: readonly IGameEvent[];
  readonly intentLog: readonly string[];
}

const STORAGE_KEY = 'mekstation:e2e:networked-command-proof:v4';

const SEATS: readonly IMatchSeat[] = [
  {
    slotId: 'alpha-1',
    side: 'Alpha',
    seatNumber: 1,
    occupant: { playerId: 'pid_host', displayName: 'Host GM' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'bravo-1',
    side: 'Bravo',
    seatNumber: 1,
    occupant: { playerId: 'pid_guest', displayName: 'Guest Player' },
    kind: 'human',
    ready: true,
  },
];

const isTestEnv =
  process.env.NODE_ENV === 'development' ||
  process.env.NODE_ENV === 'test' ||
  process.env.NEXT_PUBLIC_E2E_MODE === 'true';

export default function NetworkedCommandProofPage(): React.JSX.Element {
  const baseSession = useMemo(() => buildAuthoritativeSession(), []);
  const [role, setRole] = useState<ViewerRole>('host');
  const [events, setEvents] = useState<readonly IGameEvent[]>(
    baseSession.events,
  );
  const [intentLog, setIntentLog] = useState<readonly string[]>([]);
  const [previewText, setPreviewText] = useState('No host preview yet.');
  const [canApproveCorrection, setCanApproveCorrection] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readStoredState();
    if (stored) {
      setRole(stored.role);
      setEvents(stored.events);
      setIntentLog(stored.intentLog);
      setPreviewText(
        stored.events.length > baseSession.events.length
          ? 'Replay restored from persisted event log.'
          : 'No host preview yet.',
      );
    }
    setHydrated(true);
  }, [baseSession.events.length]);

  useEffect(() => {
    if (!hydrated) return;
    writeStoredState({ role, events, intentLog });
  }, [events, hydrated, intentLog, role]);

  const mirrorSession = useMemo(() => buildMirrorSession(events), [events]);
  const playerId = role === 'host' ? 'pid_host' : 'pid_guest';
  const roster = useLobbyBattleRoster(
    isTestEnv ? mirrorSession : null,
    SEATS,
    playerId,
  );

  const reset = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    setRole('host');
    setEvents(baseSession.events);
    setIntentLog([]);
    setPreviewText('No host preview yet.');
    setCanApproveCorrection(false);
  }, [baseSession.events]);

  const recordIntent = useCallback(
    (intent: IGameIntent): boolean => {
      setIntentLog((current) => current.concat(`${playerId}:${intent.type}`));
      return true;
    },
    [playerId],
  );

  const previewGmCorrection =
    useCallback(async (): Promise<GmRewindPreviewOutcome> => {
      setPreviewText('Preview ready: Atlas correction will be published.');
      setCanApproveCorrection(true);
      return {
        kind: 'preview',
        matchId: 'networked-command-proof',
        targetRevision: 0,
        priorHead: { branchId: 'root', revision: 0, effectiveGeneration: 0 },
        changedViewerIds: [],
        entries: [],
      };
    }, []);

  const approveGmCorrection = useCallback(() => {
    setCanApproveCorrection(false);
    setEvents((current) => {
      if (current.some(isProofCommandResultEvent)) return current;
      return current.concat([
        makeGmCommandResultEvent(current.length, baseSession.currentState.turn),
      ]);
    });
    setPreviewText('Approved: public command result published.');
  }, [baseSession]);

  if (!isTestEnv) {
    return (
      <main className="bg-surface-deep text-text-theme-primary min-h-screen p-8">
        <h1>Not Available</h1>
        <p>This page is only available in development or E2E mode.</p>
      </main>
    );
  }

  return (
    <main
      data-testid="networked-command-proof-harness"
      className="bg-surface-deep text-text-theme-primary flex h-dvh min-h-0 flex-col gap-4 p-4"
    >
      <header className="border-border-theme-subtle bg-surface-deep flex flex-wrap items-center gap-2 rounded-lg border p-3">
        <span className="text-sm font-semibold">
          Networked Command E2E Proof
        </span>
        <button
          type="button"
          data-testid="network-proof-role-host"
          onClick={() => setRole('host')}
          className={roleButtonClass(role === 'host')}
        >
          Host GM
        </button>
        <button
          type="button"
          data-testid="network-proof-role-guest"
          onClick={() => setRole('guest')}
          className={roleButtonClass(role === 'guest')}
        >
          Guest
        </button>
        <button
          type="button"
          data-testid="network-proof-reset"
          onClick={reset}
          className="border-border-theme text-text-theme-primary hover:bg-surface-base rounded border px-3 py-1.5 text-sm"
        >
          Reset
        </button>
        <span
          data-testid="network-proof-replay-event-count"
          className="border-border-theme-subtle text-text-theme-secondary ml-auto rounded border px-2 py-1 text-xs"
        >
          events:{events.length}
        </span>
      </header>

      <section className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-3 lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)]">
        <NetworkedGameSurface
          key={playerId}
          fitViewport
          movementCapabilities={roster?.capabilities}
          playerAdapted={roster?.playerAdapted}
          mirrorSession={mirrorSession}
          mirrorEvents={events}
          seats={SEATS}
          playerId={playerId}
          hostPlayerId="pid_host"
          status="ready"
          pausedInfo={null}
          closedInfo={null}
          intentError={null}
          onClearIntentError={() => {}}
          onSendGameIntent={recordIntent}
          onPreviewHostGmCorrection={previewGmCorrection}
          onApproveHostGmCorrection={approveGmCorrection}
          canApproveHostGmCorrection={canApproveCorrection}
        />

        <aside className="border-border-theme-subtle bg-surface-deep space-y-3 rounded-lg border p-3 text-sm">
          <div>
            <h2 className="text-text-theme-secondary font-semibold">
              GM Preview
            </h2>
            <p data-testid="network-proof-preview-status">{previewText}</p>
          </div>
          <div>
            <h2 className="text-text-theme-secondary font-semibold">
              Intent Log
            </h2>
            <ul data-testid="network-proof-intent-log" className="space-y-1">
              {intentLog.length === 0 ? (
                <li>No intents submitted.</li>
              ) : (
                intentLog.map((entry, index) => (
                  <li key={`${entry}-${index}`}>{entry}</li>
                ))
              )}
            </ul>
          </div>
        </aside>
      </section>
    </main>
  );
}

function roleButtonClass(active: boolean): string {
  return active
    ? 'rounded border border-sky-500 bg-sky-600/30 px-3 py-1.5 text-sm text-sky-100'
    : 'rounded border border-border-theme px-3 py-1.5 text-sm text-text-theme-secondary hover:bg-surface-base';
}

function buildAuthoritativeSession(): IGameSession {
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
    {
      id: 'networked-command-proof',
      createdAt: '2026-06-30T00:00:00.000Z',
      sequencedTurns: true,
    },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, undefined, () => 3);
  session = chooseFirstMover(session, GameSide.Player, GameSide.Player);
  return advancePhase(session);
}

function makeGmCommandResultEvent(sequence: number, turn: number): IGameEvent {
  const result: ICommandCommitResult<
    { summary: string; changedStateRefs: readonly string[] },
    { reason: string; hiddenNotes: string }
  > = {
    commandId: 'gm.tactical.correct-damage',
    previewId: `preview-damage-${sequence}`,
    domain: 'combat',
    status: 'committed',
    authority: 'host-gm',
    subjectRefs: [{ id: 'player-1', type: 'unit', label: 'Atlas' }],
    publicEffect: {
      summary: 'Atlas armor corrected by the host GM.',
      changedStateRefs: ['unit:player-1:armor'],
    },
    privateMetadata: {
      reason: 'Hidden GM adjudication reason.',
      hiddenNotes: 'Secret objective branch remains private.',
    },
    diagnosticEvent: 'command_gm_intervention_committed',
    committedAt: '2026-06-30T12:00:00.000Z',
  };

  return buildPlayerSafeCommandResultEvent({
    gameId: 'networked-command-proof',
    sequence,
    turn,
    phase: GamePhase.Movement,
    actorId: 'pid_host',
    source: 'host-gm-intervention',
    result,
    timestamp: '2026-06-30T12:00:01.000Z',
  });
}

function isProofCommandResultEvent(event: IGameEvent): boolean {
  const payload = event.payload as { result?: { commandId?: string } };
  return payload.result?.commandId === 'gm.tactical.correct-damage';
}

function readStoredState(): IStoredProofState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IStoredProofState>;
    if (parsed.role !== 'host' && parsed.role !== 'guest') return null;
    if (!Array.isArray(parsed.events) || !Array.isArray(parsed.intentLog)) {
      return null;
    }
    return {
      role: parsed.role,
      events: parsed.events as readonly IGameEvent[],
      intentLog: parsed.intentLog.filter(
        (entry): entry is string => typeof entry === 'string',
      ),
    };
  } catch {
    return null;
  }
}

function writeStoredState(state: IStoredProofState): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
