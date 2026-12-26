/**
 * Event-log ownership (A6, PARITY-PLAN §197).
 *
 * Only the event-log owner may build an IGameSession that sets `events` or
 * `currentState`: createGameSession and hydrateGameSessionFromEvents
 * (gameSessionCore.ts), appendEvent and adoptLocalBatch (gameSessionEvents.ts).
 * The latter only attaches local draw evidence to the held fold. A session built
 * anywhere else carries a state no event of its log produced, which an
 * incremental append would persist (D-8). Existing builders are allow-listed
 * by file and enclosing function, each with its reason.
 *
 * Also proves the test-only fault seam (eventLogFault.test-helpers.ts) is
 * imported by no non-test file.
 *
 * Reads the syntax of the source roots, no types. A literal that sets the log
 * can only be a session when it names every required field, spreads a value or
 * is cast; those that are something else are listed in NOT_SESSIONS.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import {
  locate,
  locateAll,
  srcPath,
} from '../../../scripts/lib/package-roots.cjs';

const ROOT = process.cwd();
const TEST_FILE =
  /(?:^|\/)(?:__tests__|__mocks__)\/|\.(?:test|spec|test-helpers)\.[cm]?[jt]sx?$/;
const SESSION_TYPES =
  'packages/engine/src/types/gameplay/GameSessionStateTypes.ts';
const LOG_KEYS = new Set(['events', 'currentState']);
const FAULT_SEAM = 'eventLogFault.test-helpers';

/** `<file>#<enclosing function>`, the file by its `src/` path in any root. */
const OWNER = new Set(
  [
    'src/utils/gameplay/gameSessionCore.ts#createGameSession',
    'src/utils/gameplay/gameSessionCore.ts#hydrateGameSessionFromEvents',
    'src/utils/gameplay/gameSessionEvents.ts#appendEvent',
    'src/utils/gameplay/gameSessionEvents.ts#adoptLocalBatch',
    // A view refuses appends, or keeps only the events made through it.
    'src/utils/gameplay/gameSessionEvents.ts#viewSession',
    'src/utils/gameplay/gameSessionEvents.ts#appendThroughView',
  ].map(srcPath),
);

/**
 * Builders outside the owner, by kind (Root, §197 follow-up):
 * - test-or-fixture: permanent; fixtures and harness pages.
 * - production-follow-up: owed fixes; this set may only shrink (see the
 *   PRODUCTION_FOLLOW_UPS check below).
 *
 * An entry exempts exactly the literals in `shapes`, by source text with all
 * whitespace removed, and as many of each as listed: never the function as a
 * whole, so another literal in it (a nested callback included) is still an
 * offender, and so is the same shape anywhere else. Editing a listed literal
 * is a deliberate edit of its entry.
 */
interface IAllowedBuilder {
  readonly kind: 'test-or-fixture' | 'production-follow-up';
  readonly reason: string;
  readonly shapes: readonly string[];
}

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
  'src/testing/tactical-map.visibility-scenarios.ts#<module>': {
    kind: 'test-or-fixture',
    reason: 'tactical-map fog harness: a hand-built state with an empty log',
    shapes: [
      "{id:'tactical-map-fog-los',config:{mapRadius:3,fogOfWar:true,turnLimit:0,victoryConditions:['elimination'],optionalRules:[],},currentState:tacticalMapFogLosCombatState,units:[{id:'attacker',name:'ShadowHawkSHD-2H',side:GameSide.Player,unitRef:'attacker',pilotRef:'attacker-pilot',gunnery:4,piloting:5,},{id:tacticalMapFogLosTargetId,name:'WaspWSP-1A',side:GameSide.Opponent,unitRef:tacticalMapFogLosTargetId,pilotRef:`${tacticalMapFogLosTargetId}-pilot`,gunnery:4,piloting:5,},],events:[],sideOwners:fogSideOwners,}",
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
  'src/lib/simulation-files/SnapshotManager.ts#loadSnapshot': {
    kind: 'production-follow-up',
    reason:
      'simulation snapshot load: a hand-built state beside the saved events',
    shapes: [
      '{id:`snapshot-${snapshot.seed}`,createdAt:snapshot.timestamp,updatedAt:snapshot.timestamp,config:gameConfig,units:[],events:snapshot.events,currentState:{gameId:`snapshot-${snapshot.seed}`,status:GameStatus.Active,turn:1,phase:GamePhase.Initiative,activationIndex:0,units:{},turnEvents:[],},}',
    ],
  },
  'src/engine/InteractiveSession.actions.attackProjection.ts#enrichAttackDeclaredEventFromProjection':
    {
      kind: 'production-follow-up',
      reason:
        'rewrites the declaration and refolds with deriveFoldedState (owned); F2 follow-up: build the declaration complete before append',
      shapes: [
        '{...session,events,currentState:deriveFoldedState(session.id,events,session.currentState.rangedRules,before,),}',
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
  'src/lib/simulation-files/SnapshotManager.ts#loadSnapshot',
  'src/simulation/generator/ScenarioGenerator.ts#generate',
  'src/stores/useGameplayStore.actionHandlers.ts#handleUndoAction',
] as const;
const PRODUCTION_FOLLOW_UP_CEILING = 6;

/**
 * Literals that set a log key but build no session, by function: the spreads
 * and casts that make them look like one. Any other spread or cast in the same
 * function is still an offender.
 */
const NOT_SESSIONS: Readonly<Record<string, readonly string[]>> = {
  // The battle as it would stand after a turn, to weigh a shot; nothing is
  // appended to it.
  'src/engine/aiShelterFire.ts#fireAt': ['...session'],
  // The battle before a ruling, to weigh an attack; nothing is appended to it.
  'src/utils/gameplay/gmAttackLosses.ts#ruledLosses': ['...session'],
  'src/lib/campaign/processors/financialProcessor.ts#processMonthlyBills': [
    '...step',
  ],
  'src/components/gameplay/HexMapDisplay/HexMapDisplay.state.tsx#useHexMapDisplayState':
    ['...cellInteractions'],
  'src/components/multiplayer/NetworkedGameSurface.tsx#NetworkedGameSurface': [
    '...props',
  ],
  'src/components/multiplayer/knownBoard.ts#knownBoard': [
    '...buildViewerVisibility()',
  ],
  'src/lib/campaign/authority/campaignRecordJournalSave.ts#saveCampaignRecordThroughJournal':
    ['...snapshot'],
  'src/lib/campaign/sync/JournalCampaignEventStore.ts#appendControlledCampaignBatch':
    ['...result.receipt'],
  'src/lib/events/journal/EventJournalCommandIdentity.ts#canonicalizeCommandIdentityV1':
    ['...cloned'],
  'src/lib/multiplayer/server/DurableMatchStore.ts#appendCommandBatch': [
    '...batch',
  ],
  'src/lib/multiplayer/server/DurableMatchStore.ts#recoverJournalBatches': [
    '...commandRequestFields()',
  ],
  'src/lib/multiplayer/server/ServerMatchHostIntent.ts#handleIntent': [
    '...outboxCommitDeps()',
  ],
  'src/lib/multiplayer/server/ServerMatchHostPublication.ts#commitThenPublish':
    ['...input'],
  'src/lib/multiplayer/server/projection/ViewerPublicationBoundary.ts#guardReplayChunk':
    ['...chunk'],
  'src/lib/multiplayer/server/projection/ViewerPublicationBoundary.ts#refillPages':
    ['...page'],
  'src/lib/replay-library/publishServerReplay.ts#publishServerReplay': [
    '...encounter',
  ],
  'src/simulation/runner/phases/movementStuckRecovery.ts#runStuckRecoveryRolls':
    ['...options'],
  'src/simulation/runner/phases/movementUnitTurn.ts#endOrder': ['...options'],
  'src/simulation/runner/phases/movementUnitTurn.ts#runMovementUnitTurn': [
    '...options',
  ],
  'src/simulation/runner/phases/movementUnitTurn.ts#standUp': ['...options'],
  'src/simulation/runner/phases/physicalAttackDamageApplication.ts#applyPhysicalAmmoExplosions':
    ['...options'],
  'src/simulation/runner/phases/physicalAttackTurn.ts#resolveRunnerChainWhipHolds':
    ['...options'],
  'src/simulation/runner/phases/weaponAttackAmmoExplosions.ts#applyExplosion': [
    '...context',
  ],
  'src/simulation/runner/phases/weaponAttackHitResolution.helpers.ts#consumeWeaponRounds':
    ['...options'],
  'src/simulation/runner/phases/weaponAttackHitResolution.ts#resolveWeaponHit':
    ['...options'],
  'src/simulation/runner/phases/weaponAttackMount.ts#declareWeaponAttackMount':
    ['...options'],
  'src/simulation/runner/phases/weaponAttackUnit.ts#declareWeaponAttacksForUnit':
    ['...options'],
  'src/simulation/runner/phases/weaponAttackUnit.ts#shellShelter': [
    '...options',
  ],
  'src/stores/useQuickGameStore.actions.ts#createBattleActions': [
    '...completeQuickGame()',
  ],
  'src/stores/useQuickGameStore.ts#<module>': [
    '...game',
    '...completeQuickGame()',
  ],
  'src/utils/gameplay/aerospace/criticalHits.ts#resolveAerospaceCriticalHit': [
    '...rolled',
  ],
};

interface ISessionLiteral {
  /** `<repo-relative file>:<line>` */
  readonly at: string;
  /** The literal's source text with all whitespace removed. */
  readonly shape: string;
  /** Its spreads and casts; empty when it names every required field itself. */
  readonly sources: readonly string[];
}

type SessionLiteralHits = ReadonlyMap<string, readonly ISessionLiteral[]>;

/** Whether every spread and cast that makes it a suspect is in `listed`. */
const isListedAsOther = (
  { sources }: ISessionLiteral,
  listed: readonly string[],
): boolean =>
  sources.length > 0 && sources.every((source) => listed.includes(source));

/**
 * Literals the owner did not build and no ALLOWED entry lists: per function,
 * each listed shape exempts one literal, as many times as it is listed.
 */
function offendersOf(hits: SessionLiteralHits): string[] {
  return [...hits]
    .filter(([key]) => !OWNER.has(key))
    .flatMap(([key, literals]) => {
      const unclaimed = [...(ALLOWED[key]?.shapes ?? [])];
      const others = NOT_SESSIONS[key] ?? [];
      return literals
        .filter((literal) => {
          if (isListedAsOther(literal, others)) return false;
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

/** NOT_SESSIONS spreads and casts that the source no longer has. */
const staleOthersOf = (hits: SessionLiteralHits): string[] =>
  Object.entries(NOT_SESSIONS).flatMap(([key, sources]) =>
    sources
      .filter(
        (source) => !hits.get(key)?.some((hit) => hit.sources.includes(source)),
      )
      .map((source) => `${key} ${source}`),
  );

function repoPath(file: string): string {
  return srcPath(path.relative(ROOT, file).split(path.sep).join('/'));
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

const squeeze = (node: ts.Node): string => node.getText().replace(/\s+/g, '');

/** `...value`; a call without its arguments, `...build()`. */
const spreadName = (node: ts.Expression): string =>
  ts.isCallExpression(node)
    ? `...${squeeze(node.expression)}()`
    : `...${squeeze(node)}`;

/** A written name: `events`, `'events'` or `['events']`. */
function keyOf(property: ts.ObjectLiteralElementLike): string | undefined {
  const name = property.name;
  if (!name) return undefined;
  const written = ts.isComputedPropertyName(name) ? name.expression : name;
  return ts.isIdentifier(name) || ts.isStringLiteralLike(written)
    ? (written as ts.Identifier | ts.StringLiteralLike).text
    : undefined;
}

/** The object literals `...(on ? { a } : {})` or `...(on && { a })` can spread. */
function spreadLiterals(
  node: ts.Expression,
): ts.ObjectLiteralExpression[] | undefined {
  if (ts.isParenthesizedExpression(node))
    return spreadLiterals(node.expression);
  if (ts.isObjectLiteralExpression(node)) return [node];
  if (ts.isConditionalExpression(node)) {
    const yes = spreadLiterals(node.whenTrue);
    const no = spreadLiterals(node.whenFalse);
    return yes && no && [...yes, ...no];
  }
  return ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ? spreadLiterals(node.right)
    : undefined;
}

/** Every name the literal writes, and each spread whose fields it hides. */
function fieldsOf(node: ts.ObjectLiteralExpression): {
  names: Set<string>;
  sources: string[];
} {
  const names = new Set<string>();
  const sources: string[] = [];
  for (const property of node.properties) {
    if (!ts.isSpreadAssignment(property)) {
      const key = keyOf(property);
      if (key !== undefined) names.add(key);
      continue;
    }
    const literals = spreadLiterals(property.expression);
    if (!literals) sources.push(spreadName(property.expression));
    for (const inner of (literals ?? []).map(fieldsOf)) {
      inner.names.forEach((name) => names.add(name));
      sources.push(...inner.sources);
    }
  }
  return { names, sources };
}

/** The types a literal is cast to, as `as <type>`; `as const` is no cast. */
function castsOf(node: ts.Node): string[] {
  const at = node.parent;
  if (ts.isParenthesizedExpression(at)) return castsOf(at);
  if (
    !ts.isAsExpression(at) &&
    !ts.isTypeAssertionExpression(at) &&
    !ts.isSatisfiesExpression(at)
  )
    return [];
  const type = squeeze(at.type);
  return [...(type === 'const' ? [] : [`as ${type}`]), ...castsOf(at)];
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

/** The names IGameSession requires, from its declaration. */
function requiredFields(): string[] {
  const file = locate(ROOT, SESSION_TYPES);
  const source = parse(file, readFileSync(path.join(ROOT, file), 'utf8'));
  const session = source.statements.find(
    (node): node is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(node) && node.name.text === 'IGameSession',
  );
  if (!session) throw new Error(`IGameSession not found in ${SESSION_TYPES}`);
  if (session.heritageClauses)
    throw new Error('IGameSession extends a type: read its fields here too');
  return session.members
    .filter((member) => !member.questionToken)
    .map((member) => member.name!.getText());
}

const parse = (file: string, text: string): ts.SourceFile =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** Adds the literals of one file that set the log and may be a session. */
function collectLiterals(
  file: string,
  text: string,
  required: readonly string[],
  hits: Map<string, ISessionLiteral[]>,
): void {
  if (!/\b(?:events|currentState)\b/.test(text)) return;
  const source = parse(file, text);
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit);
    if (
      !ts.isObjectLiteralExpression(node) ||
      !node.properties.some((property) => LOG_KEYS.has(keyOf(property) ?? ''))
    )
      return;
    const fields = fieldsOf(node);
    const isWhole = required.every((name) => fields.names.has(name));
    const sources = isWhole ? [] : [...fields.sources, ...castsOf(node)];
    if (!isWhole && sources.length === 0) return;
    const key = `${file}#${enclosingFunctionName(node)}`;
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
    hits.set(key, [
      ...(hits.get(key) ?? []),
      { at: `${file}:${line + 1}`, shape: squeeze(node), sources },
    ]);
  };
  visit(source);
}

interface IScan {
  readonly nonTestFiles: readonly string[];
  readonly hits: SessionLiteralHits;
  /** Files whose text names the fault seam. */
  readonly seamImporters: readonly string[];
}

function scanSessionLiterals(): IScan {
  const nonTestFiles = locateAll(ROOT, 'src')
    .flatMap((dir) => sourceFiles(path.join(ROOT, dir)))
    .filter((file) => !TEST_FILE.test(repoPath(file)));
  const required = requiredFields();
  const hits = new Map<string, ISessionLiteral[]>();
  const seamImporters: string[] = [];
  for (const file of nonTestFiles) {
    const text = readFileSync(file, 'utf8');
    if (text.includes(FAULT_SEAM)) seamImporters.push(repoPath(file));
    collectLiterals(repoPath(file), text, required, hits);
  }
  return { nonTestFiles, hits, seamImporters };
}

describe('IGameSession literal ownership', () => {
  let scan: IScan;

  beforeAll(() => {
    scan = scanSessionLiterals();
  }, 60_000);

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
        [key, [...(scan.hits.get(key) ?? []), { at, shape, sources: [] }]],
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
    const projectorShape = ALLOWED[MATCH_PROJECTOR]?.shapes[0] ?? '';
    expect(projectorShape).not.toBe('');
    expect(
      offendersOf(
        withLiteral(
          MATCH_PROJECTOR,
          'src/lib/multiplayer/server/MatchSessionProjector.ts:160',
          projectorShape,
        ),
      ),
    ).toEqual(['src/lib/multiplayer/server/MatchSessionProjector.ts:160']);

    // A listed shape in another file, or in another function of the same file.
    for (const [key, at] of [
      [
        'src/lib/multiplayer/server/OtherProjector.ts#createMatchSessionProjector',
        'src/lib/multiplayer/server/OtherProjector.ts:1',
      ],
      [
        'src/lib/multiplayer/server/MatchSessionProjector.ts#foldMatchSession',
        'src/lib/multiplayer/server/MatchSessionProjector.ts:1',
      ],
    ] as const)
      expect(offendersOf(withLiteral(key, at, projectorShape))).toEqual([at]);
  });

  const MOUNT =
    'src/simulation/runner/phases/weaponAttackMount.ts#declareWeaponAttackMount';
  const offendersIn = (code: string, key = 'src/lib/planted.ts#plant') => {
    const [file = '', name = ''] = key.split('#');
    const hits = new Map<string, ISessionLiteral[]>();
    const text = `function ${name}() {\n  return ${code};\n}\n`;
    collectLiterals(file, text, requiredFields(), hits);
    return offendersOf(hits);
  };

  it.each([
    [
      'names every field',
      '{ id, createdAt, updatedAt, config, units, events: [], currentState }',
    ],
    [
      'names a field in a conditional spread',
      '{ id, createdAt, updatedAt, config, units, events, ...(on ? { currentState } : {}) }',
    ],
    ['spreads a typed value', '{ ...fields, events: [] }'],
    ['spreads a call', '{ ...sessionFields(id), currentState }'],
    ['may spread a typed value', '{ ...(on && fields), events: [] }'],
    ['is cast', '{ id, events: [] } as IGameSession'],
    ['is cast twice', '({ currentState } as unknown) as IGameSession'],
    ['is cast to another name of the type', '{ events: [] } as Held'],
    ['quotes the key', "{ ...session, 'events': [] }"],
  ])('catches a planted literal that %s', (_name, code) => {
    expect(offendersIn(code)).toEqual(['src/lib/planted.ts:2']);
  });

  it('catches another spread in a function listed for its own', () => {
    expect(offendersIn('{ ...options, events }', MOUNT)).toEqual([]);
    expect(offendersIn('{ ...session, events }', MOUNT)).toHaveLength(1);
    expect(
      offendersIn('{ ...options, events } as IGameSession', MOUNT),
    ).toHaveLength(1);
  });

  it.each([
    ['too few fields', '{ gameId, events: [] }'],
    ['only visible fields', '{ gameId, events, ...(on ? { turn } : {}) }'],
    ['a constant', "{ events: ['a'] } as const"],
  ])('passes a planted literal with %s', (_name, code) => {
    expect(offendersIn(code)).toEqual([]);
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
    expect(staleOthersOf(scan.hits)).toEqual([]);
  });

  it('imports the test-only fault seam from no non-test file', () => {
    expect(scan.nonTestFiles.length).toBeGreaterThan(1000);
    expect(scan.seamImporters).toEqual([]);
  });
});
