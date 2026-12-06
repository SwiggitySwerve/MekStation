#!/usr/bin/env node
/**
 * Executable architecture and agent-invariant checker.
 *
 * Replaces prose rules formerly duplicated across AGENTS.md, .cursorrules, and
 * subsystem markdown guides with deterministic static checks.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  APP_ROUTER_IMPORTS,
  BROWSER_ONLY_MODULES,
  E2E_APP_IMPORT_ALLOWLIST,
  ENGINE_DEFAULT_ROLLER_ALLOWLIST,
  EXTERNAL_WORKFLOW_BLEED_ALLOWLIST,
  FORBIDDEN_SERVICE_SUFFIX_RE,
  SERVER_DYNAMIC_NODE_FS_ALLOWLIST,
  TEST_RESET_DEFINING_FILES,
  TEST_RESET_HOOKS,
  collectAstSignals,
  isBrowserOnlySpecifier,
  isServerRuntimeSpecifier,
  isTestOrStoryFile,
  resolveImportToSrcRelative,
  toPosix,
  walkCodeFiles,
} from './agent-invariant-helpers.mjs';

const KNOWN_PATH_EXT_RE =
  /\.(ts|tsx|js|jsx|mjs|cjs|json|yml|yaml|md|py|sh|css)$/;
const DOC_PACKAGE_PREFIXES = ['next/', '@playwright/', '@testing-library/'];
const POST_PRUNE_BANNED_PATHS = [
  '.cursorrules',
  '.cursorignore',
  '.claude_settings.json',
  '.opencode',
  'docs/FILE_MODULARITY_SPEC.md',
  'docs/development/eslint-patterns.md',
];
const SUBDIR_AGENTS_SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
]);

function findSubdirAgentsDocs(root, dir = root, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SUBDIR_AGENTS_SKIP_DIRS.has(entry.name)) {
        findSubdirAgentsDocs(root, path.join(dir, entry.name), out);
      }
      continue;
    }
    if (entry.name === 'AGENTS.md') {
      const rel = toPosix(path.relative(root, path.join(dir, entry.name)));
      if (rel !== 'AGENTS.md') out.push(rel);
    }
  }
  return out;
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
    token.startsWith('npm ') ||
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
  if (clean === 'routeHelpers.ts') return false;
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

function checkSrcImport(relFile, imp, add) {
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

  const isBrowserSurface =
    relFile.startsWith('src/components/') ||
    (relFile.startsWith('src/pages/') && !relFile.startsWith('src/pages/api/'));
  if (
    isBrowserSurface &&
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

  const isServerSurface =
    relFile.startsWith('src/lib/multiplayer/server/') ||
    relFile.startsWith('src/pages-modules/api/');
  if (isServerSurface && isBrowserOnlySpecifier(relFile, imp.specifier)) {
    add(
      'no-browser-imports-in-server',
      relFile,
      imp.line,
      `Browser/UI import '${imp.specifier}' is forbidden in server module.`,
    );
  }

  checkValidationDirection(relFile, imp, add);
  checkEngineAndResetImports(relFile, imp, add);
}

function checkValidationDirection(relFile, imp, add) {
  const resolved = resolveImportToSrcRelative(relFile, imp.specifier);
  if (
    relFile.startsWith('src/types/validation/') &&
    (resolved.startsWith('src/utils/validation') ||
      resolved.startsWith('src/services/validation'))
  ) {
    add(
      'validation-layer-direction',
      relFile,
      imp.line,
      `Validation types must not import '${imp.specifier}' (direction: types -> utils -> services).`,
    );
  }
  if (
    relFile.startsWith('src/utils/validation/') &&
    resolved.startsWith('src/services/validation')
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
  if (
    relFile.startsWith('src/engine/') &&
    !ENGINE_DEFAULT_ROLLER_ALLOWLIST.has(relFile) &&
    imp.importedNames.includes('defaultD6Roller')
  ) {
    add(
      'no-unseeded-engine-random',
      relFile,
      imp.line,
      'Engine modules must inject a seeded D6Roller instead of importing defaultD6Roller.',
    );
  }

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

function checkSrcFile(root, relFile, add) {
  const content = fs.readFileSync(path.join(root, relFile), 'utf8');
  if (isTestOrStoryFile(relFile)) return;

  if (/\b(Open Brain|AstraBit)\b/i.test(content)) {
    add(
      'no-external-workflow-bleed',
      relFile,
      1,
      'External workflow reference (Open Brain / AstraBit) found in src/.',
    );
  }

  const signals = collectAstSignals(relFile, content);
  for (const imp of signals.imports) {
    checkSrcImport(relFile, imp, add);
  }

  const isBrowserSurface =
    relFile.startsWith('src/components/') ||
    (relFile.startsWith('src/pages/') && !relFile.startsWith('src/pages/api/'));
  if (isBrowserSurface && !SERVER_DYNAMIC_NODE_FS_ALLOWLIST.has(relFile)) {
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

  if (relFile.startsWith('src/engine/')) {
    for (const line of signals.mathRandomLines) {
      add(
        'no-unseeded-engine-random',
        relFile,
        line,
        'Ambient Math.random() is forbidden in src/engine/; inject a SeededRandom/D6Roller.',
      );
    }
  }

  if (relFile.startsWith('src/services/')) {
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
    for (const call of signals.identifierCalls) {
      if (TEST_RESET_HOOKS.has(call.name)) {
        add(
          'no-legacy-paths-and-suffixes',
          relFile,
          call.line,
          `Test-only reset hook '${call.name}' must not be called in production code.`,
        );
      }
    }
  }
}

function checkE2eAndDesktopFiles(root, e2eFiles, desktopFiles, add) {
  for (const relFile of e2eFiles) {
    if (E2E_APP_IMPORT_ALLOWLIST.has(relFile)) continue;
    const content = fs.readFileSync(path.join(root, relFile), 'utf8');
    const { imports } = collectAstSignals(relFile, content);
    for (const imp of imports) {
      if (
        imp.specifier.startsWith('@/') ||
        /^(?:\.\.\/)+src\//.test(imp.specifier)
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
    if (isTestOrStoryFile(relFile)) continue;
    const content = fs.readFileSync(path.join(root, relFile), 'utf8');
    const { imports } = collectAstSignals(relFile, content);
    for (const imp of imports) {
      if (
        BROWSER_ONLY_MODULES.has(imp.specifier) ||
        /^(?:\.\.\/)+src\//.test(imp.specifier)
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

  const srcFiles = walkCodeFiles(path.join(root, 'src'), root);
  const e2eFiles = walkCodeFiles(path.join(root, 'e2e'), root);
  const desktopFiles = walkCodeFiles(path.join(root, 'desktop'), root).filter(
    (f) =>
      f.startsWith('desktop/electron/') || f.startsWith('desktop/services/'),
  );
  const scriptFiles = walkCodeFiles(path.join(root, 'scripts'), root);

  for (const relFile of srcFiles) checkSrcFile(root, relFile, add);
  checkE2eAndDesktopFiles(root, e2eFiles, desktopFiles, add);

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
    for (const banned of POST_PRUNE_BANNED_PATHS) {
      if (fs.existsSync(path.join(root, banned))) {
        add(
          'no-legacy-agent-clutter',
          banned,
          1,
          `Deprecated agent-text clutter '${banned}' must remain deleted.`,
        );
      }
    }
    for (const rel of findSubdirAgentsDocs(root)) {
      add(
        'no-legacy-agent-clutter',
        rel,
        1,
        `Subdirectory AGENTS.md '${rel}' is forbidden; keep rules in executable checks/tests or minimal root AGENTS.md.`,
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
  let postPrune = true;
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--root' && args[i + 1]) {
      root = path.resolve(args[++i]);
      continue;
    }
    if (arg === '--post-prune') {
      postPrune = true;
      continue;
    }
    if (arg === '--allow-legacy-clutter') {
      postPrune = false;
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

  const result = auditAgentInvariants({ root, postPrune });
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
