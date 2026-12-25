import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import {
  MessageChannel,
  receiveMessageOnPort,
  Worker,
  type MessagePort,
} from 'worker_threads';

const repoRoot = process.cwd();
const NODE = process.execPath;
const validatorPath = path.resolve(
  repoRoot,
  'scripts/qc/validate-ci-workflow.mjs',
);
const workflowPath = path.resolve(repoRoot, '.github/workflows/pr-checks.yml');
const e2eTimeoutMinutes = 25;

/**
 * The per-PR browser gates live in the `e2e` shard matrix: each shard
 * validates the record-sheet assets, builds the E2E-mode production app and
 * runs the exact gate invocation below against it. The validator scopes the
 * contract to that job, so the mutations below move / weaken it and prove it
 * still fails.
 */
const GATE_JOB = 'e2e';
const CHANGE_GATE_IF =
  "steps.changes.outputs.code == 'true' || steps.changes.outputs.e2e == 'true'";
// Drafts hold the shards until the PR is ready (Lint and Test accepts it), and
// TESTS_ON in ci-changes.mjs turns every test job on or off (#3753).
const DRAFT_HOLD_IF =
  "needs.detect-changes.outputs.browser == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'";
const GATE_COMMAND =
  'run: node scripts/playwright/run-ci-e2e.mjs test ' +
  'e2e/active-session-recovery.spec.ts ' +
  'e2e/seam-roster-materialization-handoff.spec.ts ' +
  'e2e/seam-fresh-construction-no-instant-defeat.spec.ts ' +
  'e2e/customizer-equipment-catalog.spec.ts ' +
  'e2e/customizer-record-sheet-rendering.spec.ts ' +
  'e2e/customizer-edit-recovery.spec.ts ' +
  'e2e/customizer-mech-crew-roster.spec.ts ' +
  'e2e/gm-campaign-ledger-control-plane.spec.ts ' +
  '--project=chromium --retries=0 --trace=retain-on-failure ' +
  '--workers=1 --shard=${{ matrix.shard }}/2 --output=test-results/gates';

interface ValidatorManifest {
  status: string;
  errors: Array<{
    code: string;
    id?: string;
    jobId?: string;
    missing?: string[];
  }>;
  workflowJobContracts: Array<{ id: string; jobId: string; present: boolean }>;
  aggregatorNeeds: { expected: string[]; actual: string[] };
}

function readWorkflow(): string {
  return fs.readFileSync(workflowPath, 'utf-8');
}

/** Rewrite only one job block: from its key to the next top-level job key. */
function mutateJob(
  workflow: string,
  jobId: string,
  mutate: (block: string) => string,
): string {
  const start = workflow.indexOf(`\n  ${jobId}:\n`);
  expect(start).toBeGreaterThan(-1);
  const next = /\n {2}[a-z0-9-]+:\n/g;
  next.lastIndex = start + 1;
  const match = next.exec(workflow);
  const end = match ? match.index : workflow.length;
  expect(end).toBeGreaterThan(start);
  const block = workflow.slice(start, end);
  const mutated = mutate(block);
  expect(mutated).not.toBe(block);
  return workflow.slice(0, start) + mutated + workflow.slice(end);
}

/** Rewrite only the gates step: the data specs above it use the same server. */
function mutateGateStep(block: string, mutate: (step: string) => string) {
  const at = block.indexOf('      - name: Run seam anchor');
  expect(at).toBeGreaterThan(-1);
  return block.slice(0, at) + mutate(block.slice(at));
}

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeText(filePath: string, value: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, value);
}

function writeJson(filePath: string, value: unknown): void {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function runValidator(
  args: string[] = [],
  env: Partial<NodeJS.ProcessEnv> = {},
) {
  return spawnSync(NODE, [validatorPath, ...args], {
    cwd: repoRoot,
    encoding: 'utf-8',
    env: { ...process.env, ...env },
  });
}

/**
 * The validator in one worker thread, asked once per mutated workflow. Jest
 * cannot load an ES module, and a new process for each case took most of this
 * file's time. The tests above the browser gates run the command itself.
 */
const SERVE = `
  const { workerData } = require('node:worker_threads');
  const { answers, busy, module, packageJson } = workerData;
  import(module).then(({ checkCiWorkflow }) => {
    answers.on('message', (workflow) => {
      let reply;
      try {
        reply = { manifest: checkCiWorkflow(workflow, packageJson) };
      } catch (error) {
        reply = { failure: String(error?.stack ?? error) };
      }
      answers.postMessage(reply);
      Atomics.store(busy, 0, 0);
      Atomics.notify(busy, 0);
    });
  });
`;

function startValidator() {
  const busy = new Int32Array(new SharedArrayBuffer(4));
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(SERVE, {
    eval: true,
    workerData: {
      answers: port2,
      busy,
      module: pathToFileURL(validatorPath).href,
      packageJson: JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'),
      ),
    },
    transferList: [port2],
  });
  return { busy, port: port1 as MessagePort, worker };
}

describe('required CI jobs and checks', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = makeTempDir('mekstation-ci-workflow-');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  it('validates the current PR workflow, required check, and package wiring', () => {
    const result = runValidator();

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('workflowContracts=5/5');
    expect(result.stdout).toContain('protectedContexts=1');
    expect(result.stdout).toContain('errors=0');
    expect(result.stderr).toBe('');
  });

  it('rejects an aggregator job that no longer reports the required check', () => {
    const workflow = fs
      .readFileSync(
        path.join(repoRoot, '.github', 'workflows', 'pr-checks.yml'),
        'utf-8',
      )
      .replace(/^( {4}name: .*)'Lint and Test'/m, "$1'Lint and Docs'");
    const workflowPath = path.join(tempDir, 'pr-checks.yml');
    writeText(workflowPath, workflow);

    const result = runValidator(['--json'], {
      MEKSTATION_PR_WORKFLOW_PATH: workflowPath,
    });

    expect(result.status).toBe(1);
    const manifest = JSON.parse(result.stdout) as {
      errors: Array<{ code: string; context?: string }>;
    };
    expect(manifest.errors).toEqual([
      expect.objectContaining({
        code: 'protected-context-missing',
        context: 'Lint and Test',
      }),
    ]);
  });

  it('rejects package wiring that omits the CI workflow check from verify:qc', () => {
    const packageJson = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'),
    );
    packageJson.scripts['verify:qc'] = packageJson.scripts['verify:qc'].replace(
      'npm run qc:ci-workflow && ',
      '',
    );
    const packageJsonPath = path.join(tempDir, 'package.json');
    writeJson(packageJsonPath, packageJson);

    const result = runValidator(['--json'], {
      MEKSTATION_PACKAGE_JSON_PATH: packageJsonPath,
    });

    expect(result.status).toBe(1);
    const manifest = JSON.parse(result.stdout) as {
      errors: Array<{ code: string; scriptId?: string; token?: string }>;
    };
    expect(manifest.errors).toContainEqual(
      expect.objectContaining({
        code: 'package-script-token-missing',
        scriptId: 'verify:qc',
        token: 'qc:ci-workflow',
      }),
    );
  });

  describe('per-PR browser regression gates', () => {
    let validator: ReturnType<typeof startValidator>;

    beforeAll(() => {
      validator = startValidator();
    });

    afterAll(async () => {
      validator.port.close();
      await validator.worker.terminate();
    });

    function runWithWorkflow(workflow: string): ValidatorManifest {
      const { busy, port } = validator;
      Atomics.store(busy, 0, 1);
      port.postMessage(workflow);
      Atomics.wait(busy, 0, 1, 20_000);
      const reply = receiveMessageOnPort(port)?.message as
        | { manifest?: ValidatorManifest; failure?: string }
        | undefined;
      if (!reply?.manifest)
        throw new Error(reply?.failure ?? 'The validator gave no answer');
      return reply.manifest;
    }

    it('accepts the committed workflow', () => {
      expect(runWithWorkflow(readWorkflow())).toMatchObject({
        status: 'pass',
        errors: [],
      });
    });

    function expectJobError(
      manifest: ValidatorManifest,
      code: string,
      jobId: string,
    ): void {
      expect(manifest.status).toBe('fail');
      expect(manifest.errors).toContainEqual(
        expect.objectContaining({ code, jobId }),
      );
    }

    it('rejects the gate command when it only exists outside the gate job', () => {
      const relocated = mutateJob(readWorkflow(), GATE_JOB, (block) =>
        block.replace(
          GATE_COMMAND,
          'run: echo "browser gates ran somewhere else"',
        ),
      ).concat(`\n# ${GATE_COMMAND}\n`);

      // The exact command is still a substring of the workflow: only its
      // job scope changed.
      expect(relocated).toContain(GATE_COMMAND);

      const manifest = runWithWorkflow(relocated);

      expect(manifest.status).toBe('fail');
      expect(manifest.errors).toContainEqual(
        expect.objectContaining({
          code: 'workflow-job-token-missing',
          id: 'customizer-regressions-gate',
          jobId: GATE_JOB,
          missing: [GATE_COMMAND],
        }),
      );
    });

    it('rejects an in-job comment or echo that only mentions the gate command', () => {
      const commented = mutateJob(readWorkflow(), GATE_JOB, (block) =>
        block
          .replace(GATE_COMMAND, 'run: echo "browser gates moved to a comment"')
          .concat('      # ' + GATE_COMMAND + String.fromCharCode(10)),
      );
      const manifest = runWithWorkflow(commented);
      expect(manifest.errors).toContainEqual(
        expect.objectContaining({
          code: 'workflow-job-token-missing',
          jobId: GATE_JOB,
          missing: [GATE_COMMAND],
        }),
      );
    });

    it('rejects a gate step disabled with if false', () => {
      const disabled = mutateJob(readWorkflow(), GATE_JOB, (block) =>
        block.replace(
          '      - name: Run seam anchor, customizer and GM ledger regression gates' +
            String.fromCharCode(10) +
            '        if: ' +
            CHANGE_GATE_IF,
          '      - name: Run seam anchor, customizer and GM ledger regression gates' +
            String.fromCharCode(10) +
            '        if: false',
        ),
      );
      expectJobError(
        runWithWorkflow(disabled),
        'workflow-job-condition-invalid',
        GATE_JOB,
      );
    });

    it('rejects a gate step that continues on error', () => {
      const nonBlocking = mutateJob(readWorkflow(), GATE_JOB, (block) =>
        block.replace(
          '        ' + GATE_COMMAND,
          '        continue-on-error: true' +
            String.fromCharCode(10) +
            '        ' +
            GATE_COMMAND,
        ),
      );
      expectJobError(
        runWithWorkflow(nonBlocking),
        'workflow-job-condition-invalid',
        GATE_JOB,
      );
    });

    it.each([
      [
        'name: library-open-screenshots-${{ matrix.shard }}',
        'name: library-open-screenshots',
      ],
      [
        'path: test-results/library-smoke/customizer-library-open-*/**/*.png',
        'path: test-results/library/customizer-library-open-*/**/*.png',
      ],
    ])(
      'rejects a library-open screenshot upload without %s',
      (token, weakened) => {
        const manifest = runWithWorkflow(
          readWorkflow().replace(token, weakened),
        );
        expect(manifest.errors).toContainEqual(
          expect.objectContaining({
            code: 'workflow-token-missing',
            id: 'browser-smoke-runs-playwright',
            missing: [token],
          }),
        );
      },
    );

    it.each([
      [
        'NEXT_PUBLIC_E2E_TEST env',
        GATE_JOB,
        (block: string) =>
          block.replace(
            "          NEXT_PUBLIC_E2E_TEST: 'true'",
            "          NEXT_PUBLIC_E2E_TEST: 'false'",
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'measured gate timeout shortened',
        GATE_JOB,
        (block: string) =>
          block.replace(
            `    timeout-minutes: ${e2eTimeoutMinutes}`,
            `    timeout-minutes: ${e2eTimeoutMinutes - 1}`,
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'measured gate timeout widened',
        GATE_JOB,
        (block: string) =>
          block.replace(
            `    timeout-minutes: ${e2eTimeoutMinutes}`,
            `    timeout-minutes: ${e2eTimeoutMinutes + 1}`,
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'gate job name',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '    name: E2E (${{ matrix.shard }}/2)',
            '    name: E2E Gate (${{ matrix.shard }}/2)',
          ),
        'workflow-job-token-missing',
      ],
      [
        // Without its id every gate is empty and the shard skips its browser.
        'change detection id',
        GATE_JOB,
        (block: string) => block.replace('        id: changes\n', ''),
        'workflow-job-condition-invalid',
      ],
      [
        'change detection command',
        GATE_JOB,
        (block: string) =>
          block.replace('run: node scripts/ci/ci-changes.mjs', 'run: echo'),
        'workflow-job-token-missing',
      ],
      [
        'skip condition',
        GATE_JOB,
        (block: string) =>
          block.replace(
            "        if: steps.changes.outputs.code != 'true' && steps.changes.outputs.e2e != 'true'",
            '        if: false',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'upload failure condition',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        if: (failure() || cancelled()) && (' +
              CHANGE_GATE_IF +
              ')',
            '        if: failure()',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'upload skipped when the job is cancelled',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        if: (failure() || cancelled()) && (' +
              CHANGE_GATE_IF +
              ')',
            '        if: failure() && (' + CHANGE_GATE_IF + ')',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'setup action identity',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        uses: ./.github/actions/setup-node-and-install',
            '        uses: actions/setup-node@v6',
          ),
        'workflow-job-token-missing',
      ],
      [
        'cache condition',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '      - name: Cache Playwright chromium browser\n        if: ' +
              CHANGE_GATE_IF,
            '      - name: Cache Playwright chromium browser\n        if: always()',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'system deps back to raw install-deps',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        uses: ./.github/actions/playwright-system-deps',
            '        run: npx playwright install-deps chromium',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'system deps cached-action condition',
        GATE_JOB,
        (block: string) =>
          block.replace(
            /(Install Playwright system dependencies \(browser cached\)\n {8})if: [^\n]*/,
            '$1if: always()',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'smoke suite condition',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        if: ${{ !cancelled() && (' + CHANGE_GATE_IF + ') }}',
            '        if: always()',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'shard matrix',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        shard: [1, 2]',
            '        shard: [1, 2, 3, 4, 5, 6, 7]',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'shard matrix exclusion',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        shard: [1, 2]',
            '        shard: [1, 2]\n        exclude:\n          - shard: 2',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        'required in-job step order',
        GATE_JOB,
        (block: string) =>
          block.replace(
            /(\n      - name: Validate record-sheet assets[\s\S]*?\n        run: npm run validate:assets:strict\n)(\n(?:      #[^\n]*\n)*      - name: Build production app[\s\S]*?\n        run: \(set \+e; npm run build;[^\n]*\n)/,
            '$2$1',
          ),
        'workflow-job-condition-invalid',
      ],
      [
        // The build runs in the background; without the wait step a failed
        // build would surface only as a server that never starts.
        'background build wait dropped',
        GATE_JOB,
        (block: string) =>
          block.replace(
            /\n      - name: Wait for production build\n[\s\S]*?\n        run: for _ in \$\(seq 540\)[^\n]*\n/,
            '\n',
          ),
        'workflow-job-token-missing',
      ],
      [
        // Without the in-script bound a hung build prints no log when the
        // step timeout kills the wait, and keeps running under later steps.
        'background build wait unbounded',
        GATE_JOB,
        (block: string) =>
          block.replace(
            /(\n      - name: Wait for production build\n[\s\S]*?\n        run: )[^\n]*\n/,
            '$1while [ ! -f "$RUNNER_TEMP/e2e-build.exit" ]; do sleep 1; done; cat "$RUNNER_TEMP/e2e-build.log"; exit "$(cat "$RUNNER_TEMP/e2e-build.exit")"\n',
          ),
        'workflow-job-token-missing',
      ],
      [
        // Under the 9-minute in-script bound the step timeout would kill the
        // wait first: no build log, and the build keeps running.
        'background build wait step timeout',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        timeout-minutes: 10\n        run: for _ in',
            '        timeout-minutes: 5\n        run: for _ in',
          ),
        'workflow-job-condition-invalid',
      ],
    ] as const)(
      'rejects the individually weakened %s contract',
      (_label, jobId, mutate, expectedCode) => {
        const manifest = runWithWorkflow(
          mutateJob(readWorkflow(), jobId, mutate),
        );
        expectJobError(manifest, expectedCode, jobId);
      },
    );

    it.each([
      [
        'disabled gate job',
        GATE_JOB,
        (block: string) =>
          block.replace('    if: ' + DRAFT_HOLD_IF, '    if: false'),
      ],
      [
        'dropped draft hold',
        GATE_JOB,
        (block: string) => block.replace('    if: ' + DRAFT_HOLD_IF + '\n', ''),
      ],
      [
        'widened draft hold',
        GATE_JOB,
        (block: string) =>
          block.replace('    if: ' + DRAFT_HOLD_IF, '    if: always()'),
      ],
      [
        'ignored job failure expression',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '    name: E2E (${{ matrix.shard }}/2)',
            '    continue-on-error: ${{ true }}\n    name: E2E (${{ matrix.shard }}/2)',
          ),
      ],
      [
        'ignored step failure string',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        ' + GATE_COMMAND,
            "        continue-on-error: 'true'\n        " + GATE_COMMAND,
          ),
      ],
      [
        'ignored step failure expression',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '        ' + GATE_COMMAND,
            '        continue-on-error: ${{ true }}\n        ' + GATE_COMMAND,
          ),
      ],
      [
        'disabled setup with misleading gate terms',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '      - name: Setup Node + caches + install deps\n',
            '      - name: Setup Node + caches + install deps\n        if: false && (' +
              CHANGE_GATE_IF +
              ')\n',
          ),
      ],
      [
        'unnamed unguarded step',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '    steps:',
            '    steps:\n      - run: echo unexpected',
          ),
      ],
      [
        'production hooks removed',
        GATE_JOB,
        (block: string) =>
          block.replace(
            "NEXT_PUBLIC_E2E_MODE: 'true'",
            "NEXT_PUBLIC_E2E_MODE: 'false'",
          ),
      ],
      [
        'development server substituted',
        GATE_JOB,
        (block: string) =>
          mutateGateStep(block, (step) =>
            step.replace('node .next/standalone/server.js', 'node server.js'),
          ),
      ],
      [
        'invalid standalone hostname',
        GATE_JOB,
        (block: string) =>
          mutateGateStep(block, (step) =>
            step.replace("HOSTNAME: '127.0.0.1'", "HOSTNAME: 'localhost'"),
          ),
      ],
      [
        // The library-smoke suite runs next and writes its own report folder.
        'gate report written to the shared report folder',
        GATE_JOB,
        (block: string) =>
          block.replace(
            '          PLAYWRIGHT_HTML_OUTPUT_DIR: playwright-report-gates\n',
            '',
          ),
      ],
      [
        'default report dropped from the failure upload',
        GATE_JOB,
        (block: string) => block.replace('            playwright-report\n', ''),
      ],
      [
        'library-smoke report dropped from the failure upload',
        GATE_JOB,
        (block: string) =>
          block.replace('            playwright-report-library-smoke\n', ''),
      ],
      [
        'gate report dropped from the failure upload',
        GATE_JOB,
        (block: string) =>
          block.replace('            playwright-report-gates\n', ''),
      ],
      [
        'failure report upload replaced by echo',
        GATE_JOB,
        (block: string) =>
          block.replace(
            /(- name: Upload Playwright report\n        if: [^\n]*\n        )uses: actions\/upload-artifact@v7/,
            '$1run: echo upload-artifact',
          ),
      ],
    ] as const)('rejects %s', (_label, jobId, mutate) => {
      const manifest = runWithWorkflow(
        mutateJob(readWorkflow(), jobId, mutate),
      );
      expectJobError(manifest, 'workflow-job-condition-invalid', jobId);
    });

    it('rejects the gate command when only an environment value mentions it', () => {
      const manifest = runWithWorkflow(
        mutateJob(readWorkflow(), GATE_JOB, (block) =>
          block
            .replace('        ' + GATE_COMMAND, '        run: echo missing')
            .replace(
              "          HOSTNAME: '127.0.0.1'",
              "          HOSTNAME: '127.0.0.1'" +
                String.fromCharCode(10) +
                '          PREVIOUS_COMMAND: ' +
                JSON.stringify(GATE_COMMAND),
            ),
        ),
      );
      expectJobError(manifest, 'workflow-job-token-missing', GATE_JOB);
      expect(
        manifest.errors.some((error) => error.code === 'workflow-yaml-invalid'),
      ).toBe(false);
    });

    it.each([
      [
        'allows Playwright retries',
        (block: string) => block.replace(' --retries=0', ''),
      ],
      [
        // `--retries=0` plus the config default `trace: 'on-first-retry'`
        // records nothing, so a failure would ship no trace.
        'keeps the retry-only trace mode',
        (block: string) =>
          block.replace(
            ' --trace=retain-on-failure',
            ' --trace=on-first-retry',
          ),
      ],
      [
        'drops a customizer spec pack',
        (block: string) =>
          block.replace(' e2e/customizer-equipment-catalog.spec.ts', ''),
      ],
      [
        'drops a seam trust anchor',
        (block: string) =>
          block.replace(' e2e/seam-roster-materialization-handoff.spec.ts', ''),
      ],
      [
        'runs one shard for every matrix leg',
        (block: string) =>
          mutateGateStep(block, (step) =>
            step.replace(' --shard=${{ matrix.shard }}/2', ' --shard=1/2'),
          ),
      ],
    ] as const)('rejects a browser gate that %s', (_label, mutate) => {
      const manifest = runWithWorkflow(
        mutateJob(readWorkflow(), GATE_JOB, mutate),
      );

      expect(manifest.errors).toContainEqual(
        expect.objectContaining({
          code: 'workflow-job-token-missing',
          jobId: GATE_JOB,
          missing: [GATE_COMMAND],
        }),
      );
    });

    it('rejects an E2E shard whose own checkout does not fetch record-sheet assets', () => {
      const unfetched = mutateJob(readWorkflow(), GATE_JOB, (block) =>
        block.replace("\n          fetch-assets: 'true'", ''),
      );

      // Other jobs still fetch assets; the E2E shard's own checkout does not.
      expect(unfetched).toContain("fetch-assets: 'true'");

      const manifest = runWithWorkflow(unfetched);

      expect(manifest.errors).toContainEqual(
        expect.objectContaining({
          code: 'workflow-job-token-missing',
          jobId: GATE_JOB,
          missing: ["fetch-assets: 'true'"],
        }),
      );
    });

    it('rejects an E2E shard without the strict record-sheet asset check', () => {
      const unchecked = mutateJob(readWorkflow(), GATE_JOB, (block) =>
        block.replace(
          'run: npm run validate:assets:strict',
          'run: echo "assets assumed present"',
        ),
      );

      // prepare-build still runs the strict asset gate globally.
      expect(unchecked).toContain('run: npm run validate:assets:strict');

      const manifest = runWithWorkflow(unchecked);

      expect(manifest.errors).toContainEqual(
        expect.objectContaining({
          code: 'workflow-job-token-missing',
          jobId: GATE_JOB,
          missing: ['run: npm run validate:assets:strict'],
        }),
      );
    });

    it.each([GATE_JOB])('rejects a deleted %s job', (jobId) => {
      const deleted = mutateJob(readWorkflow(), jobId, () => '\n');

      const manifest = runWithWorkflow(deleted);

      expect(manifest.errors).toContainEqual(
        expect.objectContaining({ code: 'workflow-job-missing', jobId }),
      );
    });

    it.each([GATE_JOB])(
      'rejects an aggregator that stops requiring %s',
      (jobId) => {
        const unwired = readWorkflow().replace(`        ${jobId},\n`, '');

        // The job still exists — it just no longer blocks "Lint and Test".
        expect(unwired).toContain(`\n  ${jobId}:\n`);

        const manifest = runWithWorkflow(unwired);

        expect(manifest.aggregatorNeeds.actual).not.toContain(jobId);
        expect(manifest.errors).toContainEqual(
          expect.objectContaining({ code: 'aggregator-need-missing', jobId }),
        );
      },
    );
  });
});
