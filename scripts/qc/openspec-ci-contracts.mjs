/**
 * Declarative CI-quality contracts consumed by
 * `scripts/qc/validate-openspec-ci-quality.mjs`.
 *
 * Workflow contracts live here:
 *
 * - `requiredWorkflowTokens` — tokens that must appear ANYWHERE in the
 *   pull-request workflow. Cheap, but satisfied by a substring in any
 *   job or comment.
 * - `requiredWorkflowJobContracts` — executable fields required inside ONE
 *   named parsed YAML job. A gate that names the job it belongs to cannot be
 *   satisfied by the same command existing in a different lane (or in a
 *   comment), which is the failure mode the loose form allows.
 * - `requiredStaticChecks` — entries of the static check list
 *   (scripts/ci/static-checks.mjs) and the one step that runs the list.
 */
import { loadBudgets } from '../ci/budget-config.mjs';
import { CI_SUITES } from '../playwright/ci-e2e-plan.mjs';

const prShards = [1, 2, 3, 4, 5, 6, 7, 8];
const prShard = '${{ matrix.shard }}/' + prShards.length;
const gates = CI_SUITES.find(({ name }) => name === 'gates');

const budgets = loadBudgets(
  new URL('../../config/ci/budgets.json', import.meta.url),
);

// Live branch protection requires only the aggregator; it needs every
// fan-out job, Build Test included (CI-SPEED slice 5).
export const requiredProtectedContexts = ['Lint and Test'];

// CI-SPEED round 2 folded Schema Bridge into static-checks, the corpus
// suites and Validate Combat Suite into catalog-and-model-tests, and Build and
// Linux Pack into simulation-checks; the token contracts below still pin
// each of those gates.
export const requiredAggregatorNeeds = [
  'detect-changes',
  'static-checks',
  'engine-tests',
  'play-tests',
  'server-tests',
  'web-tests',
  'catalog-and-model-tests',
  'simulation-checks',
  'web-build',
  'build-test',
  'build-test-mac-retry',
  'e2e',
];

export const requiredStaticChecks = {
  id: 'required-static-checks',
  jobId: 'static-checks',
  run: 'node scripts/ci/static-checks.mjs',
  gatesEnv: '${{ toJSON(steps.changes.outputs) }}',
  // Exact entries of STATIC_CHECKS: a check without `gates` must have none.
  checks: [
    { name: 'Lint', run: ['npm run lint'] },
    { name: 'Format Check', run: ['npm run format:check'] },
    { name: 'Type Check', run: ['npx next typegen', 'npm run typecheck'] },
    {
      name: 'Audit Math.random() in combat pipeline',
      run: ['node scripts/qc/audit-combat-determinism.mjs'],
    },
    {
      name: 'Check jest-dom skip list safety',
      run: ['node scripts/jest/jest-dom-usage.js --check'],
    },
    {
      name: 'Validate OpenSpec specs (strict)',
      run: ['npm run openspec:validate'],
    },
    {
      name: 'Validate OpenSpec delta headers and regression tests',
      run: [
        'node --test scripts/qc/openspec-delta-headers.test.mjs',
        'npm run qc:openspec-ci:validate',
      ],
    },
    {
      name: 'Verify generated Zod matches JSON Schema',
      run: ['npm run schema:gen-check'],
      gates: ['code'],
    },
    {
      name: 'Validate full corpus (all 6 shapes, strict)',
      run: ['npm run units:validate'],
      gates: ['code'],
    },
    {
      // Includes the resolution snapshot, additive-only and category guards
      // of the equipment catalog (#2580).
      name: 'Test equipment catalog generator and resolution guards',
      run: ['node --test scripts/equipment-catalog/*.test.mjs'],
      gates: ['code', 'equipment'],
    },
    {
      name: 'Validate BV Parity',
      run: ['npm run validate:bv'],
      gates: ['code'],
    },
  ],
};

export const requiredWorkflowTokens = [
  {
    id: 'openspec-targets-main-prs',
    tokens: ['pull_request:', 'branches:', '- main'],
  },
  {
    id: 'combat-gate-runs',
    tokens: ['name: Validate Combat Suite', 'run: npm run validate:combat'],
  },
  {
    // The slow combat proofs: nothing else runs 100 games, holds the time
    // budgets or enforces the coverage floors.
    id: 'simulation-checks-keep-their-proofs',
    tokens: [
      'name: Run 100-game statistical combat proofs',
      "SIMULATION_COUNT: '100'",
      "SIMULATION_PERF_ASSERTIONS: 'true'",
      'name: Enforce combat/simulation coverage floors',
      'validate-combat-simulation-coverage.mjs',
    ],
  },
  {
    id: 'browser-smoke-runs-playwright',
    tokens: [
      'name: Run customizer library and tactical-map visual smoke',
      'node scripts/playwright/run-ci-e2e.mjs test e2e/customizer-library-open.spec.ts e2e/tactical-map-visual-smoke.spec.ts --project=chromium',
      // The screenshot upload ignores a missing match, so a renamed spec or
      // output folder would empty the artifact silently.
      'name: library-open-screenshots-${{ matrix.shard }}',
      'path: test-results/library-smoke/customizer-library-open-*/**/*.png',
    ],
  },
  {
    id: 'desktop-build-required-platforms',
    tokens: [
      'name: Build Test / ${{ matrix.platform }}',
      'platform: win',
      'platform: mac',
      'name: Build unpacked Linux application',
      'npx electron-builder --linux dir --publish never',
      'name: Build complete Linux installer and unpacked application',
      'npx electron-builder --linux tar.gz --publish never',
      'name: Restore native module cache',
      'path: desktop/.electron-native-cache',
    ],
  },
];

/**
 * The per-PR browser gates (add-customizer-pr-regression-gate, and the seam
 * trust anchors of add-seam-trust-anchor-journeys) run in the `e2e` job, a
 * fixed shard matrix. Every token is scoped to that job block, so the
 * contract pins the gate itself, not the workflow's vocabulary:
 *
 * - each shard fetches the record-sheet assets in ITS OWN checkout and
 *   validates them strictly before building, so a missing template fails
 *   instead of degrading to the CDN fallback;
 * - each shard builds the E2E-mode production app and serves it from
 *   `.next/standalone/server.js`;
 * - the exact gate invocation through the repo runner wrapper, in
 *   every shard of the fixed matrix, so no pack and no shard can be dropped;
 *   `--retries=0`, so a flaky regression is never retried to green;
 *   `--trace=retain-on-failure`, because the config's
 *   `trace: 'on-first-retry'` produces nothing at zero retries.
 */
const E2E_CHANGE_GATE_IF =
  "steps.changes.outputs.code == 'true' || steps.changes.outputs.e2e == 'true'";
const E2E_DATA_IF =
  "${{ !cancelled() && steps.changes.outputs.data-specs != '' && steps.changes.outputs.data-specs != '[]' }}";

export const requiredWorkflowJobContracts = [
  {
    id: 'customizer-regressions-gate',
    jobId: 'e2e',
    jobName: `E2E (${prShard})`,
    // No needs: the shards start at once and detect the changes themselves.
    requiredNeeds: [],
    // Drafts hold the shards; the aggregator accepts that skip only while
    // Detect Changes reports the run's PR as a draft.
    jobIf:
      "needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
    timeoutMinutes: budgets.timeouts.e2e.minutes,
    matrixShards: prShards,
    skipIf:
      "steps.changes.outputs.code != 'true' && steps.changes.outputs.e2e != 'true'",
    changeGateIf: E2E_CHANGE_GATE_IF,
    // cancelled() too: a job cut off at its timeout after a failed step must still upload the
    // trace and screenshot (failure() is false under cancellation; main-push 44249913235).
    uploadFailureIf: `(failure() || cancelled()) && (${E2E_CHANGE_GATE_IF})`,
    // The gate writes its own report folder (the library-smoke suite writes
    // its own after it), and the failure upload must carry both.
    uploadPaths: [
      'test-results',
      'playwright-report',
      'playwright-report-gates',
      'playwright-report-library-smoke',
      'playwright-report-data',
    ],
    extraStepIfs: {
      // These come before the gates exist, so they always run.
      'Checkout code': undefined,
      'Setup Node + caches + install deps': undefined,
      'Detect changes': undefined,
      'Upload E2E durations and test census': `always() && (${E2E_CHANGE_GATE_IF})`,
      'Run customizer library and tactical-map visual smoke': `\${{ !cancelled() && (${E2E_CHANGE_GATE_IF}) }}`,
      'Start data- and flow-keyed regression specs': E2E_DATA_IF,
      'Run data- and flow-keyed regression specs': E2E_DATA_IF,
      'Upload library-open screenshots': `always() && (${E2E_CHANGE_GATE_IF})`,
      'Report E2E retry-passes': `\${{ !cancelled() && (${E2E_CHANGE_GATE_IF}) }}`,
    },
    setupAction: {
      uses: './.github/actions/setup-node-and-install',
      with: { 'fetch-assets': 'true' },
    },
    requiredRuns: [
      {
        // Every gate below reads this step's outputs. Under another id they
        // would all be empty and the shard would pass without a browser.
        id: 'detect-changes',
        run: 'node scripts/ci/ci-changes.mjs --no-annotations',
        stepId: 'changes',
        if: undefined,
      },
      {
        id: 'strict-record-sheet-assets',
        run: 'npm run validate:assets:strict',
      },
      {
        // Started in the background so the browser restore overlaps it; the
        // wait step below fails the job with the build's exit code.
        id: 'production-build',
        run: '(set +e; npm run build; echo "$?" > "$RUNNER_TEMP/e2e-build.code"; mv "$RUNNER_TEMP/e2e-build.code" "$RUNNER_TEMP/e2e-build.exit") > "$RUNNER_TEMP/e2e-build.log" 2>&1 < /dev/null &',
        env: {
          NEXT_PUBLIC_E2E_MODE: 'true',
          NEXT_PUBLIC_E2E_TEST: 'true',
        },
      },
      {
        id: 'production-build-wait',
        run: 'for _ in $(seq 540); do [ -f "$RUNNER_TEMP/e2e-build.exit" ] && break; sleep 1; done; cat "$RUNNER_TEMP/e2e-build.log"; if [ ! -f "$RUNNER_TEMP/e2e-build.exit" ]; then echo "::error::production build did not finish within 9 minutes"; pkill -f \'next build\' || true; exit 1; fi; exit "$(cat "$RUNNER_TEMP/e2e-build.exit")"',
        timeoutMinutes: 10,
      },
      {
        id: 'browser-gates-playwright',
        run: [
          'node scripts/playwright/run-ci-e2e.mjs test',
          ...gates.files.map((file) => `e2e/${file}`),
          '--project=chromium',
          ...gates.options,
          `--workers=${gates.workers}`,
          `--shard=${prShard}`,
          '--output=test-results/gates',
        ].join(' '),
        env: {
          MEKSTATION_E2E_SERVER_COMMAND: 'node .next/standalone/server.js',
          HOSTNAME: '127.0.0.1',
          PLAYWRIGHT_HTML_OUTPUT_DIR: 'playwright-report-gates',
        },
      },
    ],
  },
];

export const requiredPackageScripts = [
  {
    id: 'qc:openspec-ci:validate',
    tokens: ['validate-openspec-ci-quality.mjs'],
  },
  {
    id: 'verify:qc',
    tokens: [
      'qc:openspec-ci:validate',
      'qc:agent-invariants',
      'qc:boundaries',
      'qc:domain-ownership',
      'qc:campaign-event-scope:validate',
      'audit-combat-determinism.mjs',
    ],
  },
  {
    id: 'openspec:validate',
    tokens: ['node tools/openspec/run.mjs 1.5.0 validate --all --strict'],
  },
  {
    id: 'verify:rules',
    tokens: ['npm run validate:combat', 'npm run openspec:validate'],
  },
];
