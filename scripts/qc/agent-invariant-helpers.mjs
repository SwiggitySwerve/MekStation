/**
 * AST, filesystem, and policy constants for `check-agent-invariants.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import { srcPath } from '../lib/package-roots.cjs';

export const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);

export const SERVER_RUNTIME_EXACT_IMPORTS = new Set([
  'better-sqlite3',
  'fs',
  'node:fs',
  'fs/promises',
  'node:fs/promises',
  'child_process',
  'node:child_process',
  '@/services/persistence/SQLiteService',
  '@/services/campaignPersistence/CampaignPersistenceService',
  '@/lib/multiplayer/server/DurableMatchStore',
  '@/lib/multiplayer/server/ServerMatchHost',
  '@/lib/multiplayer/server/MatchHostRegistry',
  '@/lib/multiplayer/server/CampaignHostRegistry',
  '@/lib/multiplayer/server/CampaignMatchHost',
  '@/lib/multiplayer/server/getDefaultMatchStore',
  '@/lib/multiplayer/server/bindMultiplayerSocketConnection',
]);

export const SERVER_RUNTIME_PREFIXES = [
  '@/services/persistence/SQLiteService',
  '@/lib/events/audit/SQLite',
  '@/lib/events/journal/SQLite',
  '@/lib/events/privacy/SQLite',
  '@/lib/campaign/grants/SQLite',
  '@/lib/campaign/replica/SQLite',
  '@/lib/multiplayer/server/delivery/SQLite',
];

export const SERVER_DYNAMIC_NODE_FS_ALLOWLIST = new Set([
  'packages/server/src/lib/replay-library/persistEncounterGame.ts',
  'packages/server/src/lib/replay-library/persistQuickGame.ts',
]);

export const BROWSER_ONLY_MODULES = new Set([
  'react',
  'react-dom',
  'zustand',
  'next/router',
  'next/link',
  'next/head',
]);

export const BROWSER_ONLY_PREFIXES = ['@/stores/', '@/components/', '@/hooks/'];

export const APP_ROUTER_IMPORTS = new Set([
  'next/navigation',
  'next/headers',
  'next/server',
]);

export const E2E_APP_IMPORT_ALLOWLIST = new Set([
  'e2e/campaign-two-device-drive.spec.ts',
  'e2e/customizer-category-colors.spec.ts',
  'e2e/customizer-critical-slot-readability.spec.ts',
  'e2e/customizer-family-loading.spec.ts',
  'e2e/fixtures/customizer.ts',
  'e2e/flow-audits.spec.ts',
  'e2e/gm-two-player-authority.pack1.spec.ts',
  'e2e/gm-two-player-backpressure.pack.spec.ts',
  'e2e/gm-two-player-lifecycle.pack.spec.ts',
  'e2e/gm-two-player-performance.pack.spec.ts',
  'e2e/gm-two-player-privacy.pack.spec.ts',
  'e2e/helpers/campaignJournalDrive.ts',
  'e2e/helpers/campaignJournalSocket.ts',
  'e2e/helpers/campaignJournalTwoProcess.ts',
  'e2e/helpers/matchLogSeeding.ts',
  'e2e/helpers/scenarioPackLoading.ts',
  'e2e/helpers/sweepViewports.ts',
  'e2e/helpers/tacticalBackpressureObserver.ts',
  'e2e/scenario-pack-minting.spec.ts',
  'e2e/scenario-packs/__tests__/manifest.guard.spec.ts',
  'e2e/scenario-packs/maintenance-repairbay.parity.spec.ts',
  'e2e/scenario-packs/manifest.ts',
  'e2e/types/window.d.ts',
]);

export const TEST_RESET_HOOKS = new Set([
  '_setDefaultMatchStoreForTests',
  '_resetDefaultMatchStore',
  '_resetDefaultPlayerStore',
]);

export const TEST_RESET_DEFINING_FILES = new Set([
  'packages/server/src/lib/multiplayer/server/getDefaultMatchStore.ts',
  'packages/play/src/lib/multiplayer/server/InMemoryPlayerStore.ts',
]);

export const FORBIDDEN_SERVICE_SUFFIX_RE = /(ServiceImpl|V2|V3|Refactored)$/;

// The only screens that may hold their own `<svg>`, `<SvgIcon>` or text sign: map
// artwork, unit and armor diagrams, charts, badges and the brand. Every other
// symbol is an AppIcon by name (src/components/ui/AppIcon.RULES.md). An entry
// ending in `/` covers a folder.
export const ICON_ARTWORK = [
  'src/components/armor/schematic/',
  'src/components/award/awardIconComponents.tsx',
  'src/components/common/MekStationBrand.tsx',
  'src/components/customizer/aerospace/AerospaceArmorDiagram.tsx',
  'src/components/customizer/armor/',
  'src/components/customizer/protomech/ProtoMechArmorDiagram.tsx',
  'src/components/customizer/vehicle/VehicleArmorDiagram.tsx',
  'src/components/customizer/vehicle/VehicleSixSideArmorDiagram.tsx',
  'src/components/gameplay/AttackIntentComposer/ShotSymbols.tsx',
  'src/components/gameplay/AttackIntentComposer/WeaponWheel.tsx',
  'src/components/gameplay/CritHitOverlay.tsx',
  'src/components/gameplay/DamageFloater.tsx',
  'src/components/gameplay/DeploymentZonePreview.tsx',
  'src/components/gameplay/FacingPicker.dial.tsx',
  'src/components/gameplay/FacingPicker.tsx',
  'src/components/gameplay/HexMapDisplay/HexMapDisplay.layers.tsx',
  'src/components/gameplay/HexMapDisplay/HexMapDisplay.mpLegendGlyphs.tsx',
  'src/components/gameplay/HexMapDisplay/HexMapDisplay.paintKey.tsx',
  'src/components/gameplay/HexMapDisplay/HexMapDisplay.tsx',
  'src/components/gameplay/MovementIntentComposer/MovementSpeed.tsx',
  'src/components/gameplay/PilotWoundFlash.tsx',
  'src/components/gameplay/UnitToken/',
  'src/components/gameplay/miniatureWorkshop/',
  'src/components/gameplay/minimap/',
  'src/components/gameplay/overlays/',
  'src/components/gameplay/sprites/',
  'src/components/gameplay/terrain/',
  'src/components/ui/AppIcon.tsx',
  'src/components/ui/SvgIcon.tsx',
  // Waiting for the shared log part; take these off when it lands.
  'src/components/audit/timeline/',
  'src/pages/audit/timeline.tsx',
];

const OWN_DRAWING_RE = /<(?:svg|SvgIcon)\b|createElement\(\s*['"]svg['"]/;
const TEXT_SIGN_RE = /[✓✔✕✖✗✘★☆●▲▼▾▸▶◀⊘＋↔]|\p{Extended_Pictographic}/u;

/** Lines of a component that draw their own icon or use a text sign as one. */
export function ownIconLines(relFile, content) {
  if (!relFile.endsWith('.tsx')) return [];
  if (
    ICON_ARTWORK.some((entry) =>
      entry.endsWith('/') ? relFile.startsWith(entry) : relFile === entry,
    )
  )
    return [];
  // Blank out comments but keep the line count.
  const code = content
    .replace(/\/\*[\s\S]*?\*\//g, (text) => text.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, '$1');
  return code.split('\n').flatMap((line, index) => {
    if (OWN_DRAWING_RE.test(line))
      return [{ line: index + 1, what: 'drawing' }];
    if (TEXT_SIGN_RE.test(line))
      return [{ line: index + 1, what: 'text sign' }];
    return [];
  });
}

export const EXTERNAL_WORKFLOW_BLEED_ALLOWLIST = new Set([
  'scripts/__tests__/machine-idle.test.ts',
  'scripts/qc/check-agent-invariants.mjs',
  'scripts/qc/agent-invariant-helpers.mjs',
  'scripts/__tests__/check-agent-invariants.test.mjs',
]);

const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build']);

export function toPosix(filePath) {
  return filePath.replaceAll('\\', '/');
}

export function isTestFile(relPath) {
  return (
    /(^|\/)__tests__\//.test(relPath) ||
    /\.(test|spec|test-helpers)\.[cm]?[tj]sx?$/.test(relPath)
  );
}

export function walkCodeFiles(dir, root, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        walkCodeFiles(path.join(dir, entry.name), root, out);
      }
      continue;
    }
    if (CODE_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(toPosix(path.relative(root, path.join(dir, entry.name))));
    }
  }
  return out;
}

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
  if (ts.isIdentifier(expr)) {
    out.identifierCalls.push({ name: expr.text, line });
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
    identifierCalls: [],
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

/** The `src/` name of what an import names, in whichever package it is. */
export function resolveImportToSrcRelative(relFile, specifier) {
  if (specifier.startsWith('@/')) {
    return `src/${specifier.slice(2)}`;
  }
  if (specifier.startsWith('.')) {
    return srcPath(
      toPosix(
        path.posix.normalize(
          path.posix.join(path.posix.dirname(relFile), specifier),
        ),
      ),
    );
  }
  return specifier;
}

/** A relative import of product source, written as its `@/` specifier. */
function aliasSpecifier(relFile, specifier) {
  return resolveImportToSrcRelative(relFile, specifier).replace(/^src\//, '@/');
}

export function isServerRuntimeSpecifier(relFile, specifier) {
  const named = aliasSpecifier(relFile, specifier);
  return (
    SERVER_RUNTIME_EXACT_IMPORTS.has(named) ||
    SERVER_RUNTIME_PREFIXES.some((prefix) => named.startsWith(prefix)) ||
    /\/SQLite[A-Z]/.test(named)
  );
}

export function isBrowserOnlySpecifier(relFile, specifier) {
  const named = aliasSpecifier(relFile, specifier);
  return (
    BROWSER_ONLY_MODULES.has(named) ||
    BROWSER_ONLY_PREFIXES.some((prefix) => named.startsWith(prefix))
  );
}
