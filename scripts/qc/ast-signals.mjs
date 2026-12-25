/**
 * What the static gates read from one file's syntax tree. Callers go through
 * signal-store.mjs, which reuses the result for unchanged text. It hashes this
 * file and test-reset-hooks.mjs, so whatever decides the result belongs in
 * those two.
 */
import ts from 'typescript';

import { TEST_RESET_HOOKS } from './test-reset-hooks.mjs';

function scriptKindFor(relPath) {
  if (relPath.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (relPath.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.(js|mjs|cjs)$/.test(relPath)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function extractImportClauseInfo(clause) {
  if (!clause) return { isTypeOnly: false, importedNames: [] };
  const importedNames = clause.name ? [clause.name.text] : [];
  let isTypeOnly = Boolean(clause.isTypeOnly);
  const bindings = clause.namedBindings;

  if (bindings && ts.isNamedImports(bindings)) {
    const elements = bindings.elements;
    for (const el of elements) {
      importedNames.push((el.propertyName ?? el.name).text);
    }
    if (
      !isTypeOnly &&
      !clause.name &&
      elements.length > 0 &&
      elements.every((el) => el.isTypeOnly)
    ) {
      isTypeOnly = true;
    }
  } else if (bindings && ts.isNamespaceImport(bindings)) {
    importedNames.push('*');
  }

  return { isTypeOnly, importedNames };
}

function lineOfNode(sourceFile, node) {
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  );
}

/** The Jest calls whose first argument names a module. */
const JEST_PATH_CALLS = new Set([
  'mock',
  'doMock',
  'unmock',
  'dontMock',
  'setMock',
  'requireActual',
  'requireMock',
  'createMockFromModule',
  'unstable_mockModule',
]);

function recordCallNode(node, line, out) {
  const expr = node.expression;
  if (expr.kind === ts.SyntaxKind.ImportKeyword) {
    const arg = node.arguments[0];
    if (arg && ts.isStringLiteralLike(arg)) {
      out.dynamicImports.push({ specifier: arg.text, line });
    }
    return;
  }
  if (ts.isIdentifier(expr) && expr.text === 'require') {
    const arg = node.arguments[0];
    if (arg && ts.isStringLiteralLike(arg)) {
      out.imports.push({
        specifier: arg.text,
        isTypeOnly: false,
        importedNames: [],
        line,
      });
    }
    return;
  }
  if (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'jest' &&
    JEST_PATH_CALLS.has(expr.name.text)
  ) {
    const arg = node.arguments[0];
    if (arg && ts.isStringLiteralLike(arg))
      out.jestPaths.push({ specifier: arg.text, line });
    return;
  }
  if (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'Math' &&
    expr.name.text === 'random'
  ) {
    out.mathRandomLines.push(line);
    return;
  }
  if (ts.isIdentifier(expr) && TEST_RESET_HOOKS.has(expr.text)) {
    out.resetHookCalls.push({ name: expr.text, line });
  }
}

// `typeImports` holds the two forms that are not in `imports`: `import('x').T`
// in a type position and `import x = require('x')`. The package boundary gate
// reads them; the invariant rules read only `imports` and `dynamicImports`.
export function collectAstSignals(relPath, content) {
  // Nothing here reads parents or JSDoc; skipping both about halves the parse.
  const sourceFile = ts.createSourceFile(
    relPath,
    content,
    {
      languageVersion: ts.ScriptTarget.Latest,
      jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
    },
    false,
    scriptKindFor(relPath),
  );
  const out = {
    imports: [],
    dynamicImports: [],
    typeImports: [],
    jestPaths: [],
    mathRandomLines: [],
    classNames: [],
    resetHookCalls: [],
  };

  function addTypeImport(node, literal) {
    if (literal && ts.isStringLiteralLike(literal)) {
      out.typeImports.push({
        specifier: literal.text,
        line: lineOfNode(sourceFile, node),
      });
    }
  }

  function visit(node) {
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      addTypeImport(node, node.argument.literal);
    } else if (ts.isExternalModuleReference(node)) {
      addTypeImport(node, node.expression);
    }

    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const info = extractImportClauseInfo(node.importClause);
      out.imports.push({
        specifier: node.moduleSpecifier.text,
        isTypeOnly: info.isTypeOnly,
        importedNames: info.importedNames,
        line: lineOfNode(sourceFile, node),
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      out.imports.push({
        specifier: node.moduleSpecifier.text,
        isTypeOnly: Boolean(node.isTypeOnly),
        importedNames: [],
        line: lineOfNode(sourceFile, node),
      });
    } else if (ts.isCallExpression(node)) {
      recordCallNode(node, lineOfNode(sourceFile, node), out);
    } else if (ts.isClassDeclaration(node) && node.name) {
      out.classNames.push({
        name: node.name.text,
        line: lineOfNode(sourceFile, node),
      });
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return out;
}
