/**
 * Rule `no-ungated-wall-clock-budgets`: a Jest test must not compare a
 * wall-clock measurement against an upper bound where PR unit shards, the
 * Simulation Checks coverage step or the Nightly coverage job can run it. Those
 * jobs set JEST_EXCLUDE_PERF_SENSITIVE=true and run many workers on a shared
 * runner, so such an assertion measures contention, not the code (PR Checks run
 * 48866063258: scenario generation measured 10.83 ms against a 10 ms budget).
 *
 * A measurement is an identifier assigned from a clock read minus something
 * (`Date.now() - start`, `performance.now() - t0`, `process.hrtime...`), any
 * value derived from one, or a `.durationMs` field. A budget assertion is
 * `expect(<measurement>).toBeLessThan(...)` or `.toBeLessThanOrEqual(...)`.
 * It is gated when any of these holds:
 * - every Jest test file that loads it matches the perf-sensitive patterns in
 *   config/jest/perf-sensitive.js;
 * - it sits inside a call to, or the then-branch of an `if` on, an identifier
 *   declared in the same file from SIMULATION_PERF_ASSERTIONS or
 *   JEST_EXCLUDE_PERF_SENSITIVE (the `perfIt` / `assert...Budget` pattern).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const {
  perfSensitiveTestPatterns,
} = require('../../config/jest/perf-sensitive.js');

const PERF_ENV_RE =
  /\b(SIMULATION_PERF_ASSERTIONS|JEST_EXCLUDE_PERF_SENSITIVE)\b/;
const JEST_ENTRY_RE = /\.(test|spec)\.(js|ts|tsx)$/;
const JEST_SOURCE_RE = /\.(test|spec|test-helpers)\.(js|ts|tsx)$/;
const UPPER_BOUND_MATCHERS = new Set(['toBeLessThan', 'toBeLessThanOrEqual']);

const perfSensitiveRes = perfSensitiveTestPatterns.map((p) => new RegExp(p));
const isPerfSensitive = (relFile) =>
  perfSensitiveRes.some((re) => re.test(relFile));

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

function someNode(node, predicate) {
  if (predicate(node)) return true;
  return Boolean(
    ts.forEachChild(node, (child) => someNode(child, predicate) || undefined),
  );
}

function mentionsName(node, names) {
  return someNode(node, (n) => ts.isIdentifier(n) && names.has(n.text));
}

/** Names holding elapsed clock time, and everything derived from them. */
function collectMeasurements(sourceFile) {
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
      .filter(({ value }) => isClockRead(value))
      .map(({ name }) => name),
  );
  const measured = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const { name, value } of assignments) {
      if (measured.has(name)) continue;
      if (
        hasElapsedDifference(value, starts) ||
        mentionsName(value, measured)
      ) {
        measured.add(name);
        grew = true;
      }
    }
  }
  return { measured, starts };
}

function unwrap(node) {
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current)) {
    current = current.expression;
  }
  return current;
}

function isClockOperand(node, starts) {
  const inner = unwrap(node);
  return (
    isClockRead(inner) || (ts.isIdentifier(inner) && starts.has(inner.text))
  );
}

/** `clock - clock`, where each side is a clock read or a clock start. */
function hasElapsedDifference(expr, starts) {
  return someNode(
    expr,
    (n) =>
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.MinusToken &&
      isClockOperand(n.left, starts) &&
      isClockOperand(n.right, starts),
  );
}

function isMeasurement(expr, { measured, starts }) {
  return (
    hasElapsedDifference(expr, starts) ||
    someNode(
      expr,
      (n) =>
        (ts.isIdentifier(n) && measured.has(n.text)) ||
        (ts.isPropertyAccessExpression(n) && n.name.text === 'durationMs'),
    )
  );
}

/** Names declared from the perf env vars, or from another such name. */
function collectGateNames(sourceFile) {
  const declarations = [];
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      declarations.push({ name: node.name.text, value: node.initializer });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  const gates = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const { name, value } of declarations) {
      if (gates.has(name)) continue;
      if (PERF_ENV_RE.test(value.getText()) || mentionsName(value, gates)) {
        gates.add(name);
        grew = true;
      }
    }
  }
  return gates;
}

function isGated(node, gates) {
  for (
    let child = node, parent = node.parent;
    parent;
    child = parent, parent = parent.parent
  ) {
    if (
      ts.isCallExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      gates.has(parent.expression.text)
    ) {
      return true;
    }
    if (
      ts.isIfStatement(parent) &&
      parent.thenStatement === child &&
      (PERF_ENV_RE.test(parent.expression.getText()) ||
        mentionsName(parent.expression, gates))
    ) {
      return true;
    }
  }
  return false;
}

function upperBoundAssertions(sourceFile) {
  const out = [];
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      UPPER_BOUND_MATCHERS.has(node.expression.name.text)
    ) {
      let target = node.expression.expression;
      if (ts.isPropertyAccessExpression(target) && target.name.text === 'not')
        target = target.expression;
      if (
        ts.isCallExpression(target) &&
        ts.isIdentifier(target.expression) &&
        target.expression.text === 'expect' &&
        target.arguments[0]
      ) {
        out.push({ call: node, received: target.arguments[0] });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return out;
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\b[^'"]*?['"]([^'"]+)['"]/g;

function relativeImports(relFile, text) {
  const out = [];
  for (const [, spec] of text.matchAll(IMPORT_RE)) {
    if (spec.startsWith('.')) {
      out.push(
        path.posix.normalize(
          path.posix.join(path.posix.dirname(relFile), spec),
        ),
      );
    } else if (spec.startsWith('@/')) {
      out.push(`src/${spec.slice(2)}`);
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
  const sources = codeFiles.filter(
    (f) => JEST_SOURCE_RE.test(f) && !f.includes('.a11y.test.'),
  );
  const byStem = new Map(
    sources.map((f) => [f.replace(/\.(js|ts|tsx)$/, ''), f]),
  );
  const parsed = new Map();
  const importers = new Map(sources.map((f) => [f, []]));

  for (const relFile of sources) {
    const text = fs.readFileSync(path.join(root, relFile), 'utf8');
    for (const target of relativeImports(relFile, text)) {
      const resolved = byStem.get(target.replace(/\.(js|ts|tsx)$/, ''));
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
    const assertions = upperBoundAssertions(sourceFile);
    if (assertions.length === 0) continue;
    const measurements = collectMeasurements(sourceFile);
    const gates = collectGateNames(sourceFile);
    let fileExcluded;
    for (const { call, received } of assertions) {
      if (!isMeasurement(received, measurements) || isGated(call, gates))
        continue;
      if (fileExcluded === undefined) {
        const entries = entriesOf(relFile);
        fileExcluded = entries.length > 0 && entries.every(isPerfSensitive);
      }
      if (fileExcluded) continue;
      const line =
        sourceFile.getLineAndCharacterOfPosition(call.getStart(sourceFile))
          .line + 1;
      add(
        'no-ungated-wall-clock-budgets',
        relFile,
        line,
        `Wall-clock budget '${received.getText()}' runs in PR unit shards and the Nightly coverage job. ` +
          'Gate it on SIMULATION_PERF_ASSERTIONS / JEST_EXCLUDE_PERF_SENSITIVE (perfIt or an if) and run the file in a perf lane, ' +
          'or assert a deterministic bound instead.',
      );
    }
  }
}
