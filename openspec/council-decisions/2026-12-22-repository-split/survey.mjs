#!/usr/bin/env node
/**
 * Measures the proposed package boundaries on the current checkout. Read-only.
 *
 *   node survey.mjs [--root <repo>] [--typescript <package dir>] [--list engine]
 *                   [--cut <importing file> ...] [--cut-to <imported file> ...]
 *
 * packages.json (beside this file) maps folders and files to packages; the
 * longest matching path wins. An import is "wrong-way" when its package may
 * not depend on the target's package. "Free" files are package files whose
 * whole import chain, types included, stays inside what the package allows.
 * --cut and --cut-to show the result as if those imports were already fixed.
 *
 * This is the planning survey, not the gate. The gate it seeds belongs in
 * scripts/qc/boundaries (owner ruling of 2026-09-23).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const options = { list: [], cut: [], 'cut-to': [] };
let flag = null;
for (const word of process.argv.slice(2)) {
  if (word.startsWith('--')) {
    flag = word.slice(2);
    if (!['root', 'typescript', 'list', 'cut', 'cut-to'].includes(flag))
      throw new Error(`Unknown option ${word}`);
  } else if (flag === null) throw new Error(`Unexpected argument ${word}`);
  else if (Array.isArray(options[flag])) options[flag].push(word);
  else options[flag] = word;
}
const root = path.resolve(options.root ?? path.join(here, '../../..'));
const ts = createRequire(import.meta.url)(
  path.resolve(
    options.typescript ?? path.join(root, 'node_modules/typescript'),
  ),
);
const config = JSON.parse(
  fs.readFileSync(path.join(here, 'packages.json'), 'utf8'),
);

const tracked = new Set(
  execFileSync('git', ['-C', root, 'ls-files', '-z'], {
    maxBuffer: 1 << 28,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean),
);
const isTest = (file) =>
  /(^|\/)(__tests__|__fixtures__|__mocks__|__snapshots__|test-utils)\//.test(
    file,
  ) || /\.(test|spec|stories)\.[a-z]+$/.test(file);
const sources = [...tracked].filter(
  (file) =>
    file.startsWith('src/') &&
    /\.(tsx?|jsx?|mjs|cjs)$/.test(file) &&
    !isTest(file),
);

for (const file of [...options.cut, ...options['cut-to']])
  if (!sources.includes(file)) throw new Error(`Not a product file: ${file}`);

const paths = new Map(Object.entries(config.paths));
function packageOf(file) {
  for (let at = file; at; at = at.slice(0, Math.max(0, at.lastIndexOf('/'))))
    if (paths.has(at)) return paths.get(at);
  return null;
}

const SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
];
const INDEXES = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx'];
function resolve(from, specifier) {
  let base;
  if (specifier.startsWith('@/')) base = `src/${specifier.slice(2)}`;
  else if (specifier.startsWith('.'))
    base = path.posix.join(path.posix.dirname(from), specifier);
  else return null;
  base = base.replace(/\?.*$/, '').replace(/\/$/, '');
  return (
    [...SUFFIXES, ...INDEXES]
      .map((end) => base + end)
      .find((f) => tracked.has(f)) ?? null
  );
}

/** Every import in one file as {specifier, line, type}. */
function importsOf(file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const tree = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = [];
  const valueNames = new Set();
  const typeNames = new Set();
  const add = (node, specifier, type, names = []) =>
    found.push({
      specifier: specifier.text,
      line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      type,
      names,
    });
  const visit = (node, inType) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const elements =
        bindings && ts.isNamedImports(bindings) ? [...bindings.elements] : [];
      const names = [
        clause?.name?.text,
        bindings && ts.isNamespaceImport(bindings) ? bindings.name.text : null,
        ...elements.filter((e) => !e.isTypeOnly).map((e) => e.name.text),
      ].filter(Boolean);
      const allTypes =
        !clause?.name &&
        elements.length > 0 &&
        elements.every((e) => e.isTypeOnly);
      add(
        node,
        node.moduleSpecifier,
        Boolean(clause?.isTypeOnly) || allTypes,
        names,
      );
      return;
    }
    if (ts.isExportDeclaration(node)) {
      const elements =
        node.exportClause && ts.isNamedExports(node.exportClause)
          ? [...node.exportClause.elements]
          : [];
      if (node.moduleSpecifier)
        add(
          node,
          node.moduleSpecifier,
          node.isTypeOnly ||
            (elements.length > 0 && elements.every((e) => e.isTypeOnly)),
        );
      else
        for (const e of elements)
          (node.isTypeOnly || e.isTypeOnly ? typeNames : valueNames).add(
            (e.propertyName ?? e.name).text,
          );
      return;
    }
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    )
      add(node, node.argument.literal, true);
    if (
      ts.isCallExpression(node) &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    )
      add(node, node.arguments[0], false);
    const type =
      inType ||
      (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      (ts.isHeritageClause(node) &&
        (node.token === ts.SyntaxKind.ImplementsKeyword ||
          ts.isInterfaceDeclaration(node.parent)));
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const member =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isQualifiedName(parent) && parent.right === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isPropertySignature(parent) && parent.name === node) ||
        (ts.isJsxAttribute(parent) && parent.name === node);
      if (!member) (type ? typeNames : valueNames).add(node.text);
    }
    ts.forEachChild(node, (child) => visit(child, type));
  };
  visit(tree, false);
  // The compiler drops an import whose names are only used as types.
  for (const entry of found)
    if (
      !entry.type &&
      entry.names.length > 0 &&
      entry.names.every((name) => !valueNames.has(name) && typeNames.has(name))
    )
      entry.type = true;
  return found;
}

const lines = new Map();
const unmapped = [];
const edges = [];
const outside = {};
for (const file of sources) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  lines.set(file, text.split('\n').length - (text.endsWith('\n') ? 1 : 0));
  if (!packageOf(file)) unmapped.push(file);
  for (const entry of importsOf(file)) {
    const target = resolve(file, entry.specifier);
    if (!target) continue;
    edges.push({ from: file, line: entry.line, to: target, type: entry.type });
    if (!target.startsWith('src/')) {
      const key = `${packageOf(file)} -> ${target.split('/').slice(0, 2).join('/')}`;
      outside[key] = (outside[key] ?? 0) + 1;
    }
  }
}

const known = new Set(sources);
const wrong = edges.filter(({ from, to }) => {
  const [a, b] = [packageOf(from), packageOf(to)];
  return known.has(to) && a !== b && !config.mayImport[a]?.includes(b);
});
const isCut = ({ from, to }) =>
  options.cut.includes(from) || options['cut-to'].includes(to);

const summary = {};
for (const edge of wrong) {
  const key = `${packageOf(edge.from)} -> ${packageOf(edge.to)}`;
  summary[key] ??= { value: 0, type: 0 };
  summary[key][edge.type ? 'type' : 'value'] += 1;
}
console.log('Wrong-way imports:', wrong.length);
console.table(summary);

const importers = new Map();
for (const edge of edges)
  if (known.has(edge.to) && !isCut(edge))
    importers.set(edge.to, [...(importers.get(edge.to) ?? []), edge.from]);
const sizes = {};
for (const name of Object.keys(config.mayImport)) {
  const own = sources.filter((file) => packageOf(file) === name);
  const allowed = new Set([name, ...config.mayImport[name]]);
  const blocked = new Set(
    sources.filter((file) => !allowed.has(packageOf(file))),
  );
  for (const file of blocked)
    for (const importer of importers.get(file) ?? []) blocked.add(importer);
  const free = own.filter((file) => !blocked.has(file));
  const total = (files) =>
    files.reduce((sum, file) => sum + lines.get(file), 0);
  sizes[name] = {
    files: own.length,
    lines: total(own),
    'free files': free.length,
    'free lines': total(free),
  };
}
console.table(sizes);
console.log('Imports that leave src/:', outside);
console.log('Files with no package:', unmapped.length, unmapped.slice(0, 20));
for (const name of options.list)
  for (const edge of wrong.filter(({ from }) => packageOf(from) === name))
    console.log(
      [edge.from, edge.line, edge.to, edge.type ? 'type' : 'value'].join('\t'),
    );
