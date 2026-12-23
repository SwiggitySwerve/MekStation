import type { IEncounter } from '@/types/encounter';

import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';

import {
  encounterTransitionError,
  recalculateEncounterLifecycleStatus,
} from '../EncounterLifecycle';

interface IEncounterModelState {
  readonly status: EncounterStatus;
  readonly gameSessionId: string | undefined;
  readonly hasPlayerForce: boolean;
  readonly hasOpponentForce: boolean;
  readonly hasVictoryConditions: boolean;
}

type EncounterModelAction =
  | 'recalc'
  | 'toggle-player-force'
  | 'toggle-opponent-force'
  | 'toggle-victory'
  | 'launch-s1'
  | 'launch-s2'
  | 'launch-blank'
  | 'restart-s2'
  | 'complete-s1'
  | 'complete-s2'
  | 'demote-force-deletion'
  | 'demote-without-flag'
  | 'direct-to-draft'
  | 'direct-to-ready'
  | 'self-ack-current'
  | 'self-ack-other';

function toEncounter(s: IEncounterModelState): IEncounter {
  const force = {
    forceId: 'force-1',
    forceName: 'Lance',
    totalBV: 1000,
    unitCount: 1,
  };
  return {
    id: 'enc-model',
    name: 'Model Encounter',
    status: s.status,
    gameSessionId: s.gameSessionId,
    playerForce: s.hasPlayerForce ? force : undefined,
    opponentForce: s.hasOpponentForce ? force : undefined,
    mapConfig: {
      radius: 6,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: s.hasVictoryConditions
      ? [{ type: VictoryConditionType.DestroyAll, description: 'Destroy all' }]
      : [],
    optionalRules: [],
    createdAt: '',
    updatedAt: '',
  };
}

function stepEncounter(
  s: IEncounterModelState,
  action: EncounterModelAction,
): IEncounterModelState | null {
  const enc = toEncounter(s);
  switch (action) {
    case 'toggle-player-force': {
      const next = { ...s, hasPlayerForce: !s.hasPlayerForce };
      const nextStatus = recalculateEncounterLifecycleStatus(toEncounter(next));
      const forceDeletion =
        s.status === EncounterStatus.Launched &&
        nextStatus === EncounterStatus.Draft;
      const err = encounterTransitionError(
        toEncounter(next),
        nextStatus,
        next.gameSessionId,
        forceDeletion,
      );
      if (err !== null) return null;
      return {
        ...next,
        status: nextStatus,
        gameSessionId: forceDeletion ? undefined : next.gameSessionId,
      };
    }
    case 'toggle-opponent-force': {
      const next = { ...s, hasOpponentForce: !s.hasOpponentForce };
      const nextStatus = recalculateEncounterLifecycleStatus(toEncounter(next));
      const forceDeletion =
        s.status === EncounterStatus.Launched &&
        nextStatus === EncounterStatus.Draft;
      const err = encounterTransitionError(
        toEncounter(next),
        nextStatus,
        next.gameSessionId,
        forceDeletion,
      );
      if (err !== null) return null;
      return {
        ...next,
        status: nextStatus,
        gameSessionId: forceDeletion ? undefined : next.gameSessionId,
      };
    }
    case 'toggle-victory': {
      const next = { ...s, hasVictoryConditions: !s.hasVictoryConditions };
      const nextStatus = recalculateEncounterLifecycleStatus(toEncounter(next));
      const err = encounterTransitionError(
        toEncounter(next),
        nextStatus,
        next.gameSessionId,
      );
      if (err !== null) return null;
      return { ...next, status: nextStatus };
    }
    case 'recalc': {
      const nextStatus = recalculateEncounterLifecycleStatus(enc);
      const forceDeletion =
        s.status === EncounterStatus.Launched &&
        nextStatus === EncounterStatus.Draft;
      const err = encounterTransitionError(
        enc,
        nextStatus,
        s.gameSessionId,
        forceDeletion,
      );
      if (err !== null) return null;
      return {
        ...s,
        status: nextStatus,
        gameSessionId: forceDeletion ? undefined : s.gameSessionId,
      };
    }
    case 'launch-s1':
    case 'launch-s2':
    case 'launch-blank': {
      const sid =
        action === 'launch-s1' ? 's1' : action === 'launch-s2' ? 's2' : '   ';
      if (encounterTransitionError(enc, EncounterStatus.Launched, sid) !== null)
        return null;
      return { ...s, status: EncounterStatus.Launched, gameSessionId: sid };
    }
    case 'restart-s2': {
      if (
        encounterTransitionError(
          enc,
          EncounterStatus.Launched,
          's2',
          false,
          true,
        ) !== null
      )
        return null;
      return { ...s, status: EncounterStatus.Launched, gameSessionId: 's2' };
    }
    case 'complete-s1':
    case 'complete-s2': {
      const sid = action === 'complete-s1' ? 's1' : 's2';
      if (
        encounterTransitionError(enc, EncounterStatus.Completed, sid) !== null
      )
        return null;
      return { ...s, status: EncounterStatus.Completed, gameSessionId: sid };
    }
    case 'demote-force-deletion': {
      if (
        encounterTransitionError(
          enc,
          EncounterStatus.Draft,
          s.gameSessionId,
          true,
        ) !== null
      )
        return null;
      return { ...s, status: EncounterStatus.Draft, gameSessionId: undefined };
    }
    case 'demote-without-flag': {
      if (
        encounterTransitionError(
          enc,
          EncounterStatus.Draft,
          s.gameSessionId,
          false,
        ) !== null
      )
        return null;
      return { ...s, status: EncounterStatus.Draft };
    }
    case 'direct-to-draft': {
      if (encounterTransitionError(enc, EncounterStatus.Draft) !== null)
        return null;
      return { ...s, status: EncounterStatus.Draft };
    }
    case 'direct-to-ready': {
      if (encounterTransitionError(enc, EncounterStatus.Ready) !== null)
        return null;
      return { ...s, status: EncounterStatus.Ready };
    }
    case 'self-ack-current': {
      if (encounterTransitionError(enc, s.status, s.gameSessionId) !== null)
        return null;
      return s;
    }
    case 'self-ack-other': {
      const other = s.gameSessionId === 's1' ? 's2' : 's1';
      if (encounterTransitionError(enc, s.status, other) !== null) return null;
      return { ...s, gameSessionId: other };
    }
  }
}

const ALL_ACTIONS: readonly EncounterModelAction[] = [
  'recalc',
  'toggle-player-force',
  'toggle-opponent-force',
  'toggle-victory',
  'launch-s1',
  'launch-s2',
  'launch-blank',
  'restart-s2',
  'complete-s1',
  'complete-s2',
  'demote-force-deletion',
  'demote-without-flag',
  'direct-to-draft',
  'direct-to-ready',
  'self-ack-current',
  'self-ack-other',
];

describe('EncounterLifecycle exhaustive BFS model check', () => {
  it('proves session linkage, terminal absorption, and demotion invariants across all reachable states', () => {
    const result = verifyStateMachine<
      IEncounterModelState,
      EncounterModelAction
    >({
      initialState: {
        status: EncounterStatus.Draft,
        gameSessionId: undefined,
        hasPlayerForce: false,
        hasOpponentForce: false,
        hasVictoryConditions: false,
      },
      actions: ALL_ACTIONS,
      step: stepEncounter,
      stateKey: (s) =>
        `${s.status}|${s.gameSessionId ?? 'none'}|${Number(s.hasPlayerForce)}${Number(s.hasOpponentForce)}${Number(s.hasVictoryConditions)}`,
      invariants: [
        {
          name: 'launched-or-completed-has-nonblank-session',
          check: (s) =>
            (s.status !== EncounterStatus.Launched &&
              s.status !== EncounterStatus.Completed) ||
            Boolean(s.gameSessionId?.trim()),
        },
        {
          name: 'draft-or-ready-has-no-stale-session',
          check: (s) =>
            (s.status !== EncounterStatus.Draft &&
              s.status !== EncounterStatus.Ready) ||
            s.gameSessionId === undefined,
        },
      ],
      transitionInvariants: [
        {
          name: 'completed-is-terminal-for-status-and-session',
          check: (from, _action, to) =>
            from.status !== EncounterStatus.Completed ||
            (to.status === EncounterStatus.Completed &&
              to.gameSessionId === from.gameSessionId),
        },
        {
          name: 'ordinary-session-cannot-be-reassigned-without-restart',
          check: (from, action, to) =>
            action === 'restart-s2' ||
            from.gameSessionId === undefined ||
            to.status === EncounterStatus.Draft ||
            to.gameSessionId === from.gameSessionId,
        },
      ],
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBeGreaterThan(20);
  });

  it('rejects corrupt/stale linkage on same-status acknowledgement across every status', () => {
    // Stale linkage on Draft/Ready and missing linkage on Launched/Completed
    // must never be silently adopted by self-transition acknowledgement.
    const corruptCases: readonly {
      readonly label: string;
      readonly state: IEncounterModelState;
    }[] = [
      {
        label: 'Draft with stale sessionId',
        state: {
          status: EncounterStatus.Draft,
          gameSessionId: 'stale-s1',
          hasPlayerForce: false,
          hasOpponentForce: false,
          hasVictoryConditions: false,
        },
      },
      {
        label: 'Ready with stale sessionId',
        state: {
          status: EncounterStatus.Ready,
          gameSessionId: 'stale-s1',
          hasPlayerForce: true,
          hasOpponentForce: true,
          hasVictoryConditions: true,
        },
      },
      {
        label: 'Launched with missing sessionId',
        state: {
          status: EncounterStatus.Launched,
          gameSessionId: undefined,
          hasPlayerForce: true,
          hasOpponentForce: true,
          hasVictoryConditions: true,
        },
      },
      {
        label: 'Completed with missing sessionId',
        state: {
          status: EncounterStatus.Completed,
          gameSessionId: undefined,
          hasPlayerForce: true,
          hasOpponentForce: true,
          hasVictoryConditions: true,
        },
      },
    ];

    for (const c of corruptCases) {
      const enc = toEncounter(c.state);
      const err = encounterTransitionError(
        enc,
        c.state.status,
        c.state.gameSessionId,
      );
      expect({ case: c.label, err }).toEqual({
        case: c.label,
        err: expect.any(String),
      });
    }

    const draft = toEncounter({
      status: EncounterStatus.Draft,
      gameSessionId: undefined,
      hasPlayerForce: true,
      hasOpponentForce: true,
      hasVictoryConditions: true,
    });
    const ready = toEncounter({
      status: EncounterStatus.Ready,
      gameSessionId: undefined,
      hasPlayerForce: true,
      hasOpponentForce: true,
      hasVictoryConditions: true,
    });
    expect(
      encounterTransitionError(draft, EncounterStatus.Ready, 'stale-s1'),
    ).toEqual(expect.any(String));
    expect(
      encounterTransitionError(ready, EncounterStatus.Draft, 'stale-s1'),
    ).toEqual(expect.any(String));
  });
});
