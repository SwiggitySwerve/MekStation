#!/usr/bin/env node
// Decides which PR Checks gates a change needs. Detect Changes runs it and
// passes each gate to the jobs as an output ('true' or 'false').
//
// - code, desktop, e2e, packaging: path globs (packaging also reads the
//   committed list of files server.js imports outside src/ and public/).
// - compilers: the root package.json, package-lock.json or any tsconfig*.json.
//   It follows these paths even when a global change turns every other gate on.
// - equipment, combat, corpus, roadmap, miniatures, storybook: a changed file
//   triggers the gate when it is in the import closure of that check's entry
//   files, or matches one of the check's data rules (files the check reads at
//   runtime, not by import).
//
// It fails open. Every gate is 'true' when the event is not a pull request
// (pushes to main, the nightly schedule and manual runs check everything),
// when the diff cannot be read, or when a change touches a file that can
// change every check (dependencies, compiler and test config, CI itself).
//
// Usage: node scripts/ci/ci-changes.mjs [<base> [<head>]]
//        node scripts/ci/ci-changes.mjs --write-packaging-server-inputs
// Defaults: base HEAD^1, head HEAD. On a pull_request run actions/checkout
// checks out the merge commit, so HEAD^1 is the base branch tip.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CI_SUITES } from '../playwright/ci-e2e-plan.mjs';
import {
  ENV_GATED_TOOLING,
  SHARED_FLOWS,
  flowSpecsForChanges,
  nightlyFlowHits,
  nightlyOnlySpecs,
} from '../playwright/shared-flows.mjs';
import {
  LIMIT,
  changedUnitFiles,
  refsForFiles,
} from '../playwright/unit-spec-refs.mjs';
import {
  isGalleryPartFile,
  modelTestFiles,
  selectModelFiles,
} from './miniature-model-tests.mjs';

export const GATES = [
  'code',
  'combat',
  'compilers',
  'corpus',
  'desktop',
  'e2e',
  'equipment',
  'miniatures',
  'packaging',
  'roadmap',
  'storybook',
];

const CODE = [
  /^(src|public|desktop|scripts|config)\//,
  /^\.storybook\//,
  /^\.github\/(workflows|actions)\//,
  /^(package(-lock)?\.json|tsconfig\.json|server\.js|electron-builder\.yml)$/,
  /^(next|jest|tailwind|postcss)\.config\.[^/]+$/,
  /^jest\.setup\.[^/]+$/,
  /^\.babelrc[^/]*$/,
];

// A change here can alter what every check does, so it turns every gate on.
const GLOBAL = [
  /^package(-lock)?\.json$/,
  /^desktop\/package(-lock)?\.json$/,
  /^tsconfig[^/]*\.json$/,
  /^(next|jest)\.config\.[^/]+$/,
  /^jest\.setup\.[^/]+$/,
  /^\.babelrc[^/]*$/,
  /^\.github\/workflows\/pr-checks\.yml$/,
  /^\.github\/actions\//,
  /^scripts\/ci\//,
];

// What can change how the two TypeScript compilers read the code: their
// versions and the compiler configuration. Also the comparison itself.
const COMPILERS = [
  /^package(-lock)?\.json$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^scripts\/qc\/tsrs-side-check\.mjs$/,
];

const DESKTOP = [
  /^desktop\//,
  /^(electron-builder\.yml|package(-lock)?\.json|server\.js)$/,
  /^next\.config\.[^/]+$/,
  /^scripts\/next\//,
  /^scripts\/hydrate-next-standalone-multiplayer-server\.mjs$/,
  /^\.github\/workflows\/pr-checks\.yml$/,
  /^\.github\/actions\//,
];

// Inputs of the Linux installer step that PR Checks runs only for them: the
// tar.gz archive, its artifact name and the installer byte census. Every PR
// still builds `electron-builder --linux dir` (config, asar, afterPack, native
// modules, server closure), so `src/` and `public/` are left out on purpose:
// the unpacked build already proves them. The files `server.js` imports
// outside `src/` and `public/` come from PACKAGING_SERVER_INPUTS in decide().
const PACKAGING = [
  /^desktop\/(package(-lock)?\.json|tsconfig[^/]*\.json)$/,
  /^desktop\/(electron|scripts|assets)\//,
  /^(electron-builder\.yml|LICENSE|server\.js)$/,
  /^package(-lock)?\.json$/,
  /^next\.config\.[^/]+$/,
  /^scripts\/next\//,
  /^scripts\/hydrate-next-standalone-multiplayer-server\.mjs$/,
  /^scripts\/mm-data\/sync-browser-config\.mjs$/,
  /^config\/mm-data-assets\.json$/,
  /^scripts\/ci\/budget-(artifacts\.mjs|installer\.py|config\.mjs)$/,
  /^\.github\/actions\/setup-node-and-install\//,
  /^\.github\/workflows\/pr-checks\.yml$/,
];

const E2E = [/^e2e\//, /^playwright\.config\.[^/]+$/];

// These paths have a known role in this repository. For Storybook, code is
// mapped through its import closure and asset rules below. Unrecognized paths
// may introduce build tooling or inputs, so they must not silently skip it.
const STORYBOOK_MAPPED = [
  ...CODE,
  ...E2E,
  /^(docs|openspec|playtest)\//,
  /^[^/]+\.md$/,
];

const COMBAT_SCRIPT = 'scripts/validate-combat-suite.mjs';

/**
 * Closure-gated checks. `entries` returns the files the check starts from;
 * `data` lists files it reads at runtime rather than by import.
 */
export const CLOSURE_GATES = {
  // Schema Bridge: node --test scripts/equipment-catalog/*.test.mjs. The tests
  // load src modules through tsx by 'src/...' path strings, so those strings
  // are entries too.
  equipment: {
    entries(root) {
      const dir = 'scripts/equipment-catalog';
      const scripts = listFiles(root, dir, /\.mjs$/);
      return [...scripts, ...srcPathLiterals(root, scripts)];
    },
    data: [
      /^scripts\/equipment-catalog\//,
      /^scripts\/equipment-availability\//,
      /^public\/data\/(equipment|units)\//,
    ],
  },
  // Validate Combat Suite: the Jest files listed in validate-combat-suite.mjs,
  // the gap printer, and OpenSpec strict validation of the combat change/spec.
  combat: {
    entries(root) {
      const source = fs.readFileSync(path.join(root, COMBAT_SCRIPT), 'utf8');
      const tests = [...source.matchAll(/^\s*'(src\/[^']+)',?$/gm)].map(
        (m) => m[1],
      );
      return [
        COMBAT_SCRIPT,
        'scripts/print-combat-validation-gaps.ts',
        ...tests,
      ];
    },
    data: [
      // combatValidationScope/combatEventCatalog read runner sources by path.
      /^src\/simulation\//,
      /^public\/data\//,
      /^openspec\/(specs|changes)\//,
      /^scripts\/lib\//,
      // The pinned OpenSpec CLI it spawns.
      /^tools\/openspec\//,
    ],
  },
  // Corpus Tests: the whole-catalog Jest suites (Lane B's `corpus` project,
  // config/jest/corpus-suites.js). They replay the committed catalog and the
  // converter/catalog tooling outputs.
  corpus: {
    entries(root) {
      return jestSuites(root).corpusSuites;
    },
    data: [
      /^public\/data\//,
      /^scripts\/megameklab-conversion\//,
      /^scripts\/equipment-catalog\//,
      /^scripts\/validate-bv-[^/]*\.ts$/,
      /^config\/jest\//,
    ],
  },
  // The `roadmap` Jest project: tooling tests that spawn roadmap scripts under
  // scripts/qc against temp copies of openspec/planning/. Listing the spawned
  // scripts as entries lets importClosure pull in their transitive helpers
  // (e.g. preserve-run-logs.mjs, review-identity/*, gm-two-player-campaign-core.cjs)
  // automatically, while unrelated openspec specs/changes and src/ files stay gated off.
  roadmap: {
    entries(root) {
      return [
        ...jestSuites(root).roadmapSuites,
        ...listFiles(root, 'scripts/qc', /^roadmap-.*\.mjs$/),
        'scripts/qc/machine-idle.mjs',
        'scripts/qc/validate-exact-main-regression-ladder.mjs',
        'scripts/qc/run-gm-two-player-campaign.mjs',
        'scripts/qc/validate-qc-registry.mjs',
      ];
    },
    data: [
      /^scripts\/qc\/(?:roadmap-|review-identity\/)/,
      /^openspec\/planning\//,
      /^config\/jest\//,
    ],
  },
  // Miniature model tests: the pr part of the Jest files that read model bytes
  // (they import modelFiles.test-support). Git holds only the two pack
  // manifests, so unit shard 4 fetches the pack and runs that part with the
  // pack required (scripts/ci/miniature-model-tests.mjs). Nightly Validation
  // runs the gallery part, so a change only that part can exercise leaves the
  // gate off.
  miniatures: {
    entries(root) {
      return selectModelFiles(modelTestFiles(root), { part: 'pr' });
    },
    data: [
      // The manifests name every model file; the pin names the pack to fetch.
      /^public\/(miniatures|miniature-mounts)\//,
      /^config\/miniature-packs\.json$/,
      // Builders, recipes and the fetch command. Gallery builders and gallery
      // part tests stay out: the pr part reaches a builder it uses through its
      // imports, which the closure above already holds.
      {
        test: (file) =>
          file.startsWith('scripts/miniatures/') &&
          !file.startsWith('scripts/miniatures/gallery/') &&
          !isGalleryPartFile(file),
      },
      // Mount and disclosure tests load stock unit records by id and resolve
      // their weapons from the equipment catalog files.
      /^public\/data\/(equipment|units)\//,
    ],
  },
  // Build Storybook: every story, the .storybook config, and the CSS and
  // static files it bundles.
  storybook: {
    entries(root) {
      return gitFiles(root, [
        '.storybook/**',
        '*.stories.js',
        '*.stories.jsx',
        '*.stories.mjs',
        '*.stories.ts',
        '*.stories.tsx',
        '*.mdx',
      ]).filter((file) => /\.(ts|tsx|js|jsx|mjs|cjs|mdx)$/.test(file));
    },
    data: [
      /^\.storybook\//,
      /\.stories\.[^/]+$/,
      /\.mdx$/,
      /\.css$/,
      /^(tailwind|postcss)\.config\.[^/]+$/,
      // staticDirs: ['../public']; copying data is part of the build too.
      /^public\//,
      /^config\//,
      // Non-code source assets can also be loaded through URLs or CSS.
      /^src\/(?!.*\.(?:ts|tsx|js|jsx|mjs|cjs)$)/,
    ],
  },
};

const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
  '/index.mjs',
];

const IMPORT_RE =
  /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|jest\.(?:mock|requireActual)\(\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm;

function jestSuites(root) {
  return createRequire(import.meta.url)(
    path.join(root, 'config', 'jest', 'corpus-suites.js'),
  );
}

function listFiles(root, dir, pattern) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs)
    .filter((name) => pattern.test(name))
    .map((name) => `${dir}/${name}`);
}

function gitFiles(root, patterns) {
  return execFileSync('git', ['ls-files', '--', ...patterns], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
}

function srcPathLiterals(root, files) {
  const found = new Set();
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of text.matchAll(/['"](src\/[A-Za-z0-9_./-]+)['"]/g)) {
      const resolved = resolveBase(root, path.join(root, m[1]));
      if (resolved) found.add(toRel(root, resolved));
    }
  }
  return [...found];
}

function toRel(root, abs) {
  return path.relative(root, abs).split(path.sep).join('/');
}

/** Every file an import base could name, in resolution order. */
function importCandidates(base) {
  // The last two: a '.js' specifier that names a TypeScript source.
  const stripped = base.replace(/\.(c|m)?js$/, '');
  return [
    ...RESOLVE_SUFFIXES.map((suffix) => base + suffix),
    stripped + '.ts',
    stripped + '.tsx',
  ];
}

function resolveBase(root, base) {
  return (
    importCandidates(base).find(
      (candidate) =>
        fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
    ) ?? null
  );
}

function importBase(fromFile, root, specifier) {
  if (specifier.startsWith('@/')) {
    return path.join(root, 'src', specifier.slice(2));
  }
  if (specifier.startsWith('.')) {
    return path.resolve(path.dirname(fromFile), specifier);
  }
  return null; // a package: covered by the package-lock.json global rule
}

/**
 * Repo-relative paths of every local file the entries import, transitively.
 * A local import that resolves to nothing (its file deleted in this change)
 * contributes every path it could have named, so the deletion still counts.
 */
export function importClosure(root, entries) {
  const seen = new Set();
  const missing = new Set();
  const stack = entries.map((entry) => path.resolve(root, entry));
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|tsx|js|jsx|mjs|cjs|mdx)$/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(IMPORT_RE)) {
      const specifier = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5];
      const base = importBase(file, root, specifier);
      if (!base) continue;
      const resolved = resolveBase(root, base);
      if (!resolved) {
        for (const candidate of importCandidates(base)) missing.add(candidate);
        continue;
      }
      if (!seen.has(resolved)) stack.push(resolved);
    }
  }
  return new Set([...seen, ...missing].map((file) => toRel(root, file)));
}

// One process decides once, but the tests call decide() many times.
const closureCache = new Map();

// Repo files a closure file names by path in its text, e.g. catalog source
// references ('src/x.ts#L10-L20') that tests read to check line anchors.
const SRC_PATH_RE = /src\/[A-Za-z0-9_.\/-]+?\.(?:tsx?|mjs|cjs|js|json)\b/g;

export function referencedFiles(root, files) {
  const found = new Set();
  for (const file of files) {
    if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file)) continue;
    // Closures also hold candidate paths of deleted imports; nothing to read.
    if (!fs.existsSync(path.join(root, file))) continue;
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of text.matchAll(SRC_PATH_RE)) {
      // Kept even when missing: deleting a cited file breaks its anchor.
      found.add(m[0]);
    }
  }
  return found;
}

function gateClosure(root, name, gate) {
  const key = `${root}|${name}`;
  if (!closureCache.has(key)) {
    const closure = importClosure(root, gate.entries(root));
    for (const file of referencedFiles(root, closure)) closure.add(file);
    // A Jest suite's own snapshot file is an input of that suite.
    for (const file of [...closure]) {
      if (!/\.test\.(ts|tsx|js|jsx)$/.test(file)) continue;
      const dir = path.posix.dirname(file);
      closure.add(`${dir}/__snapshots__/${path.posix.basename(file)}.snap`);
    }
    closureCache.set(key, closure);
  }
  return closureCache.get(key);
}

function allGates(value, reason) {
  return {
    gates: Object.fromEntries(GATES.map((gate) => [gate, value])),
    reason,
  };
}

const matchesAny = (file, rules) => rules.some((rule) => rule.test(file));

// Whether a changed path turns on the code or e2e gate, which the E2E job's
// checkout needs. A flow path outside them would run the data step uncloned.
export const opensE2eCheckout = (file) =>
  matchesAny(file, CODE) || matchesAny(file, E2E);

// Files server.js imports outside src/ and public/ (hydrate copies them into
// the packed server). Walking that closure on every PR would add seconds to
// Detect Changes, so Detect reads a committed list and ci-changes.test.mjs
// fails when the list no longer matches the real closure.
export const PACKAGING_SERVER_INPUTS =
  'scripts/ci/packaging-server-inputs.json';
export const REGENERATE_PACKAGING_SERVER_INPUTS =
  'node scripts/ci/ci-changes.mjs --write-packaging-server-inputs';

export function packagingServerInputs(root) {
  return [...importClosure(root, ['server.js'])]
    .filter((file) => !/^(src|public)\//.test(file))
    .sort();
}

/** A message naming the drift between `committed` and the real list, or null. */
export function packagingServerInputsDrift(root, committed) {
  const actual = packagingServerInputs(root);
  const missing = actual.filter((file) => !committed.includes(file));
  const extra = committed.filter((file) => !actual.includes(file));
  if (missing.length === 0 && extra.length === 0) return null;
  return (
    `${PACKAGING_SERVER_INPUTS} does not match the server.js import closure ` +
    `(missing: ${missing.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}). ` +
    `Regenerate with ${REGENERATE_PACKAGING_SERVER_INPUTS}`
  );
}

function readPackagingServerInputs(root) {
  return new Set(
    JSON.parse(
      fs.readFileSync(path.join(root, PACKAGING_SERVER_INPUTS), 'utf8'),
    ),
  );
}

/** Gate decisions for a list of changed repo-relative paths. */
export function decide(root, changed) {
  const compilers = changed.some((file) => matchesAny(file, COMPILERS));
  const global = changed.filter((file) => matchesAny(file, GLOBAL));
  if (global.length > 0) {
    const all = allGates(
      true,
      `global input changed: ${global.slice(0, 5).join(', ')}`,
    );
    all.gates.compilers = compilers;
    return all;
  }
  const code = changed.some((file) => matchesAny(file, CODE));
  const serverInputs = readPackagingServerInputs(root);
  const gates = {
    code,
    compilers,
    desktop: code && changed.some((file) => matchesAny(file, DESKTOP)),
    e2e: changed.some((file) => matchesAny(file, E2E)),
    packaging: changed.some(
      (file) => matchesAny(file, PACKAGING) || serverInputs.has(file),
    ),
  };
  for (const [name, gate] of Object.entries(CLOSURE_GATES)) {
    // Runtime data rules apply whether or not code changed (an OpenSpec-only
    // change to the combat spec still runs Validate Combat Suite).
    const closure = gateClosure(root, name, gate);
    gates[name] = changed.some(
      (file) => closure.has(file) || matchesAny(file, gate.data),
    );
  }
  gates.storybook ||= changed.some(
    (file) => !matchesAny(file, STORYBOOK_MAPPED),
  );
  return { gates, reason: `${changed.length} changed file(s)` };
}

function changedFiles(root, base, head) {
  return execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', base, head],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
    .split('\n')
    .filter(Boolean);
}

export function detect(root, env, base = 'HEAD^1', head = 'HEAD') {
  if (env.GITHUB_EVENT_NAME && env.GITHUB_EVENT_NAME !== 'pull_request') {
    return allGates(true, `event ${env.GITHUB_EVENT_NAME} checks everything`);
  }
  let changed;
  try {
    changed = changedFiles(root, base, head);
  } catch (error) {
    return allGates(true, `diff failed, failing open: ${error.message}`);
  }
  try {
    return decide(root, changed);
  } catch (error) {
    return allGates(true, `detection failed, failing open: ${error.message}`);
  }
}

// The merge ref's first parent is the PR base. Depth 2 supplies both ends
// and their merge base, so base...head needs no unbounded history fetch.
// Env-gated tooling specs have no tests in the PR census, so the planner
// would throw on them. Nightly-only specs never run on PRs; they come back in
// `nightly` so the log can ask for a branch Nightly (§69).
export function dataSpecsForDiff(root, base = 'HEAD^1', head = 'HEAD') {
  const range = `${base}...${head}`;
  const files = changedUnitFiles(range, { repo: root });
  const { specs } = refsForFiles(root, files, {
    range,
    exclude: [
      ...CI_SUITES.flatMap(({ files }) => files.map((file) => `e2e/${file}`)),
      ...ENV_GATED_TOOLING,
    ],
  });
  if (!specs.length) return { specs, nightly: [] };
  const map = JSON.parse(
    execFileSync('git', ['show', `${head}:${SHARED_FLOWS}`], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    }),
  );
  const nightlyOnly = nightlyOnlySpecs(map);
  return {
    specs: specs.filter((spec) => !nightlyOnly.has(spec)),
    nightly: specs.filter((spec) => nightlyOnly.has(spec)),
  };
}

// The flow-keyed trigger: changed paths to PR-tier flows in the shared-flow
// map, flows to specs. A map change reads the base map too (see the selector).
export function flowSpecsForDiff(root, base = 'HEAD^1', head = 'HEAD') {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
  const map = (rev) => JSON.parse(git('show', `${rev}:${SHARED_FLOWS}`));
  const changed = changedFiles(root, base, head);
  return {
    ...flowSpecsForChanges(map(head), changed, map(base)),
    nightly: nightlyFlowHits(map(head), changed),
  };
}

if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === '--write-packaging-server-inputs'
) {
  const root = process.cwd();
  fs.writeFileSync(
    path.join(root, PACKAGING_SERVER_INPUTS),
    `${JSON.stringify(packagingServerInputs(root), null, 2)}\n`,
  );
  console.log(`ci-changes: wrote ${PACKAGING_SERVER_INPUTS}`);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const [base, head] = process.argv.slice(2);
  const { gates, reason } = detect(root, process.env, base, head);
  // Selection errors fail Detect Changes: a broken lookup must not report
  // a successful empty selection. Existing path-gate failure policy is unchanged.
  // The data suite runs both triggers' specs; the fixed PR suites keep theirs.
  const pr = process.env.GITHUB_EVENT_NAME === 'pull_request';
  const flows = pr
    ? flowSpecsForDiff(root, base, head)
    : { flows: [], specs: [], dropped: [], nightly: [] };
  const fixed = new Set(
    CI_SUITES.flatMap(({ files }) => files.map((file) => `e2e/${file}`)),
  );
  const data = pr
    ? dataSpecsForDiff(root, base, head)
    : { specs: [], nightly: [] };
  const dataSpecs = [...new Set([...data.specs, ...flows.specs])]
    .filter((spec) => !fixed.has(spec))
    .sort();
  const lines = GATES.map(
    (gate) => `${gate}=${gates[gate] ? 'true' : 'false'}`,
  );
  lines.push(`data-specs=${JSON.stringify(dataSpecs)}`);
  console.log(`ci-changes: ${reason}`);
  for (const line of lines) console.log(`  ${line}`);
  for (const { id, file } of flows.flows)
    console.log(`  flow ${id} selected by ${file}`);
  for (const spec of flows.dropped)
    console.log(`  ${spec}: this map change takes it off PR selection`);
  // An annotation, so the PR checks page shows it, not only this job's log.
  for (const { id, file } of flows.nightly)
    console.log(
      `::warning title=Branch Nightly required::nightly flow ${id} hit by ${file}: dispatch a branch Nightly before merge`,
    );
  if (data.nightly.length)
    console.log(
      `::warning title=Branch Nightly required::changed unit data is named by nightly-only specs ${data.nightly.join(', ')}: dispatch a branch Nightly before merge`,
    );
  // Always on PR runs, selected or not: a green or skipped data step does not
  // mean no spec depends on this data (family/glob selection is not seen).
  if (process.env.GITHUB_EVENT_NAME === 'pull_request') console.log(LIMIT);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  }
}
