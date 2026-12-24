/**
 * Rule `no-ungated-wall-clock-budgets`: a Jest test must not bound a wall-clock
 * measurement where a CI job without a perf lane's SIMULATION_PERF_ASSERTIONS
 * can run it. Those jobs run many workers on a shared runner, so such an
 * assertion measures contention, not the code (PR Checks run 48866063258:
 * scenario generation measured 10.83 ms against a 10 ms budget).
 *
 * A measurement is an identifier assigned from a clock read minus something
 * (`Date.now() - start`, `performance.now() - t0`, `process.hrtime...`), any
 * value derived from one, or a `.durationMs` field that is not a literal object
 * field. Dividing by a measurement gives a throughput (`ops / elapsed`).
 * A budget assertion bounds time from above or throughput from below, in any
 * form: `expect(elapsed).toBeLessThan(5)`, `expect(5).toBeGreaterThan(elapsed)`,
 * `expect(elapsed < 5).toBe(true)`, `expect(opsPerSec).toBeGreaterThan(100)`.
 *
 * It is gated when, in every job env that runs a Jest file loading it
 * (JOB_ENVS), an enclosing gate is closed: a runner such as
 * `perfIt = cond ? it : it.skip`, an `if` / `&&` / `?:` branch, or an earlier
 * `if (cond) return;`. Conditions are evaluated against that job's env, so
 * polarity counts: a block that runs only when JEST_EXCLUDE_PERF_SENSITIVE is
 * true is open in the shards. A condition that cannot be evaluated, such as one
 * reading a variable outside MODELED_ENV_VARS, counts as open. Files matching config/jest/perf-sensitive.js are absent from the `unit`
 * jobs, so only the corpus/roadmap envs apply to them, if they are split suites.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import { aliasPaths } from '../lib/package-roots.cjs';
import {
  collectDeclarations,
  isClosed,
  JOB_ENVS,
  jobEnvsFor,
  unwrap,
} from './wall-clock-gate-env.mjs';

const JEST_ENTRY_RE = /\.(test|spec)\.(js|ts|tsx)$/;
const JEST_SOURCE_RE = /\.(test|spec|test-helpers)\.(js|ts|tsx)$/;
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

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\b[^'"]*?['"]([^'"]+)['"]/g;

/** Per local import, the paths it can name in resolution order. */
function localImports(relFile, text) {
  const out = [];
  for (const [, spec] of text.matchAll(IMPORT_RE)) {
    if (spec.startsWith('.')) {
      out.push([
        path.posix.normalize(
          path.posix.join(path.posix.dirname(relFile), spec),
        ),
      ]);
    } else if (spec.startsWith('@/')) {
      out.push(aliasPaths(spec));
    }
  }
  return out;
}

/**
 * @param {string} root repository root
 * @param {string[]} codeFiles repo-relative POSIX paths under the Jest roots
 * @param {(rule: string, file: string, line: number, message: string) => void} add
 */
export function checkWallClockBudgets(root, codeFiles, add) {
  const sources = codeFiles.filter((f) => JEST_SOURCE_RE.test(f));
  const byStem = new Map(
    sources.map((f) => [f.replace(/\.(js|ts|tsx)$/, ''), f]),
  );
  const parsed = new Map();
  const importers = new Map(sources.map((f) => [f, []]));

  for (const relFile of sources) {
    const text = fs.readFileSync(path.join(root, relFile), 'utf8');
    for (const targets of localImports(relFile, text)) {
      const resolved = targets
        .map((target) => byStem.get(target.replace(/\.(js|ts|tsx)$/, '')))
        .find(Boolean);
      if (resolved) importers.get(resolved).push(relFile);
    }
    if (!/Date\.now|performance\.now|process\.hrtime|durationMs/.test(text))
      continue;
    const kind = relFile.endsWith('.tsx')
      ? ts.ScriptKind.TSX
      : relFile.endsWith('.js')
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
    parsed.set(
      relFile,
      ts.createSourceFile(relFile, text, ts.ScriptTarget.Latest, true, kind),
    );
  }

  /** Jest entry files that load `relFile`, directly or through helpers. */
  const entriesOf = (relFile) => {
    const entries = new Set();
    const seen = new Set([relFile]);
    const queue = [relFile];
    while (queue.length > 0) {
      const file = queue.pop();
      if (JEST_ENTRY_RE.test(file)) entries.add(file);
      for (const importer of importers.get(file) ?? []) {
        if (!seen.has(importer)) {
          seen.add(importer);
          queue.push(importer);
        }
      }
    }
    return [...entries];
  };

  for (const [relFile, sourceFile] of parsed) {
    const assertions = orderingAssertions(sourceFile);
    if (assertions.length === 0) continue;
    const declarations = collectDeclarations(sourceFile);
    const ctx = collectMeasurements(sourceFile, declarations);
    let envs;
    for (const assertion of assertions) {
      if (!isBudget(assertion, ctx)) continue;
      if (envs === undefined) {
        const entries = entriesOf(relFile);
        // A helper no entry is seen to load may run anywhere.
        envs = new Set(
          entries.length > 0
            ? entries.flatMap(jobEnvsFor)
            : Object.values(JOB_ENVS),
        );
      }
      const open = [...envs].some(
        (env) => !isClosed(assertion.call, env, declarations),
      );
      if (!open) continue;
      const line =
        sourceFile.getLineAndCharacterOfPosition(
          assertion.call.getStart(sourceFile),
        ).line + 1;
      add(
        'no-ungated-wall-clock-budgets',
        relFile,
        line,
        `Wall-clock budget '${assertion.received.getText()}' runs in a CI job without SIMULATION_PERF_ASSERTIONS ` +
          '(PR unit shards, corpus/roadmap tests, a11y tests, the full-size combat proofs or the Nightly coverage job). ' +
          'Gate it so it is skipped there (perfIt = SIMULATION_PERF_ASSERTIONS === "true" ? it : it.skip, or an if) and run the file in a perf lane, ' +
          'or assert a deterministic bound instead.',
      );
    }
  }
}
