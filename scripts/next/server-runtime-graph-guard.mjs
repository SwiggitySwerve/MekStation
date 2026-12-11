import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * Reviewed uses of a refused construct in the server bundle graph. Each entry
 * names the file (relative to the checkout, forward slashes), the construct
 * exactly as the refusal prints it, and why the bundled behaviour is right.
 * @type {{ file: string, construct: string, reason: string }[]}
 */
export const SERVER_RUNTIME_GRAPH_ALLOWLIST = [];

// Code-bearing inputs. esbuild's other loaders (json, text) cannot hold these.
const SCRIPT_KINDS = new Map([
  ['.ts', ts.ScriptKind.TS],
  ['.mts', ts.ScriptKind.TS],
  ['.cts', ts.ScriptKind.TS],
  ['.tsx', ts.ScriptKind.TSX],
  ['.js', ts.ScriptKind.JS],
  ['.mjs', ts.ScriptKind.JS],
  ['.cjs', ts.ScriptKind.JS],
  ['.jsx', ts.ScriptKind.JSX],
]);

// Parents whose `name` is a member name, not a reference: o.require, { __dirname: 1 }.
const MEMBER_NAME_PARENTS = new Set([
  ts.SyntaxKind.PropertyAccessExpression,
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.MethodSignature,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
  ts.SyntaxKind.EnumMember,
  ts.SyntaxKind.JsxAttribute,
]);

function isLiteralSpecifier(node) {
  return (
    node !== undefined &&
    (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
  );
}

function specifierKind(node) {
  if (node && ts.isBinaryExpression(node)) return 'concatenation';
  if (node && ts.isTemplateExpression(node)) return 'template';
  return 'non-literal';
}

// The member name of a property access, or of an element access with a
// literal key; otherwise undefined.
function memberName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  return undefined;
}

// The text of a property key that is a name or a constant string, including
// a computed ['name'], [`name`] or [('name')]; otherwise undefined.
function keyName(key) {
  if (ts.isComputedPropertyName(key)) {
    let expression = key.expression;
    while (ts.isParenthesizedExpression(expression)) {
      expression = expression.expression;
    }
    return ts.isStringLiteralLike(expression) ? expression.text : undefined;
  }
  return ts.isIdentifier(key) || ts.isStringLiteralLike(key)
    ? key.text
    : undefined;
}

// An object or array literal that a destructuring assignment writes to: the
// left of =, a for-of/for-in target, or nested inside one.
function isAssignmentPattern(node) {
  const { parent } = node;
  if (ts.isBinaryExpression(parent)) {
    return (
      parent.left === node &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
    );
  }
  if (ts.isForOfStatement(parent) || ts.isForInStatement(parent)) {
    return parent.initializer === node;
  }
  if (ts.isArrayLiteralExpression(parent) || ts.isSpreadElement(parent)) {
    return isAssignmentPattern(parent);
  }
  if (ts.isPropertyAssignment(parent)) {
    return parent.initializer === node && isAssignmentPattern(parent.parent);
  }
  return false;
}

// The key a destructuring or import takes from its source, or undefined:
// const { key } = o, ({ key } = o), import { key } from 'm' and
// export { key } from 'm'.
function destructuredKey(node) {
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    return keyName(node.propertyName ?? node.name);
  }
  if (
    (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
    isAssignmentPattern(node.parent)
  ) {
    return keyName(node.name);
  }
  if (
    (ts.isImportSpecifier(node) ||
      (ts.isExportSpecifier(node) && node.parent.parent.moduleSpecifier)) &&
    !ts.isTypeOnlyImportOrExportDeclaration(node)
  ) {
    return keyName(node.propertyName ?? node.name);
  }
  return undefined;
}

function isModuleRequire(node) {
  return (
    memberName(node) === 'require' &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'module'
  );
}

// The refused construct at node, or null. Only references count: comments and
// strings are not nodes, and type positions are erased before bundling.
function constructAt(node) {
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    const [specifier] = node.arguments;
    if (ts.isIdentifier(callee) && callee.text === 'require') {
      // esbuild does not bundle an optional call, even with a literal.
      if (node.questionDotToken) return 'require?.()';
      return isLiteralSpecifier(specifier)
        ? null
        : `require(${specifierKind(specifier)})`;
    }
    if (callee.kind === ts.SyntaxKind.ImportKeyword) {
      return isLiteralSpecifier(specifier)
        ? null
        : `import(${specifierKind(specifier)})`;
    }
    return null;
  }
  // module.require, module['require'] and process.mainModule.require stay
  // unbundled, literal or not, and resolve against a module of the bundle's.
  if (isModuleRequire(node)) return 'module.require';
  if (memberName(node) === 'mainModule') return 'process.mainModule';
  // Destructuring and imports reach it without a member access. Like the
  // member check, this goes by the name, whatever the source is.
  if (destructuredKey(node) === 'mainModule') return 'process.mainModule';
  if (!ts.isIdentifier(node)) return null;
  const { parent } = node;
  if (MEMBER_NAME_PARENTS.has(parent.kind) && parent.name === node) return null;
  if (ts.isQualifiedName(parent) && parent.right === node) return null;
  if (node.text === '__dirname' || node.text === '__filename') return node.text;
  // Any other module reference (a cast, parentheses, !, an alias, a computed
  // key, module.parent) reaches module.require the same way.
  if (node.text === 'module') {
    return isModuleRequire(parent) ? null : 'module as a value';
  }
  if (node.text !== 'require') return null;
  if (ts.isCallExpression(parent) && parent.expression === node) return null;
  // Even a literal: it resolves from server-runtime/, not the source file.
  if (ts.isPropertyAccessExpression(parent) && parent.name.text === 'resolve') {
    return 'require.resolve';
  }
  return 'require as a value';
}

function findInFile(file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    SCRIPT_KINDS.get(path.extname(file)),
  );
  const found = [];
  const visit = (node) => {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    // A signature without a body (declare function, an overload, an interface
    // method) is erased too.
    if (ts.isFunctionLike(node) && !node.body) return;
    const construct = constructAt(node);
    if (construct) {
      const { line, character } = source.getLineAndCharacterOfPosition(
        node.getStart(source),
      );
      found.push({ file, line: line + 1, column: character + 1, construct });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * Refuse a server bundle graph that uses a construct esbuild bundles without a
 * warning but whose meaning changes in server-runtime/*.cjs: a non-literal
 * require or import() (resolved at run time from server-runtime/), require?.(),
 * module.require, module as a value, process.mainModule, require.resolve or
 * require as a value (the same), and
 * __dirname/__filename (server-runtime/, not the source file's directory).
 * process.mainModule is a .mainModule/['mainModule'] access or a mainModule key
 * (named, quoted or constant computed) taken by destructuring, destructuring
 * assignment, import or export-from, from any source. Type-only code, body-less
 * signatures and import type are ignored.
 * Scans only the bundles' own inputs, so code outside the server bundle may
 * use them. Also refuses a stale allowlist entry, which would otherwise
 * pre-approve the next use of its construct in its file without review.
 * @param {string} sourceDir the esbuild absWorkingDir the input paths are relative to
 * @param {string[]} inputs esbuild metafile input paths of every bundle
 * @param {{ file: string, construct: string, reason: string }[]} allowlist
 */
export function assertServerRuntimeGraphSafe(sourceDir, inputs, allowlist) {
  const isText = (value) => typeof value === 'string' && value.trim() !== '';
  for (const entry of allowlist) {
    if (!entry || ![entry.file, entry.construct, entry.reason].every(isText)) {
      throw new Error(
        `Server runtime graph allowlist entry needs a file, a construct and a reason: ${JSON.stringify(entry)}`,
      );
    }
  }
  const found = inputs
    .filter((file) => SCRIPT_KINDS.has(path.extname(file)))
    .flatMap((file) =>
      findInFile(file, fs.readFileSync(path.join(sourceDir, file), 'utf8')),
    );
  const matches = (entry, use) =>
    entry.file === use.file && entry.construct === use.construct;
  const refused = found.filter(
    (use) => !allowlist.some((entry) => matches(entry, use)),
  );
  const stale = allowlist.flatMap((entry) => {
    if (!inputs.includes(entry.file)) {
      return [
        `  ${entry.file} ${entry.construct}: the file is no longer in the bundled graph`,
      ];
    }
    if (!found.some((use) => matches(entry, use))) {
      return [
        `  ${entry.file} ${entry.construct}: the file no longer uses the construct`,
      ];
    }
    return [];
  });
  const lines = [];
  if (refused.length > 0) {
    lines.push(
      `The server runtime bundle graph uses ${refused.length} construct(s) that change meaning once bundled into server-runtime/ (they resolve from there, not from the source file):`,
      ...refused.map(
        ({ file, line, column, construct }) =>
          `  ${file}:${line}:${column} ${construct}`,
      ),
      'Use a literal require/import and an explicit path, or add a reviewed entry with a reason to SERVER_RUNTIME_GRAPH_ALLOWLIST in scripts/next/server-runtime-graph-guard.mjs.',
    );
  }
  if (stale.length > 0) {
    lines.push(
      `Remove ${stale.length} stale SERVER_RUNTIME_GRAPH_ALLOWLIST entry(ies) in scripts/next/server-runtime-graph-guard.mjs; a stale entry would pre-approve the next use without review:`,
      ...stale,
    );
  }
  if (lines.length > 0) throw new Error(lines.join('\n'));
}
