/**
 * Source scanning shared by the domain ownership checks: list code files,
 * parse them with the TypeScript parser, blank out comments and read module
 * specifiers.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'out', 'coverage']);

function scriptKind(file: string): ts.ScriptKind {
  const ext = path.extname(file);
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  if (ext === '.ts' || ext === '.mts' || ext === '.cts')
    return ts.ScriptKind.TS;
  return ext === '.jsx' ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
}

export function parseSource(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    scriptKind(file),
  );
}

/** Literal text regions (strings, template parts, regexes, JSX text). */
function literalRanges(sf: ts.SourceFile): [number, number][] {
  const ranges: [number, number][] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node) ||
      ts.isJsxText(node)
    ) {
      ranges.push([
        ts.isJsxText(node) ? node.pos : node.getStart(sf),
        node.end,
      ]);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return ranges.sort((a, b) => a[0] - b[0]);
}

/**
 * Blank out comments while keeping line numbers and literal contents. The
 * TypeScript parser finds the literals (including JSX text, so `Don't` in
 * markup opens no string); any `//` or `/*` outside them starts a comment.
 */
export function stripComments(source: string, file = 'file.tsx'): string {
  return stripParsedComments(parseSource(file, source));
}

export function stripParsedComments(sf: ts.SourceFile): string {
  const source = sf.text;
  const ranges = literalRanges(sf);
  let out = '';
  let i = 0;
  let r = 0;
  while (i < source.length) {
    if (r < ranges.length && i === ranges[r][0]) {
      out += source.slice(i, ranges[r][1]);
      i = ranges[r][1];
      r += 1;
      continue;
    }
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && (next === '/' || next === '*')) {
      const end =
        next === '/'
          ? source.indexOf('\n', i)
          : source.indexOf('*/', i + 2) + 2;
      const stop = end <= i + 1 ? source.length : end;
      out += source.slice(i, stop).replace(/[^\n]/g, '');
      i = stop;
      while (r < ranges.length && ranges[r][0] < i) r += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Every module specifier in a file with the 1-based line it starts on:
 * import/export declarations, `import x = require()`, `require()`, dynamic
 * `import()` and `import()` types, with string or no-substitution template
 * literals.
 */
export function importSpecifiers(
  sf: ts.SourceFile,
): { specifier: string; line: number }[] {
  const found: { specifier: string; line: number }[] = [];
  const add = (node: ts.Node | undefined): void => {
    if (node && ts.isStringLiteralLike(node)) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      found.push({ specifier: node.text, line: line + 1 });
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) {
      add(node.expression);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg)) add(arg.literal);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/**
 * Every value-level declaration (function, variable with initializer, class
 * method/property/accessor, or object-literal function property) with its
 * identifier name and 1-based line number. Type-only interface signatures,
 * bodiless declarations (`declare function`, overloads, abstract methods),
 * aliases (`const f = owner.f`), imports, and re-exports are excluded so
 * callers and barrels do not trigger single-owner definition checks.
 */
/** `const f = g` or `const f = owner.f`: a name bound to an existing value, not a new body. */
function isAliasInitializer(init: ts.Expression): boolean {
  return ts.isIdentifier(init) || ts.isPropertyAccessExpression(init);
}

export function declaredSymbolNames(
  sf: ts.SourceFile,
): { name: string; line: number }[] {
  const found: { name: string; line: number }[] = [];
  const record = (nameNode: ts.Node | undefined): void => {
    if (!nameNode) return;
    if (ts.isIdentifier(nameNode) || ts.isStringLiteralLike(nameNode)) {
      const { line } = sf.getLineAndCharacterOfPosition(nameNode.getStart(sf));
      found.push({ name: nameNode.text, line: line + 1 });
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      record(node.name);
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      !isAliasInitializer(node.initializer)
    ) {
      record(node.name);
    } else if (ts.isMethodDeclaration(node)) {
      if (node.body) record(node.name);
    } else if (
      ts.isPropertyDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    ) {
      record(node.name);
    } else if (
      ts.isPropertyAssignment(node) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer))
    ) {
      record(node.name);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

export function listCodeFiles(root: string, rel: string): string[] {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return [];
  const stat = fs.statSync(abs);
  if (stat.isFile()) return CODE_EXTENSIONS.has(path.extname(rel)) ? [rel] : [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const child = path.posix.join(rel.replace(/\/$/, ''), entry.name);
    if (entry.isDirectory()) files.push(...listCodeFiles(root, child));
    else if (CODE_EXTENSIONS.has(path.extname(entry.name))) files.push(child);
  }
  return files;
}
