/**
 * Gate evaluation for `no-ungated-wall-clock-budgets` (wall-clock-budget-gates.mjs):
 * which CI jobs run a Jest file outside a perf lane, with what env, and whether
 * an enclosing gate (a `perfIt`-style runner, an if/else, `&&`, `?:` or an
 * earlier `if (cond) return;`) is closed under that env. A condition that cannot
 * be evaluated is not closed.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const {
  perfSensitiveTestPatterns,
} = require('../../config/jest/perf-sensitive.js');
const { corpusSuites } = require('../../config/jest/corpus-suites.js');

/**
 * The perf-relevant env of each CI job that runs Jest files outside a perf
 * lane (.github/workflows/pr-checks.yml, nightly-validation.yml), as values of
 * MODELED_ENV_VARS.
 */
export const JOB_ENVS = {
  // PR Checks › the four package jobs › "Run package tests": the `unit` project.
  packageTests: {
    JEST_EXCLUDE_PERF_SENSITIVE: 'true',
    JEST_SPLIT_CORPUS: 'true',
  },
  // Nightly › Coverage Thresholds (every `unit` file, corpus suites
  // included) and PR Simulation Checks' coverage summary step.
  coverage: { JEST_EXCLUDE_PERF_SENSITIVE: 'true' },
  // PR Checks › Catalog, Combat and Model Tests › "Run corpus tests".
  corpus: { JEST_SPLIT_CORPUS: 'true' },
  // PR Checks › Static Checks › "A11y Tests": the `a11y` project, no perf env.
  a11y: {},
  // PR Checks › Static Checks › "Test BV converted-input provenance gate":
  // BV_PROVENANCE_FILES, `unit` project.
  bvProvenance: {},
  // PR Checks › Catalog, Combat and Model Tests › "Validate Combat Suite":
  // `npm run validate:combat` runs Jest over COMBAT_SUITE_FILES, perf-sensitive included.
  combatSuite: {},
};
export const BV_PROVENANCE_FILES = [
  'scripts/unit-parity/__tests__/unit-bv-provenance.test.ts',
  'scripts/unit-parity/__tests__/unit-bv-cache-provenance.test.ts',
];

/** The string array `name` declared at the top level of script `file`. */
function readStringArray(file, name) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name: id, initializer } of statement.declarationList
      .declarations) {
      if (!ts.isIdentifier(id) || id.text !== name) continue;
      if (
        initializer &&
        ts.isArrayLiteralExpression(initializer) &&
        initializer.elements.every(ts.isStringLiteralLike)
      ) {
        return initializer.elements.map((element) => element.text);
      }
    }
  }
  throw new Error(`${file} has no string array ${name}`);
}
/** COMBAT_VALIDATION_TESTS, the files "Validate Combat Suite" runs. */
export const COMBAT_SUITE_FILES = new Set(
  readStringArray(
    fileURLToPath(new URL('./validate-combat-suite.mjs', import.meta.url)),
    'COMBAT_VALIDATION_TESTS',
  ),
);
/**
 * The variables whose value in each job is known: JOB_ENVS sets them or they
 * are unset (check-agent-invariants.test.mjs pins every modeled workflow, job
 * and step env against this list). Any other variable, including NODE_ENV,
 * JEST_WORKER_ID and the Actions defaults, may be set and is UNKNOWN.
 */
export const MODELED_ENV_VARS = new Set([
  'JEST_EXCLUDE_PERF_SENSITIVE',
  'JEST_SPLIT_CORPUS',
  'SIMULATION_PERF_ASSERTIONS',
  // Budget overrides that also switch a budget on (fogOfWar, MatchStoreStress,
  // performance.test.tsx).
  'FOG_OF_WAR_BROADCAST_BUDGET_MS',
  'MATCH_STORE_APPEND_BUDGET_MS',
  'VIRTUALIZED_RENDER_BUDGET_MS',
]);

const SKIPPED_RUNNER_RE =
  /^(x(it|test|describe)|(it|test|describe)\.(skip|todo))$/;
const UNKNOWN = Symbol('unknown');

const perfSensitiveRes = perfSensitiveTestPatterns.map((p) => new RegExp(p));
const isPerfSensitive = (relFile) =>
  perfSensitiveRes.some((re) => re.test(relFile));
const splitSuites = new Set(corpusSuites);

/** Envs of the jobs that run Jest entry file `entry` outside a perf lane. */
export function jobEnvsFor(entry) {
  if (entry.includes('.a11y.test.')) return [JOB_ENVS.a11y];
  const lanes = [
    ...(BV_PROVENANCE_FILES.includes(entry) ? [JOB_ENVS.bvProvenance] : []),
    ...(COMBAT_SUITE_FILES.has(entry) ? [JOB_ENVS.combatSuite] : []),
  ];
  const coverage = isPerfSensitive(entry) ? [] : [JOB_ENVS.coverage];
  if (splitSuites.has(entry)) return [JOB_ENVS.corpus, ...coverage, ...lanes];
  return isPerfSensitive(entry)
    ? lanes
    : [JOB_ENVS.packageTests, ...coverage, ...lanes];
}

export function unwrap(node) {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** Initializers of names declared exactly once in the file. */
export function collectDeclarations(sourceFile) {
  const counts = new Map();
  const values = new Map();
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      counts.set(node.name.text, (counts.get(node.name.text) ?? 0) + 1);
      if (node.initializer) values.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  for (const [name, count] of counts) if (count > 1) values.delete(name);
  return values;
}

function envVarName(node) {
  if (
    ts.isPropertyAccessExpression(node) &&
    node.expression.getText() === 'process.env'
  ) {
    return node.name.text;
  }
  if (
    ts.isElementAccessExpression(node) &&
    node.expression.getText() === 'process.env' &&
    ts.isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  return undefined;
}

/** The value of `expr` under `env`, or UNKNOWN. */
function evaluate(expr, env, declarations, seen = new Set()) {
  const node = unwrap(expr);
  const value = (child) => evaluate(child, env, declarations, seen);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  const envName = envVarName(node);
  if (envName !== undefined) {
    return MODELED_ENV_VARS.has(envName) ? env[envName] : UNKNOWN;
  }
  if (ts.isIdentifier(node)) {
    if (node.text === 'undefined') return undefined;
    if (seen.has(node.text) || !declarations.has(node.text)) return UNKNOWN;
    return evaluate(
      declarations.get(node.text),
      env,
      declarations,
      new Set(seen).add(node.text),
    );
  }
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.ExclamationToken
  ) {
    const operand = value(node.operand);
    return operand === UNKNOWN ? UNKNOWN : !operand;
  }
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    ['Boolean', 'Number', 'String'].includes(node.expression.text) &&
    node.arguments.length === 1
  ) {
    const arg = value(node.arguments[0]);
    return arg === UNKNOWN ? UNKNOWN : globalThis[node.expression.text](arg);
  }
  if (ts.isConditionalExpression(node)) {
    const condition = value(node.condition);
    if (condition === UNKNOWN) return UNKNOWN;
    return value(condition ? node.whenTrue : node.whenFalse);
  }
  if (!ts.isBinaryExpression(node)) return UNKNOWN;
  const op = node.operatorToken.kind;
  const left = value(node.left);
  if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
    if (left !== UNKNOWN) return left ? value(node.right) : left;
    const right = value(node.right);
    return right !== UNKNOWN && !right ? false : UNKNOWN;
  }
  if (op === ts.SyntaxKind.BarBarToken) {
    if (left !== UNKNOWN) return left ? left : value(node.right);
    const right = value(node.right);
    return right !== UNKNOWN && right ? true : UNKNOWN;
  }
  if (op === ts.SyntaxKind.QuestionQuestionToken) {
    return left === UNKNOWN ? UNKNOWN : (left ?? value(node.right));
  }
  const right = value(node.right);
  if (left === UNKNOWN || right === UNKNOWN) return UNKNOWN;
  switch (op) {
    case ts.SyntaxKind.EqualsEqualsEqualsToken:
      return left === right;
    case ts.SyntaxKind.ExclamationEqualsEqualsToken:
      return left !== right;
    case ts.SyntaxKind.EqualsEqualsToken:
      return left == right;
    case ts.SyntaxKind.ExclamationEqualsToken:
      return left != right;
    default:
      return UNKNOWN;
  }
}

/** Whether calling `callee` runs its callback under `env`: skip, run, UNKNOWN. */
function runnerState(callee, env, declarations, seen = new Set()) {
  const node = unwrap(callee);
  if (SKIPPED_RUNNER_RE.test(node.getText())) return 'skip';
  if (
    ts.isIdentifier(node) &&
    !seen.has(node.text) &&
    declarations.has(node.text)
  ) {
    return runnerState(
      declarations.get(node.text),
      env,
      declarations,
      new Set(seen).add(node.text),
    );
  }
  if (ts.isConditionalExpression(node)) {
    const condition = evaluate(node.condition, env, declarations);
    if (condition === UNKNOWN) return UNKNOWN;
    return runnerState(
      condition ? node.whenTrue : node.whenFalse,
      env,
      declarations,
      seen,
    );
  }
  if (
    (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
    ts.isBlock(node.body) &&
    node.body.statements.length === 0
  ) {
    return 'skip';
  }
  return 'run';
}

const exits = (statement) =>
  ts.isReturnStatement(statement) ||
  ts.isThrowStatement(statement) ||
  (ts.isBlock(statement) &&
    statement.statements.length === 1 &&
    exits(statement.statements[0]));

/** Whether some enclosing gate is known to be closed under `env`. */
export function isClosed(node, env, declarations) {
  const known = (expr) => evaluate(expr, env, declarations);
  for (
    let child = node, parent = node.parent;
    parent;
    child = parent, parent = parent.parent
  ) {
    if (
      ts.isCallExpression(parent) &&
      child !== parent.expression &&
      runnerState(parent.expression, env, declarations) === 'skip'
    ) {
      return true;
    }
    const branch = ts.isIfStatement(parent)
      ? [parent.expression, parent.thenStatement, parent.elseStatement]
      : ts.isConditionalExpression(parent)
        ? [parent.condition, parent.whenTrue, parent.whenFalse]
        : undefined;
    if (branch && (child === branch[1] || child === branch[2])) {
      const condition = known(branch[0]);
      if (condition !== UNKNOWN && Boolean(condition) !== (child === branch[1]))
        return true;
    }
    if (ts.isBinaryExpression(parent) && child === parent.right) {
      const op = parent.operatorToken.kind;
      const left = known(parent.left);
      if (left !== UNKNOWN) {
        if (op === ts.SyntaxKind.AmpersandAmpersandToken && !left) return true;
        if (op === ts.SyntaxKind.BarBarToken && left) return true;
      }
    }
    if (ts.isBlock(parent) || ts.isSourceFile(parent)) {
      // An earlier `if (cond) return;` in the same block.
      for (const statement of parent.statements) {
        if (statement === child) break;
        if (
          ts.isIfStatement(statement) &&
          !statement.elseStatement &&
          exits(statement.thenStatement)
        ) {
          const condition = known(statement.expression);
          if (condition !== UNKNOWN && condition) return true;
        }
      }
    }
  }
  return false;
}
