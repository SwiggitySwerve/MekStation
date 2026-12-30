#!/usr/bin/env node
/**
 * Executable architecture and agent-invariant checker.
 *
 * Replaces prose rules formerly duplicated across AGENTS.md, .cursorrules, and
 * subsystem markdown guides with deterministic static checks.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  isIn,
  SOURCE_ROOT_PATTERN,
  SOURCE_ROOTS,
} from '../lib/package-roots.cjs';
import {
  APP_ROUTER_IMPORTS,
  BROWSER_ONLY_MODULES,
  E2E_APP_IMPORT_ALLOWLIST,
  EXTERNAL_WORKFLOW_BLEED_ALLOWLIST,
  FORBIDDEN_SERVICE_SUFFIX_RE,
  TEST_RESET_DEFINING_FILES,
  isBrowserOnlySpecifier,
  isServerRuntimeSpecifier,
  isTestFile,
  ownIconLines,
  resolveImportToSrcRelative,
  walkCodeFiles,
} from './agent-invariant-helpers.mjs';
import { openBattleControlOwner } from './battle-control-owner.mjs';
import { openBattleWindowOwner } from './battle-window-owner.mjs';
import { openDesignSystem } from './design-system.mjs';
import { openCommentStore, openSignalStore } from './signal-store.mjs';
import { TEST_RESET_HOOKS } from './test-reset-hooks.mjs';
import { checkWallClockBudgets } from './wall-clock-budget-gates.mjs';

const KNOWN_PATH_EXT_RE =
  /\.(ts|tsx|js|jsx|mjs|cjs|json|yml|yaml|md|py|sh|css)$/;
const APP_SOURCE_IMPORT_RE = new RegExp(`^(?:\\.\\./)+${SOURCE_ROOT_PATTERN}/`);
const DOC_PACKAGE_PREFIXES = ['next/', '@playwright/', '@testing-library/'];
const POST_PRUNE_BANNED_PATHS = [
  '.cursorrules',
  '.cursorignore',
  '.claude_settings.json',
  '.opencode',
  'docs/plans',
  'docs/proposals',
];

// A banned path counts only when git would commit something under it: a
// tracked file, or an untracked file that is not ignored. Ignored leftovers,
// such as `.opencode/node_modules/` from a local OpenCode install, stay on disk
// after the tracked files are deleted and are not clutter.
function committableClutter(root) {
  const listed = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      ...POST_PRUNE_BANNED_PATHS,
    ],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean);
  return POST_PRUNE_BANNED_PATHS.filter((banned) =>
    listed.some((file) => file === banned || file.startsWith(`${banned}/`)),
  );
}

function isCheckableDocToken(token, line) {
  if (
    !token ||
    token.includes('*') ||
    token.includes('<') ||
    token.includes(' ')
  ) {
    return false;
  }
  if (
    token.startsWith('@/') ||
    token.startsWith('http') ||
    token.startsWith('.next/') ||
    token.startsWith('/') ||
    token.startsWith('./') ||
    token.startsWith('../') ||
    /^[A-Za-z]:[\\/]/.test(token) ||
    /xxx/i.test(token) ||
    DOC_PACKAGE_PREFIXES.some((prefix) => token.startsWith(prefix))
  ) {
    return false;
  }
  if (!token.includes('/') && !KNOWN_PATH_EXT_RE.test(token)) return false;
  const clean = token.replace(/\/$/, '');
  if (clean === 'src/app' && /\bno\b|\bnever\b/i.test(line)) return false;
  return true;
}

function checkAgentDocLinks(root, add) {
  const agentsPath = path.join(root, 'AGENTS.md');
  if (!fs.existsSync(agentsPath)) return;

  const lines = fs.readFileSync(agentsPath, 'utf8').split(/\r?\n/);
  const backtickRe = /`([^`]+)`/g;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match;
    while ((match = backtickRe.exec(line)) !== null) {
      const token = match[1];
      if (!isCheckableDocToken(token, line)) continue;
      const candidate = path.join(root, token.replace(/\/$/, ''));
      if (!fs.existsSync(candidate)) {
        add(
          'agent-doc-path-integrity',
          'AGENTS.md',
          i + 1,
          `Backticked path '${token}' in AGENTS.md does not exist on disk.`,
        );
      }
    }
  }
}

/** Pages, their modules and components, without the API route code in them. */
function isBrowserSurface(relFile) {
  return (
    isIn(relFile, 'src/components/') ||
    isIn(relFile, 'src/pages-modules/') ||
    (isIn(relFile, 'src/pages/') && !isIn(relFile, 'src/pages/api/'))
  );
}

/** Which import rules apply to a file; worked out once per file. */
function surfacesOf(relFile) {
  return {
    browser: isBrowserSurface(relFile),
    server:
      isIn(relFile, 'src/lib/multiplayer/server/') ||
      isIn(relFile, 'packages/server/src/api-routes/'),
    validation:
      isIn(relFile, 'packages/engine/src/types/validation/') ||
      isIn(relFile, 'src/utils/validation/'),
  };
}

function checkSrcImport(relFile, surfaces, imp, add) {
  if (APP_ROUTER_IMPORTS.has(imp.specifier)) {
    add(
      'no-app-router',
      relFile,
      imp.line,
      `Forbidden App Router import '${imp.specifier}'; use Pages Router APIs.`,
    );
  }
  if (
    imp.specifier.includes('types/systemComponents') ||
    imp.specifier.includes('mekstation-app/')
  ) {
    add(
      'no-legacy-paths-and-suffixes',
      relFile,
      imp.line,
      `Forbidden legacy import '${imp.specifier}'.`,
    );
  }

  if (
    surfaces.browser &&
    !imp.isTypeOnly &&
    isServerRuntimeSpecifier(relFile, imp.specifier)
  ) {
    add(
      'no-server-runtime-imports-in-browser',
      relFile,
      imp.line,
      `Server/Node runtime import '${imp.specifier}' is forbidden in browser module.`,
    );
  }

  if (surfaces.server && isBrowserOnlySpecifier(relFile, imp.specifier)) {
    add(
      'no-browser-imports-in-server',
      relFile,
      imp.line,
      `Browser/UI import '${imp.specifier}' is forbidden in server module.`,
    );
  }

  if (surfaces.validation) checkValidationDirection(relFile, imp, add);
  checkEngineAndResetImports(relFile, imp, add);
}

function checkValidationDirection(relFile, imp, add) {
  const resolved = resolveImportToSrcRelative(relFile, imp.specifier);
  if (
    isIn(relFile, 'packages/engine/src/types/validation/') &&
    (isIn(resolved, 'packages/engine/src/utils/validation') ||
      isIn(resolved, 'packages/engine/src/services/validation'))
  ) {
    add(
      'validation-layer-direction',
      relFile,
      imp.line,
      `Validation types must not import '${imp.specifier}' (direction: types -> utils -> services).`,
    );
  }
  if (
    isIn(relFile, 'src/utils/validation/') &&
    isIn(resolved, 'packages/engine/src/services/validation')
  ) {
    add(
      'validation-layer-direction',
      relFile,
      imp.line,
      `Validation utils must not import '${imp.specifier}' (direction: types -> utils -> services).`,
    );
  }
}

function checkEngineAndResetImports(relFile, imp, add) {
  if (TEST_RESET_DEFINING_FILES.has(relFile)) return;
  for (const name of imp.importedNames) {
    if (TEST_RESET_HOOKS.has(name)) {
      add(
        'no-legacy-paths-and-suffixes',
        relFile,
        imp.line,
        `Test-only reset hook '${name}' must not be imported in production code.`,
      );
    }
  }
}

function checkSrcFile(root, relFile, stores, lookChecks, add) {
  if (isTestFile(relFile)) return;
  const content = fs.readFileSync(path.join(root, relFile), 'utf8');

  if (/\b(Open Brain|AstraBit)\b/i.test(content)) {
    add(
      'no-external-workflow-bleed',
      relFile,
      1,
      'External workflow reference (Open Brain / AstraBit) found in src/.',
    );
  }

  // Comments are blanked by the parser, so comment marks inside a string or
  // JSX text blank nothing. Many files interest none of the readers of this, so
  // it waits for the first.
  let code;
  const readCode = () => (code ??= stores.comments.of(relFile, content));
  for (const { line, what } of ownIconLines(relFile, readCode)) {
    add(
      'one-icon-component',
      relFile,
      line,
      `Own icon ${what}; use <AppIcon name="…"> (names in src/components/ui/AppIcon.RULES.md) or add the missing glyph to iconGlyphs.tsx.`,
    );
  }

  const signals = stores.signals.of(relFile, content);
  for (const check of lookChecks) check.visit(relFile, readCode, signals);
  const surfaces = surfacesOf(relFile);
  for (const imp of signals.imports) {
    checkSrcImport(relFile, surfaces, imp, add);
  }

  if (surfaces.browser) {
    for (const dyn of signals.dynamicImports) {
      if (isServerRuntimeSpecifier(relFile, dyn.specifier)) {
        add(
          'no-server-runtime-imports-in-browser',
          relFile,
          dyn.line,
          `Dynamic import '${dyn.specifier}' is forbidden in browser module.`,
        );
      }
    }
  }

  if (isIn(relFile, 'packages/engine/src/engine/')) {
    for (const line of signals.mathRandomLines) {
      add(
        'no-unseeded-engine-random',
        relFile,
        line,
        'Ambient Math.random() is forbidden in packages/engine/src/engine/; inject a SeededRandom/D6Roller.',
      );
    }
  }

  if (isIn(relFile, 'src/services/')) {
    const stem = path.posix.basename(relFile, path.posix.extname(relFile));
    if (FORBIDDEN_SERVICE_SUFFIX_RE.test(stem)) {
      add(
        'no-legacy-paths-and-suffixes',
        relFile,
        1,
        `Forbidden service filename suffix in '${relFile}'.`,
      );
    }
    for (const cls of signals.classNames) {
      if (FORBIDDEN_SERVICE_SUFFIX_RE.test(cls.name)) {
        add(
          'no-legacy-paths-and-suffixes',
          relFile,
          cls.line,
          `Forbidden service class suffix '${cls.name}'.`,
        );
      }
    }
  }

  if (!TEST_RESET_DEFINING_FILES.has(relFile)) {
    for (const call of signals.resetHookCalls) {
      add(
        'no-legacy-paths-and-suffixes',
        relFile,
        call.line,
        `Test-only reset hook '${call.name}' must not be called in production code.`,
      );
    }
  }
}

function checkE2eAndDesktopFiles(
  root,
  e2eFiles,
  desktopFiles,
  signalStore,
  add,
) {
  for (const relFile of e2eFiles) {
    if (E2E_APP_IMPORT_ALLOWLIST.has(relFile)) continue;
    const content = fs.readFileSync(path.join(root, relFile), 'utf8');
    const { imports } = signalStore.of(relFile, content);
    for (const imp of imports) {
      if (
        imp.specifier.startsWith('@/') ||
        APP_SOURCE_IMPORT_RE.test(imp.specifier)
      ) {
        add(
          'no-e2e-app-imports',
          relFile,
          imp.line,
          `E2E modules must not import app module '${imp.specifier}'; use window.__ZUSTAND_STORES__ or e2e helpers.`,
        );
      }
    }
  }

  for (const relFile of desktopFiles) {
    if (isTestFile(relFile)) continue;
    const content = fs.readFileSync(path.join(root, relFile), 'utf8');
    const { imports } = signalStore.of(relFile, content);
    for (const imp of imports) {
      if (
        BROWSER_ONLY_MODULES.has(imp.specifier) ||
        APP_SOURCE_IMPORT_RE.test(imp.specifier)
      ) {
        add(
          'desktop-no-root-browser-imports',
          relFile,
          imp.line,
          `Desktop main/service module must not import '${imp.specifier}'.`,
        );
      }
    }
  }
}

/**
 * Audit all mechanical architecture & agent-text invariants under `root`.
 *
 * @param {{ root?: string, postPrune?: boolean }} [options]
 * @returns {{ ok: boolean, violations: Array<{ rule: string, file: string, line: number, message: string }>, checkedFiles: number }}
 */
export function auditAgentInvariants({
  root = process.cwd(),
  postPrune = true,
} = {}) {
  const violations = [];
  const add = (rule, file, line, message) =>
    violations.push({ rule, file, line, message });

  if (fs.existsSync(path.join(root, 'src/app'))) {
    add(
      'no-app-router',
      'src/app',
      1,
      'src/app directory is forbidden; MekStation uses Pages Router (src/pages).',
    );
  }

  const srcFiles = SOURCE_ROOTS.flatMap((dir) =>
    walkCodeFiles(path.join(root, dir), root),
  );
  const e2eFiles = walkCodeFiles(path.join(root, 'e2e'), root);
  const desktopFiles = walkCodeFiles(path.join(root, 'desktop'), root).filter(
    (f) =>
      f.startsWith('desktop/electron/') || f.startsWith('desktop/services/'),
  );
  const scriptFiles = walkCodeFiles(path.join(root, 'scripts'), root);

  const stores = { signals: openSignalStore(), comments: openCommentStore() };
  const lookChecks = [
    openBattleControlOwner(root, add),
    openBattleWindowOwner(root, add),
    openDesignSystem(root, add),
  ];
  for (const relFile of srcFiles)
    checkSrcFile(root, relFile, stores, lookChecks, add);
  for (const check of lookChecks) check.finish();
  checkE2eAndDesktopFiles(root, e2eFiles, desktopFiles, stores.signals, add);
  stores.signals.save();
  stores.comments.save();
  // Same roots as the Jest `unit` project.
  checkWallClockBudgets(root, [...srcFiles, ...scriptFiles], add);

  for (const relFile of scriptFiles) {
    if (EXTERNAL_WORKFLOW_BLEED_ALLOWLIST.has(relFile)) continue;
    const content = fs.readFileSync(path.join(root, relFile), 'utf8');
    if (/\b(Open Brain|AstraBit)\b/i.test(content)) {
      add(
        'no-external-workflow-bleed',
        relFile,
        1,
        'External workflow reference (Open Brain / AstraBit) found in scripts/.',
      );
    }
  }

  checkAgentDocLinks(root, add);

  if (postPrune) {
    for (const banned of committableClutter(root)) {
      add(
        'no-legacy-agent-clutter',
        banned,
        1,
        `Deprecated agent-text clutter '${banned}' must remain deleted.`,
      );
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    checkedFiles:
      srcFiles.length +
      e2eFiles.length +
      desktopFiles.length +
      scriptFiles.length,
  };
}

function printHumanResult(result) {
  if (result.ok) {
    console.log(
      `[qc:agent-invariants] Passed (${result.checkedFiles} files checked, 0 violations).`,
    );
    return;
  }
  for (const v of result.violations) {
    console.error(`${v.file}:${v.line} [${v.rule}] ${v.message}`);
  }
  console.error(
    `[qc:agent-invariants] Failed with ${result.violations.length} violation(s).`,
  );
}

function main() {
  const args = process.argv.slice(2);
  let root = process.cwd();
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--root' && args[i + 1]) {
      root = path.resolve(args[++i]);
      continue;
    }
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg.startsWith('--')) {
      console.error(`Unknown option: ${arg}`);
      process.exit(2);
    }
  }

  const result = auditAgentInvariants({ root });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printHumanResult(result);
  }
  process.exit(result.ok ? 0 : 1);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main();
}
