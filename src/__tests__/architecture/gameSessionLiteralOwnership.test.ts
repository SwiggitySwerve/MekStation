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
 * - checkpoint-carrier: permanent, and narrower than a function; see
 *   CHECKPOINT_CARRIERS.
 */
interface IAllowedBuilder {
  readonly kind: 'test-or-fixture' | 'production-follow-up';
  readonly reason: string;
}

const ALLOWED: Readonly<Record<string, IAllowedBuilder>> = {
  'src/__fixtures__/gameplay/demoSession.ts#createDemoSession': {
    kind: 'test-or-fixture',
    reason: 'demo fixture: a hand-built state over a three-event log',
  },
  'src/components/gameplay/CombatPlanningPanel.stories.tsx#createSession': {
    kind: 'test-or-fixture',
    reason: 'Storybook fixture: a hand-built state with an empty log',
  },
  'src/pages/e2e/intel-tier-projection.tsx#buildSyntheticSession': {
    kind: 'test-or-fixture',
    reason: 'E2E harness page: a hand-built state with an empty log',
  },
  'src/testing/tactical-map.combat-scenarios.core.ts#tacticalMapCombatSession':
    {
      kind: 'test-or-fixture',
      reason:
        'tactical-map scenario harness: overlays a hand-built combat state',
    },
  'src/lib/multiplayer/server/MatchSessionProjector.ts#createMatchSessionProjector':
    {
      kind: 'production-follow-up',
      reason:
        'replay projector initial value: a frozen sentinel session with an empty log, replaced by the first applied event',
    },
  'src/simulation/generator/ScenarioGenerator.ts#generate': {
    kind: 'production-follow-up',
    reason: 'simulation scenario: a hand-built initial state with an empty log',
  },
  'src/simulation/snapshot/SnapshotManager.ts#loadSnapshot': {
    kind: 'production-follow-up',
    reason:
      'simulation snapshot load: a hand-built state beside the saved events',
  },
  'src/simulation/runner/SimulationRunner.nativeUnits.ts#tryResolveNativeRunnerHit':
    {
      kind: 'production-follow-up',
      reason:
        'native-unit hit resolution: wraps the runner state and log for one resolver call',
    },
  'src/engine/InteractiveSession.actions.attackProjection.ts#enrichAttackDeclaredEventFromProjection':
    {
      kind: 'production-follow-up',
      reason:
        'rewrites the declaration and refolds with deriveFoldedState (owned); F2 follow-up: build the declaration complete before append',
    },
  'src/lib/p2p/intentTranslationCombatTranslators.ts#translateDeclareAttack': {
    kind: 'production-follow-up',
    reason:
      'appends AttackLocked to the log without folding it; leaves with the build under §193',
  },
  'src/stores/useGameplayStore.actionHandlers.ts#handleUndoAction': {
    kind: 'production-follow-up',
    reason: 'undo: drops the last event and replays to the previous sequence',
  },
};

/**
 * The production-follow-up entries as of A6. Fixing one removes it here and
 * from ALLOWED; adding one is a deliberate edit of this list.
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

interface ICheckpointCarrier {
  /** The literal's source text with all whitespace removed. */
  readonly shape: string;
  readonly reason: string;
}

/**
 * checkpoint-carrier (permanent): one literal of one exact shape in one
 * function, never the whole function or file. A second literal there, or the
 * same shape anywhere else, is still an offender.
 *
 * MatchRecovery's literal only carries a recovered match's events into its
 * checkpoint row. A later recovery reads the row back through JSON.parse and
 * rebuilds every derived field with foldMatchSession; it never reads the
 * row's currentState. Nothing appends onto it, and the A6 collector logged no
 * unowned append from it over the full unit project. If code ever appends
 * onto it, it must become owned first: pass the owned session itself (drop
 * the copy) or mark the copy with markNotFolded so appendEvent refuses it.
 */
const MATCH_RECOVERY_CARRIER =
  'src/lib/multiplayer/server/MatchRecovery.ts#recoveredCheckpoint';

const CHECKPOINT_CARRIERS: Readonly<Record<string, ICheckpointCarrier>> = {
  [MATCH_RECOVERY_CARRIER]: {
    shape: '{...state,events:[...state.events]}',
    reason:
      'checkpoint row carrier: events only; recovery refolds them and never reads currentState',
  },
};

interface ISessionLiteral {
  /** `<repo-relative file>:<line>` */
  readonly at: string;
  readonly shape: string;
}

type SessionLiteralHits = ReadonlyMap<string, readonly ISessionLiteral[]>;

/** Literals outside the owner, ALLOWED and the exact checkpoint carriers. */
function offendersOf(hits: SessionLiteralHits): string[] {
  return [...hits]
    .filter(([key]) => !OWNER.has(key) && !(key in ALLOWED))
    .flatMap(([key, literals]) =>
      literals
        .filter((literal) => CHECKPOINT_CARRIERS[key]?.shape !== literal.shape)
        .map((literal) => literal.at),
    );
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

  it('builds sessions that set events or currentState only in the owner or an allow-listed function', () => {
    expect(offendersOf(scan.hits)).toEqual([]);
  });

  it('exempts a checkpoint carrier only at its own function, in its exact shape', () => {
    const shape = CHECKPOINT_CARRIERS[MATCH_RECOVERY_CARRIER]?.shape ?? '';
    expect(shape).not.toBe('');
    const literal = (
      key: string,
      literalShape: string,
    ): [string, ISessionLiteral[]] => [
      key,
      [{ at: `${key.replace(/#.*$/, '')}:1`, shape: literalShape }],
    ];
    const offenders = (key: string, literalShape: string): string[] =>
      offendersOf(new Map([literal(key, literalShape)]));

    expect(offenders(MATCH_RECOVERY_CARRIER, shape)).toEqual([]);
    // The same shape in another file, or in another function of the same file.
    expect(
      offenders(
        'src/lib/multiplayer/server/OtherRecovery.ts#recoveredCheckpoint',
        shape,
      ),
    ).toEqual(['src/lib/multiplayer/server/OtherRecovery.ts:1']);
    expect(
      offenders(MATCH_RECOVERY_CARRIER.replace(/#.*$/, '#recoverMatch'), shape),
    ).toEqual(['src/lib/multiplayer/server/MatchRecovery.ts:1']);
    // Another shape in the carrier's own function.
    expect(
      offenders(MATCH_RECOVERY_CARRIER, '{...state,currentState:folded}'),
    ).toEqual(['src/lib/multiplayer/server/MatchRecovery.ts:1']);
  });

  it('only shrinks the production-follow-up set', () => {
    const production = Object.entries(ALLOWED)
      .filter(([, entry]) => entry.kind === 'production-follow-up')
      .map(([key]) => key)
      .sort();
    expect(production).toEqual([...PRODUCTION_FOLLOW_UPS]);
    expect(production.length).toBeLessThanOrEqual(PRODUCTION_FOLLOW_UP_CEILING);
    for (const entry of Object.values(ALLOWED))
      expect(entry.reason.trim()).not.toBe('');
  });

  it('keeps no stale entry: every owner and allow-listed function still builds one', () => {
    const expected = [...OWNER, ...Object.keys(ALLOWED)].sort();
    expect(expected.filter((key) => !scan.hits.has(key))).toEqual([]);
    const staleCarriers = Object.entries(CHECKPOINT_CARRIERS)
      .filter(
        ([key, carrier]) =>
          !scan.hits.get(key)?.some((hit) => hit.shape === carrier.shape),
      )
      .map(([key]) => key);
    expect(staleCarriers).toEqual([]);
    for (const carrier of Object.values(CHECKPOINT_CARRIERS))
      expect(carrier.reason.trim()).not.toBe('');
  });

  it('imports the test-only fault seam from no non-test file', () => {
    expect(scan.nonTestFiles.length).toBeGreaterThan(1000);
    const importers = scan.nonTestFiles
      .filter((file) => readFileSync(file, 'utf8').includes(FAULT_SEAM))
      .map(repoPath);
    expect(importers).toEqual([]);
  });
});
