/**
 * Event-log ownership, checked by the type checker (A6, PARITY-PLAN §197).
 *
 * Only the event-log owner may build an IGameSession that sets `events` or
 * `currentState`: createGameSession and hydrateGameSessionFromEvents
 * (gameSessionCore.ts) and appendEvent (gameSessionEvents.ts). A session built
 * anywhere else carries a state no event of its log produced, which an
 * incremental append would persist (D-8). Existing builders are allow-listed
 * by file and enclosing function, each with its reason.
 *
 * Also proves the test-only fault seam (eventLogFault.test-helpers.ts) is
 * imported by no non-test file.
 *
 * Reads src/ only.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const SRC = path.resolve(__dirname, '../..');
const ROOT = path.dirname(SRC);
const TEST_FILE =
  /(?:^|\/)(?:__tests__|__mocks__)\/|\.(?:test|spec|test-helpers)\.[cm]?[jt]sx?$/;
const SESSION_TYPES = 'src/types/gameplay/GameSessionStateTypes.ts';
const LOG_KEYS = new Set(['events', 'currentState']);
const FAULT_SEAM = 'eventLogFault.test-helpers';

/** `<repo-relative file>#<enclosing function>` */
const OWNER = new Set([
  'src/utils/gameplay/gameSessionCore.ts#createGameSession',
  'src/utils/gameplay/gameSessionCore.ts#hydrateGameSessionFromEvents',
  'src/utils/gameplay/gameSessionEvents.ts#appendEvent',
]);

/**
 * Builders outside the owner, by kind (Root, §197 follow-up):
 * - test-or-fixture: permanent; fixtures, stories and harness pages.
 * - production-follow-up: owed fixes; this set may only shrink (see the
 *   PRODUCTION_FOLLOW_UPS check below).
 * - checkpoint-carrier: permanent; a literal that only carries a session's
 *   events into a checkpoint row, which recovery refolds (see its entry).
 *
 * An entry exempts exactly the literals in `shapes`, by source text with all
 * whitespace removed, and as many of each as listed: never the function as a
 * whole, so another literal in it (a nested callback included) is still an
 * offender, and so is the same shape anywhere else. Editing a listed literal
 * is a deliberate edit of its entry.
 */
interface IAllowedBuilder {
  readonly kind:
    | 'test-or-fixture'
    | 'production-follow-up'
    | 'checkpoint-carrier';
  readonly reason: string;
  readonly shapes: readonly string[];
}

const MATCH_RECOVERY_CARRIER =
  'src/lib/multiplayer/server/MatchRecovery.ts#recoveredCheckpoint';
const MATCH_PROJECTOR =
  'src/lib/multiplayer/server/MatchSessionProjector.ts#createMatchSessionProjector';

const ALLOWED: Readonly<Record<string, IAllowedBuilder>> = {
  'src/__fixtures__/gameplay/demoSession.ts#createDemoSession': {
    kind: 'test-or-fixture',
    reason: 'demo fixture: a hand-built state over a three-event log',
    shapes: [
      '{id:gameId,createdAt:now,updatedAt:now,config,units:[playerUnit,opponentUnit],events,currentState:gameState,}',
    ],
  },
  'src/components/gameplay/CombatPlanningPanel.stories.tsx#createSession': {
    kind: 'test-or-fixture',
    reason: 'Storybook fixture: a hand-built state with an empty log',
    shapes: [
      "{id:'storybook-combat-session',createdAt:'2026-04-29T03:00:00.000Z',updatedAt:'2026-04-29T03:14:00.000Z',config:{mapRadius:5,turnLimit:12,victoryConditions:['destroy_opponent'],optionalRules:[],},units,events:[],currentState:{gameId:'storybook-combat-session',status:GameStatus.Active,turn:2,phase,activationIndex:0,initiativeWinner:GameSide.Player,firstMover:GameSide.Opponent,units:{atlas:createUnitState('atlas',GameSide.Player,{q:0,r:0},playerLockState,),hunchback:createUnitState('hunchback',GameSide.Opponent,{q:3,r:-1},LockState.Pending,),},turnEvents:[],},}",
    ],
  },
  'src/pages/e2e/intel-tier-projection.tsx#buildSyntheticSession': {
    kind: 'test-or-fixture',
    reason: 'E2E harness page: a hand-built state with an empty log',
    shapes: [
      "{id:'intel-tier-harness-session',createdAt:'2026-05-21T00:00:00.000Z',updatedAt:'2026-05-21T00:00:00.000Z',units:[friendlyUnit,opponentUnit],currentState,events:[],config:{mapRadius:5,turnLimit:0,victoryConditions:['elimination'],optionalRules:[],},sideOwners:{[GameSide.Player]:VIEWER_PLAYER_ID,[GameSide.Opponent]:OPPONENT_PLAYER_ID,},}",
    ],
  },
  'src/testing/tactical-map.combat-scenarios.core.ts#tacticalMapCombatSession':
    {
      kind: 'test-or-fixture',
      reason:
        'tactical-map scenario harness: overlays a hand-built combat state',
      shapes: [
        '{...session,currentState:{...session.currentState,units:overlayUnitStates(session.currentState.units,combatState.units),...(combatState.c3State?{c3State:combatState.c3State}:{}),},}',
      ],
    },
  'src/testing/tactical-map.target-terrain-scenarios.ts#tacticalMapTargetTerrainCombatSession':
    {
      kind: 'test-or-fixture',
      reason:
        'tactical-map target-terrain harness: overlays a hand-built combat state',
      shapes: [
        '{...session,currentState:{...session.currentState,units:overlayUnitStates(session.currentState.units,tacticalMapTargetTerrainModifierCombatState.units,),},}',
      ],
    },
  [MATCH_PROJECTOR]: {
    kind: 'production-follow-up',
    reason:
      'replay projector initial value: a frozen sentinel session with an empty log, replaced by the first applied event',
    shapes: [
      "{id:matchId,matchId,createdAt:'',updatedAt:'',config:SENTINEL_CONFIG,units:Object.freeze([]),events:Object.freeze([]),currentState:SENTINEL_STATE,}",
    ],
  },
  'src/simulation/generator/ScenarioGenerator.ts#generate': {
    kind: 'production-follow-up',
    reason: 'simulation scenario: a hand-built initial state with an empty log',
    shapes: [
      '{id:`sim-${config.seed}`,createdAt:now,updatedAt:now,config:gameConfig,units:gameUnits,events:[],currentState:gameState,}',
    ],
  },
  'src/simulation/snapshot/SnapshotManager.ts#loadSnapshot': {
    kind: 'production-follow-up',
    reason:
      'simulation snapshot load: a hand-built state beside the saved events',
    shapes: [
      '{id:`snapshot-${snapshot.seed}`,createdAt:snapshot.timestamp,updatedAt:snapshot.timestamp,config:gameConfig,units:[],events:snapshot.events,currentState:{gameId:`snapshot-${snapshot.seed}`,status:GameStatus.Active,turn:1,phase:GamePhase.Initiative,activationIndex:0,units:{},turnEvents:[],},}',
    ],
  },
  'src/simulation/runner/SimulationRunner.nativeUnits.ts#tryResolveNativeRunnerHit':
    {
      kind: 'production-follow-up',
      reason:
        'native-unit hit resolution: wraps the runner state and log for one resolver call',
      shapes: [
        '{id:options.gameId,config:created.config,units:created.units,events:[...events],currentState,createdAt:events[0].timestamp,updatedAt:events[0].timestamp,}',
      ],
    },
  'src/engine/InteractiveSession.actions.attackProjection.ts#enrichAttackDeclaredEventFromProjection':
    {
      kind: 'production-follow-up',
      reason:
        'rewrites the declaration and refolds with deriveFoldedState (owned); F2 follow-up: build the declaration complete before append',
      shapes: [
        '{...session,events,currentState:deriveFoldedState(session.id,events),}',
      ],
    },
  'src/lib/p2p/intentTranslationCombatTranslators.ts#translateDeclareAttack': {
    kind: 'production-follow-up',
    reason:
      'appends AttackLocked to the log without folding it; leaves with the build under §193',
    shapes: [
      '{...updatedSession,events:[...updatedSession.events,createAttackLockedEvent(updatedSession.id,updatedSession.events.length,session.currentState.turn,payload.attackerId,),],}',
    ],
  },
  'src/stores/useGameplayStore.actionHandlers.ts#handleUndoAction': {
    kind: 'production-follow-up',
    reason: 'undo: drops the last event and replays to the previous sequence',
    shapes: [
      '{...session,events:session.events.slice(0,-1),currentState:replayToSequence(session,previousSequence),updatedAt:newDate().toISOString(),}',
    ],
  },
  /**
   * MatchRecovery's literal only carries a recovered match's events into its
   * checkpoint row. A later recovery reads the row back through JSON.parse and
   * rebuilds every derived field with foldMatchSession; it never reads the
   * row's currentState. Nothing appends onto it, and the A6 collector logged
   * no unowned append from it over the full unit project. If code ever appends
   * onto it, it must become owned first: pass the owned session itself (drop
   * the copy) or mark the copy with markNotFolded so appendEvent refuses it.
   */
  [MATCH_RECOVERY_CARRIER]: {
    kind: 'checkpoint-carrier',
    reason:
      'checkpoint row carrier: events only; recovery refolds them and never reads currentState',
    shapes: ['{...state,events:[...state.events]}'],
  },
};

/**
 * The production-follow-up entries as of A6. Fixing one removes it here and
 * from ALLOWED and lowers the ceiling; adding one is a deliberate edit of all
 * three.
 */
const PRODUCTION_FOLLOW_UPS = [
  'src/engine/InteractiveSession.actions.attackProjection.ts#enrichAttackDeclaredEventFromProjection',
  'src/lib/multiplayer/server/MatchSessionProjector.ts#createMatchSessionProjector',
  'src/lib/p2p/intentTranslationCombatTranslators.ts#translateDeclareAttack',
  'src/simulation/generator/ScenarioGenerator.ts#generate',
  'src/simulation/runner/SimulationRunner.nativeUnits.ts#tryResolveNativeRunnerHit',
  'src/simulation/snapshot/SnapshotManager.ts#loadSnapshot',
  'src/stores/useGameplayStore.actionHandlers.ts#handleUndoAction',
] as const;
const PRODUCTION_FOLLOW_UP_CEILING = 7;

interface ISessionLiteral {
  /** `<repo-relative file>:<line>` */
  readonly at: string;
  /** The literal's source text with all whitespace removed. */
  readonly shape: string;
}

type SessionLiteralHits = ReadonlyMap<string, readonly ISessionLiteral[]>;

/**
 * Literals the owner did not build and no ALLOWED entry lists: per function,
 * each listed shape exempts one literal, as many times as it is listed.
 */
function offendersOf(hits: SessionLiteralHits): string[] {
  return [...hits]
    .filter(([key]) => !OWNER.has(key))
    .flatMap(([key, literals]) => {
      const unclaimed = [...(ALLOWED[key]?.shapes ?? [])];
      return literals
        .filter((literal) => {
          const at = unclaimed.indexOf(literal.shape);
          if (at === -1) return true;
          unclaimed.splice(at, 1);
          return false;
        })
        .map((literal) => literal.at);
    });
}

/** ALLOWED entries whose listed shapes no longer match the source exactly. */
function staleEntriesOf(hits: SessionLiteralHits): string[] {
  const sorted = (shapes: readonly string[]): string[] => [...shapes].sort();
  return Object.entries(ALLOWED)
    .filter(
      ([key, entry]) =>
        JSON.stringify(
          sorted((hits.get(key) ?? []).map((hit) => hit.shape)),
        ) !== JSON.stringify(sorted(entry.shapes)),
    )
    .map(([key]) => key);
}

function repoPath(file: string): string {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts'))
      out.push(full);
  }
  return out;
}

function setsLogKey(node: ts.ObjectLiteralExpression): boolean {
  return node.properties.some(
    (property) =>
      property.name !== undefined &&
      ts.isIdentifier(property.name) &&
      LOG_KEYS.has(property.name.text),
  );
}

function enclosingFunctionName(node: ts.Node): string {
  for (let at = node.parent; at; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) && at.name)
      return at.name.getText();
    if (
      (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) &&
      (ts.isVariableDeclaration(at.parent) ||
        ts.isPropertyDeclaration(at.parent))
    )
      return at.parent.name.getText();
  }
  return '<module>';
}

interface IScan {
  readonly nonTestFiles: readonly string[];
  readonly hits: SessionLiteralHits;
}

/** Literals typed as (or assignable to) IGameSession that set the log. */
function scanSessionLiterals(): IScan {
  const nonTestFiles = sourceFiles(SRC).filter(
    (file) => !TEST_FILE.test(repoPath(file)),
  );
  const candidates = nonTestFiles.filter((file) => {
    const text = readFileSync(file, 'utf8');
    if (!/\b(?:events|currentState)\b/.test(text)) return false;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    let found = false;
    const visit = (node: ts.Node): void => {
      if (found) return;
      if (ts.isObjectLiteralExpression(node) && setsLogKey(node)) found = true;
      else ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  });

  const config = ts.readConfigFile(
    path.join(ROOT, 'tsconfig.json'),
    ts.sys.readFile,
  );
  const { options } = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    ROOT,
  );
  const sessionTypesFile = path.join(ROOT, SESSION_TYPES);
  const program = ts.createProgram({
    rootNames: [...candidates, sessionTypesFile],
    options: { ...options, noEmit: true, incremental: false },
  });
  const checker = program.getTypeChecker();
  let sessionType: ts.Type | undefined;
  ts.forEachChild(program.getSourceFile(sessionTypesFile)!, (node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === 'IGameSession')
      sessionType = checker.getTypeAtLocation(node.name);
  });
  if (!sessionType)
    throw new Error(`IGameSession not found in ${SESSION_TYPES}`);
  const target = sessionType;
  const IGNORED =
    ts.TypeFlags.Any |
    ts.TypeFlags.Unknown |
    ts.TypeFlags.Undefined |
    ts.TypeFlags.Null;
  const isSession = (type: ts.Type | undefined): boolean =>
    type !== undefined &&
    (type.isUnion() ? type.types : [type]).some(
      (part) =>
        (part.flags & IGNORED) === 0 &&
        checker.isTypeAssignableTo(part, target),
    );

  const hits = new Map<string, ISessionLiteral[]>();
  for (const file of candidates) {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`not in the program: ${repoPath(file)}`);
    const visit = (node: ts.Node): void => {
      if (
        ts.isObjectLiteralExpression(node) &&
        setsLogKey(node) &&
        (isSession(checker.getContextualType(node)) ||
          isSession(checker.getTypeAtLocation(node)))
      ) {
        const key = `${repoPath(file)}#${enclosingFunctionName(node)}`;
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
        hits.set(key, [
          ...(hits.get(key) ?? []),
          {
            at: `${repoPath(file)}:${line + 1}`,
            shape: node.getText(source).replace(/\s+/g, ''),
          },
        ]);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { nonTestFiles, hits };
}

describe('IGameSession literal ownership', () => {
  let scan: IScan;

  beforeAll(() => {
    scan = scanSessionLiterals();
  }, 240_000);

  it('builds sessions that set events or currentState only in the owner or as an allow-listed literal', () => {
    expect(offendersOf(scan.hits)).toEqual([]);
  });

  it('exempts only the listed literals, not the function that holds them', () => {
    const withLiteral = (
      key: string,
      at: string,
      shape: string,
    ): SessionLiteralHits =>
      new Map([
        ...scan.hits,
        [key, [...(scan.hits.get(key) ?? []), { at, shape }]],
      ]);

    // The round-1 review's mutant: a literal in the projector's nested `apply`
    // callback, attributed to the allow-listed createMatchSessionProjector.
    expect(
      offendersOf(
        withLiteral(
          MATCH_PROJECTOR,
          'src/lib/multiplayer/server/MatchSessionProjector.ts:155',
          '{...applyMatchEvent(matchId,state,event),events:[...state.events],currentState:state.currentState}',
        ),
      ),
    ).toEqual(['src/lib/multiplayer/server/MatchSessionProjector.ts:155']);

    // A second copy of a listed shape in the same function: one is exempt.
    const carrierShape = ALLOWED[MATCH_RECOVERY_CARRIER]?.shapes[0] ?? '';
    expect(carrierShape).not.toBe('');
    expect(
      offendersOf(
        withLiteral(
          MATCH_RECOVERY_CARRIER,
          'src/lib/multiplayer/server/MatchRecovery.ts:170',
          carrierShape,
        ),
      ),
    ).toEqual(['src/lib/multiplayer/server/MatchRecovery.ts:170']);

    // A listed shape in another file, or in another function of the same file.
    for (const [key, at] of [
      [
        'src/lib/multiplayer/server/OtherRecovery.ts#recoveredCheckpoint',
        'src/lib/multiplayer/server/OtherRecovery.ts:1',
      ],
      [
        'src/lib/multiplayer/server/MatchRecovery.ts#recoverMatch',
        'src/lib/multiplayer/server/MatchRecovery.ts:1',
      ],
    ] as const)
      expect(offendersOf(withLiteral(key, at, carrierShape))).toEqual([at]);
  });

  it('holds exactly the production-follow-up ceiling (it only shrinks)', () => {
    const production = Object.entries(ALLOWED)
      .filter(([, entry]) => entry.kind === 'production-follow-up')
      .map(([key]) => key)
      .sort();
    expect(production).toEqual([...PRODUCTION_FOLLOW_UPS]);
    expect(production).toHaveLength(PRODUCTION_FOLLOW_UP_CEILING);
    for (const entry of Object.values(ALLOWED))
      expect(entry.reason.trim()).not.toBe('');
  });

  it('keeps no stale entry: every owner function still builds one, and every listed shape still matches', () => {
    expect([...OWNER].filter((key) => !scan.hits.has(key))).toEqual([]);
    expect(staleEntriesOf(scan.hits)).toEqual([]);
  });

  it('imports the test-only fault seam from no non-test file', () => {
    expect(scan.nonTestFiles.length).toBeGreaterThan(1000);
    const importers = scan.nonTestFiles
      .filter((file) => readFileSync(file, 'utf8').includes(FAULT_SEAM))
      .map(repoPath);
    expect(importers).toEqual([]);
  });
});
