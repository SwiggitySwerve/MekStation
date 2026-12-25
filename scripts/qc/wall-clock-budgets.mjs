/**
 * The local imports of one Jest file, its wall-clock budget assertions, and the CI jobs in which an
 * enclosing gate (a `perfIt`-style runner, an if/else, `&&`, `?:` or an earlier
 * `if (cond) return;`) leaves each open. A condition that cannot be evaluated
 * is not closed. The rule is described in wall-clock-budget-gates.mjs, which
 * reuses the result for unchanged text and hashes this file and
 * wall-clock-gate-env.mjs, so everything that decides it belongs in those two.
 */
import ts from 'typescript';

import { JOB_ENVS, MODELED_ENV_VARS } from './wall-clock-gate-env.mjs';

const SKIPPED_RUNNER_RE =
  /^(x(it|test|describe)|(it|test|describe)\.(skip|todo))$/;
const UNKNOWN = Symbol('unknown');

function unwrap(node) {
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
function collectDeclarations(sourceFile) {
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
function isClosed(node, env, declarations) {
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

const UPPER_BOUND_MATCHERS = new Set(['toBeLessThan', 'toBeLessThanOrEqual']);
const LOWER_BOUND_MATCHERS = new Set([
  'toBeGreaterThan',
  'toBeGreaterThanOrEqual',
]);
const EQUALITY_MATCHERS = new Set(['toBe', 'toEqual', 'toStrictEqual']);
const TRUTHINESS_MATCHERS = { toBeTruthy: true, toBeFalsy: false };
function isClockRead(node) {
  if (!ts.isCallExpression(node)) return false;
  const text = node.expression.getText();
  return (
    text === 'Date.now' ||
    text === 'performance.now' ||
    text === 'process.hrtime' ||
    text === 'process.hrtime.bigint'
  );
}

function isClockOperand(node, starts) {
  const inner = unwrap(node);
  return (
    isClockRead(inner) || (ts.isIdentifier(inner) && starts.has(inner.text))
  );
}

/** `clock - clock`, where each side is a clock read or a clock start. */
function isElapsedDifference(node, starts) {
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.MinusToken &&
    isClockOperand(node.left, starts) &&
    isClockOperand(node.right, starts)
  );
}

/**
 * How `expr` moves with elapsed time: +1 grows with it (a duration), -1 shrinks
 * with it (a throughput, `n / elapsed`). Empty when it is not a measurement.
 */
function polarity(expr, ctx, seen = new Set()) {
  const out = new Set();
  const walk = (node, sign) => {
    if (isElapsedDifference(node, ctx.starts)) {
      out.add(sign);
    } else if (ts.isIdentifier(node)) {
      for (const p of ctx.measured.get(node.text) ?? []) out.add(p * sign);
    } else if (ts.isPropertyAccessExpression(node)) {
      if (node.name.text === 'length') return;
      if (node.name.text === 'durationMs') {
        for (const p of durationFieldPolarity(node.expression, ctx, seen))
          out.add(p * sign);
        return;
      }
      walk(node.expression, sign);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.SlashToken
    ) {
      walk(node.left, sign);
      walk(node.right, -sign);
    } else {
      ts.forEachChild(node, (child) => walk(child, sign));
    }
  };
  walk(expr, 1);
  return out;
}

/**
 * A `.durationMs` field is measured unless its object is a literal (directly
 * or through a name declared from one) whose own `durationMs` is not. A spread
 * (`{ ...runBatch() }`) supplies the field unless a later property sets it.
 */
function durationFieldPolarity(objectExpr, ctx, seen) {
  let literal = unwrap(objectExpr);
  if (
    ts.isIdentifier(literal) &&
    !seen.has(literal.text) &&
    ctx.declarations.has(literal.text) &&
    ts.isObjectLiteralExpression(unwrap(ctx.declarations.get(literal.text)))
  ) {
    seen = new Set(seen).add(literal.text);
    literal = unwrap(ctx.declarations.get(literal.text));
  }
  if (!ts.isObjectLiteralExpression(literal)) return new Set([1]);
  for (const p of [...literal.properties].reverse()) {
    if (ts.isSpreadAssignment(p)) {
      const spread = durationFieldPolarity(p.expression, ctx, seen);
      if (spread.size > 0) return spread;
    } else if (
      ts.isPropertyAssignment(p) &&
      p.name.getText().replace(/['"]/g, '') === 'durationMs'
    ) {
      return polarity(p.initializer, ctx, seen);
    }
  }
  return new Set();
}

/** Names holding elapsed clock time (or a throughput over it). */
function collectMeasurements(sourceFile, declarations) {
  const assignments = [];
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      assignments.push({ name: node.name.text, value: node.initializer });
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left)
    ) {
      assignments.push({ name: node.left.text, value: node.right });
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'push' &&
      ts.isIdentifier(node.expression.expression)
    ) {
      // samples.push(performance.now() - start)
      for (const arg of node.arguments) {
        assignments.push({ name: node.expression.expression.text, value: arg });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  // Clock starts (`const t0 = performance.now()`): `end - t0` is elapsed time,
  // while `Date.now() - 50` is only an earlier timestamp.
  const starts = new Set(
    assignments
      .filter(({ value }) => isClockRead(unwrap(value)))
      .map(({ name }) => name),
  );
  const ctx = { starts, measured: new Map(), declarations };
  let grew = true;
  while (grew) {
    grew = false;
    for (const { name, value } of assignments) {
      const known = ctx.measured.get(name) ?? new Set();
      for (const p of polarity(value, ctx)) {
        if (!known.has(p)) {
          known.add(p);
          ctx.measured.set(name, known);
          grew = true;
        }
      }
    }
  }
  return ctx;
}

/**
 * Every assertion that orders two values, as the claim `small < big`:
 * `expect(a).toBeLessThan(b)`, `expect(b).toBeGreaterThan(a)`,
 * `expect(a < b).toBe(true)`, `expect(b > a).toBeTruthy()`, and their `.not`
 * or `false` forms.
 */
function orderingAssertions(sourceFile) {
  const out = [];
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const claim = orderingClaim(node);
      if (claim) out.push({ call: node, ...claim });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return out;
}

function orderingClaim(call) {
  const matcher = call.expression.name.text;
  let target = call.expression.expression;
  let negated = false;
  if (ts.isPropertyAccessExpression(target) && target.name.text === 'not') {
    negated = true;
    target = target.expression;
  }
  if (
    !ts.isCallExpression(target) ||
    !ts.isIdentifier(target.expression) ||
    target.expression.text !== 'expect' ||
    !target.arguments[0]
  ) {
    return undefined;
  }
  const received = target.arguments[0];
  const [arg] = call.arguments;
  let pair;
  if (UPPER_BOUND_MATCHERS.has(matcher) && arg) pair = [received, arg];
  else if (LOWER_BOUND_MATCHERS.has(matcher) && arg) pair = [arg, received];
  else {
    let expected = TRUTHINESS_MATCHERS[matcher];
    if (EQUALITY_MATCHERS.has(matcher) && arg) {
      const kind = unwrap(arg).kind;
      if (kind === ts.SyntaxKind.TrueKeyword) expected = true;
      if (kind === ts.SyntaxKind.FalseKeyword) expected = false;
    }
    const comparison = unwrap(received);
    if (expected === undefined || !ts.isBinaryExpression(comparison))
      return undefined;
    const op = comparison.operatorToken.kind;
    if (
      op === ts.SyntaxKind.LessThanToken ||
      op === ts.SyntaxKind.LessThanEqualsToken
    ) {
      pair = [comparison.left, comparison.right];
    } else if (
      op === ts.SyntaxKind.GreaterThanToken ||
      op === ts.SyntaxKind.GreaterThanEqualsToken
    ) {
      pair = [comparison.right, comparison.left];
    } else {
      return undefined;
    }
    if (!expected) pair.reverse();
  }
  if (negated) pair.reverse();
  return { small: pair[0], big: pair[1], received };
}

/** A budget caps a duration from above or a throughput from below. */
function isBudget({ small, big }, ctx) {
  return polarity(small, ctx).has(1) || polarity(big, ctx).has(-1);
}

/**
 * Every budget assertion some job env leaves open, with the names (keys of
 * JOB_ENVS) of those envs.
 */
function openBudgets(relFile, text) {
  const kind = relFile.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : relFile.endsWith('.js')
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    relFile,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const assertions = orderingAssertions(sourceFile);
  if (assertions.length === 0) return [];
  const declarations = collectDeclarations(sourceFile);
  const ctx = collectMeasurements(sourceFile, declarations);
  return assertions
    .filter((assertion) => isBudget(assertion, ctx))
    .map(({ call, received }) => ({
      line:
        sourceFile.getLineAndCharacterOfPosition(call.getStart(sourceFile))
          .line + 1,
      received: received.getText(),
      openIn: Object.keys(JOB_ENVS).filter(
        (job) => !isClosed(call, JOB_ENVS[job], declarations),
      ),
    }))
    .filter(({ openIn }) => openIn.length > 0);
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\b[^'"]*?['"]([^'"]+)['"]/g;
const CLOCK_RE = /Date\.now|performance\.now|process\.hrtime|durationMs/;

/** What the rule needs from one file; only a file that names a clock is parsed. */
export function readTest(relFile, text) {
  return {
    localImports: Array.from(
      text.matchAll(IMPORT_RE),
      ([, spec]) => spec,
    ).filter((spec) => spec.startsWith('.') || spec.startsWith('@/')),
    openBudgets: CLOCK_RE.test(text) ? openBudgets(relFile, text) : [],
  };
}
