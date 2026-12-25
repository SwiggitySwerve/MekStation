/**
 * Unit tests for the host intent router (§5.3 + §7.2).
 */

import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  GamePhase,
  GameEventType,
  LockState,
  GameSide,
  GameStatus,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { resolveHeatPhase } from '@/utils/gameplay/gameSessionHeat';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import {
  createHostIntentRouter,
  type IHostIntentRouterAdapter,
} from '../hostIntentRouter';
import {
  buildActivateMovementEnhancementIntent,
  buildConcedeIntent,
  buildDeclareMovementIntent,
  buildDeclareAttackIntent,
  buildDeclarePhysicalIntent,
  buildEndPhaseIntent,
  buildGoProneIntent,
  buildChangeAltitudeIntent,
  buildStandIntent,
  type IIntentTranslationAuthorityContext,
} from '../intentTranslation';

const FIXED_TIMESTAMP = '2026-04-30T00:00:00.000Z';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';

function fixtureUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'host-0',
      name: 'Wasp',
      side: GameSide.Player,
      unitRef: 'wsp-1a',
      pilotRef: 'p-host',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'guest-0',
      name: 'Cicada',
      side: GameSide.Opponent,
      unitRef: 'cda-2a',
      pilotRef: 'p-guest',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function fixtureSession(): IGameSession {
  const session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
    },
    fixtureUnits(),
    {
      id: 'match-1',
      createdAt: FIXED_TIMESTAMP,
      hostPeerId: HOST_PEER,
      guestPeerId: GUEST_PEER,
      sideOwners: {
        [GameSide.Player]: HOST_PEER,
        [GameSide.Opponent]: GUEST_PEER,
      },
    },
  );
  let started = startGame(session, GameSide.Player);
  started = rollInitiative(started, GameSide.Player, () => 6);
  return advancePhase(started);
}

function makeAdapter(initial: IGameSession): {
  adapter: IHostIntentRouterAdapter;
  appended: IGameEvent[];
  concededSides: GameSide[];
  standAttempts: string[];
  proneAttempts: string[];
  altitudeOrders: string[];
  enhancementActivations: Array<{
    unitId: string;
    enhancement: 'MASC' | 'Supercharger';
  }>;
  advancedPhases: GamePhase[];
  rejections: { reason: string; detail?: string }[];
  setSession: (session: IGameSession) => void;
  setGuestPending: (pending: boolean) => void;
} {
  let session = initial;
  let guestPending = false;
  const appended: IGameEvent[] = [];
  const concededSides: GameSide[] = [];
  const standAttempts: string[] = [];
  const proneAttempts: string[] = [];
  const altitudeOrders: string[] = [];
  const enhancementActivations: Array<{
    unitId: string;
    enhancement: 'MASC' | 'Supercharger';
  }> = [];
  const advancedPhases: GamePhase[] = [];
  const rejections: { reason: string; detail?: string }[] = [];
  const authority: IIntentTranslationAuthorityContext = {
    movementGrid: createHexGrid({ radius: 8 }),
    movementByUnit: new Map([['guest-0', { walkMP: 4, runMP: 6, jumpMP: 0 }]]),
  };

  const adapter: IHostIntentRouterAdapter = {
    getSession: () => session,
    getTranslationAuthority: () => authority,
    appendEvent: (event) => {
      appended.push(event);
      session = appendEvent(session, event);
    },
    concede: (side) => {
      concededSides.push(side);
    },
    stand: (unitId) => {
      standAttempts.push(unitId);
    },
    goProne: (unitId) => {
      proneAttempts.push(unitId);
    },
    changeAltitude: (unitId, direction) => {
      altitudeOrders.push(`${unitId} ${direction}`);
    },
    activateMovementEnhancement: (unitId, enhancement) => {
      enhancementActivations.push({ unitId, enhancement });
    },
    advancePhase: (phase) => {
      advancedPhases.push(phase);
    },
    broadcastRejection: (rejection) => {
      rejections.push({
        reason: String(rejection.reason),
        detail: rejection.detail,
      });
    },
    isGuestPending: () => guestPending,
  };

  return {
    adapter,
    appended,
    concededSides,
    standAttempts,
    proneAttempts,
    altitudeOrders,
    enhancementActivations,
    advancedPhases,
    rejections,
    setSession: (next) => {
      session = next;
    },
    setGuestPending: (pending) => {
      guestPending = pending;
    },
  };
}

function guestForwardMove(session: IGameSession): {
  readonly from: { readonly q: number; readonly r: number };
  readonly to: { readonly q: number; readonly r: number };
  readonly facing: Facing;
} {
  const guest = session.currentState.units['guest-0'];
  return {
    from: guest.position,
    to: { q: guest.position.q, r: guest.position.r + 1 },
    facing: guest.facing,
  };
}

describe('hostIntentRouter', () => {
  it('§5.3: applies translated events on a valid intent', () => {
    const session = fixtureSession();
    const harness = makeAdapter(session);
    const router = createHostIntentRouter(harness.adapter);
    const move = guestForwardMove(session);

    const intent = buildDeclareMovementIntent(GUEST_PEER, {
      unitId: 'guest-0',
      from: move.from,
      to: move.to,
      facing: move.facing,
      movementType: MovementType.Walk,
      mpUsed: 1,
      heatGenerated: 0,
    });
    const result = router.handleIntent(intent);

    expect(result.outcome).toBe('applied');
    if (result.outcome !== 'applied') return;
    expect(result.events.map((e) => e.type)).toEqual([
      'movement_declared',
      'movement_locked',
    ]);
    expect(harness.appended.map((e) => e.type)).toEqual([
      'movement_declared',
      'movement_locked',
    ]);
    expect(harness.rejections).toEqual([]);
  });

  it('routes a guest-owned go-prone intent through the authoritative host command path', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);

    const result = router.handleIntent(
      buildGoProneIntent(GUEST_PEER, { unitId: 'guest-0' }),
    );

    expect(result.outcome).toBe('applied');
    if (result.outcome !== 'applied') return;
    expect(result.events).toEqual([]);
    expect(result.command).toEqual({
      kind: 'goProne',
      unitId: 'guest-0',
    });
    expect(harness.proneAttempts).toEqual(['guest-0']);
    expect(harness.appended).toEqual([]);
    expect(harness.rejections).toEqual([]);
  });

  it('routes a guest-owned altitude order through the host command path', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);

    const result = router.handleIntent(
      buildChangeAltitudeIntent(GUEST_PEER, {
        unitId: 'guest-0',
        direction: 'down',
      }),
    );

    expect(result.outcome).toBe('applied');
    expect(harness.altitudeOrders).toEqual(['guest-0 down']);
    expect(harness.rejections).toEqual([]);
  });

  it('routes a guest-owned movement enhancement activation through the host command path', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);

    const result = router.handleIntent(
      buildActivateMovementEnhancementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        enhancement: 'MASC',
      }),
    );

    expect(result.outcome).toBe('applied');
    if (result.outcome !== 'applied') return;
    expect(result.events).toEqual([]);
    expect(result.command).toEqual({
      kind: 'activateMovementEnhancement',
      unitId: 'guest-0',
      enhancement: 'MASC',
    });
    expect(harness.enhancementActivations).toEqual([
      { unitId: 'guest-0', enhancement: 'MASC' },
    ]);
    expect(harness.appended).toEqual([]);
    expect(harness.rejections).toEqual([]);
  });

  it('routes a guest-owned concede intent through the authoritative host command path', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);

    const result = router.handleIntent(
      buildConcedeIntent(GUEST_PEER, { side: GameSide.Opponent }),
    );

    expect(result.outcome).toBe('applied');
    if (result.outcome !== 'applied') return;
    expect(result.events).toEqual([]);
    expect(result.command).toEqual({
      kind: 'concede',
      side: GameSide.Opponent,
    });
    expect(harness.concededSides).toEqual([GameSide.Opponent]);
    expect(harness.appended).toEqual([]);
    expect(harness.rejections).toEqual([]);
  });

  it('routes a guest-owned end-phase intent through the authoritative host command path', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);

    const result = router.handleIntent(
      buildEndPhaseIntent(GUEST_PEER, { phase: GamePhase.Movement }),
    );

    expect(result.outcome).toBe('applied');
    if (result.outcome !== 'applied') return;
    expect(result.events).toEqual([]);
    expect(result.command).toEqual({
      kind: 'advancePhase',
      phase: GamePhase.Movement,
    });
    expect(harness.advancedPhases).toEqual([GamePhase.Movement]);
    expect(harness.appended).toEqual([]);
    expect(harness.rejections).toEqual([]);
  });

  it('routes a guest-owned stand intent through the authoritative host command path', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);

    const result = router.handleIntent(
      buildStandIntent(GUEST_PEER, { unitId: 'guest-0' }),
    );

    expect(result.outcome).toBe('applied');
    if (result.outcome !== 'applied') return;
    expect(result.events).toEqual([]);
    expect(result.command).toEqual({
      kind: 'stand',
      unitId: 'guest-0',
    });
    expect(harness.standAttempts).toEqual(['guest-0']);
    expect(harness.appended).toEqual([]);
    expect(harness.rejections).toEqual([]);
  });

  it('§5.4: rejects intents that target a unit the guest does not own', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);

    const result = router.handleIntent(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'host-0',
        from: { q: 0, r: 0 },
        to: { q: 1, r: 0 },
        facing: Facing.Northeast,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 0,
      }),
    );

    expect(result.outcome).toBe('rejected');
    if (result.outcome !== 'rejected') return;
    expect(result.reason).toBe('unowned-unit');
    expect(harness.appended).toEqual([]);
    expect(harness.rejections).toEqual([{ reason: 'unowned-unit' }]);
  });

  it('§7.2: buffers intents while the guest is PeerPending and drains them on flush', () => {
    const session = fixtureSession();
    const harness = makeAdapter(session);
    const router = createHostIntentRouter(harness.adapter);
    const move = guestForwardMove(session);

    harness.setGuestPending(true);
    const intent = buildDeclareMovementIntent(GUEST_PEER, {
      unitId: 'guest-0',
      from: move.from,
      to: move.to,
      facing: move.facing,
      movementType: MovementType.Walk,
      mpUsed: 1,
      heatGenerated: 0,
    });
    const buffered = router.handleIntent(intent);

    expect(buffered.outcome).toBe('buffered');
    expect(harness.appended).toEqual([]);
    expect(router.getBufferState().pending).toHaveLength(1);

    // Now the guest reconnects → flushBuffered drains and applies.
    harness.setGuestPending(false);
    const drained = router.flushBuffered();
    expect(drained).toHaveLength(1);
    expect(drained[0].outcome).toBe('applied');
    expect(harness.appended.map((e) => e.type)).toEqual([
      'movement_declared',
      'movement_locked',
    ]);
    // Buffer is empty after drain.
    expect(router.getBufferState().pending).toEqual([]);
  });

  it('flushBuffered is a no-op when no intents are pending', () => {
    const harness = makeAdapter(fixtureSession());
    const router = createHostIntentRouter(harness.adapter);
    expect(router.flushBuffered()).toEqual([]);
    expect(harness.appended).toEqual([]);
  });
});

it.each([false, true])(
  'refuses committed declarations without appending through the router (buffered=%s)',
  (buffered) => {
    for (const phase of [GamePhase.WeaponAttack, GamePhase.PhysicalAttack]) {
      const initial = fixtureSession();
      let session = {
        ...initial,
        currentState: { ...initial.currentState, phase },
      };
      session = withUnitState(session, 'guest-0', {
        ...session.currentState.units['guest-0'],
        lockState: LockState.Locked,
      });
      const harness = makeAdapter(session);
      harness.setGuestPending(buffered);
      const router = createHostIntentRouter(harness.adapter);
      const intent =
        phase === GamePhase.WeaponAttack
          ? buildDeclareAttackIntent(GUEST_PEER, {
              attackerId: 'guest-0',
              targetId: 'host-0',
              weapons: ['ml-1'],
              toHitNumber: 7,
            })
          : buildDeclarePhysicalIntent(GUEST_PEER, {
              attackerId: 'guest-0',
              targetId: 'host-0',
              attackType: 'punch',
            });
      const result = router.handleIntent(intent);
      if (buffered) {
        expect(result.outcome).toBe('buffered');
        harness.setGuestPending(false);
        expect(router.flushBuffered()).toEqual([
          expect.objectContaining({
            outcome: 'rejected',
            reason: 'unsupported-intent',
            detail: 'unit-already-committed',
          }),
        ]);
      } else
        expect(result).toMatchObject({
          outcome: 'rejected',
          reason: 'unsupported-intent',
          detail: 'unit-already-committed',
        });
      expect(harness.appended).toEqual([]);
      expect(harness.adapter.getSession()).toBe(session);
    }
  },
);

it('C10 routes a P2P heat command through the resolver and mirrors its recorded events', () => {
  let initial = fixtureSession();
  for (const entry of [
    {
      type: GameEventType.PhaseChanged,
      payload: {
        fromPhase: initial.currentState.phase,
        toPhase: GamePhase.Heat,
      },
    },
    {
      type: GameEventType.EmpMinefieldEffectApplied,
      payload: {
        unitId: 'guest-0',
        hex: { q: 0, r: 0 },
        roll: 9,
        modifier: 0,
        modifiedRoll: 9,
        effect: 'shutdown',
        durationTurns: 2,
        source: 'minefield',
      },
    },
  ]) {
    initial = appendEvent(initial, {
      ...createEventBase(
        initial.id,
        initial.events.length,
        entry.type,
        initial.currentState.turn,
        GamePhase.Heat,
        'guest-0',
      ),
      payload: entry.payload,
    });
  }
  const harness = makeAdapter(initial);
  const router = createHostIntentRouter({
    ...harness.adapter,
    advancePhase: () => {
      const before = harness.adapter.getSession();
      if (!before) throw new Error('missing P2P host session');
      harness.setSession(
        advancePhase(
          resolveHeatPhase(before, () => {
            throw new Error('EMP startup must not consume dice');
          }),
        ),
      );
    },
  });
  expect(
    router.handleIntent(
      buildEndPhaseIntent(GUEST_PEER, { phase: GamePhase.Heat }),
    ).outcome,
  ).toBe('applied');
  const resolved = harness.adapter.getSession();
  expect(resolved?.currentState.units['guest-0'].shutdown).toBe(true);
  const tail = resolved?.events.slice(initial.events.length) ?? [];
  expect(tail.filter((e) => e.type === GameEventType.StartupAttempt)).toEqual(
    [],
  );
  const mirrored = tail.reduce(appendEvent, initial);
  expect(mirrored.currentState).toEqual(resolved?.currentState);
});
