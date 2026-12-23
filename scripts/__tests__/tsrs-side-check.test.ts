import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = process.cwd();
const invoke = (action: string, args: unknown[] = []) => {
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import * as check from './scripts/qc/tsrs-side-check.mjs';
    import fs from 'node:fs';
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const { action, args } = JSON.parse(input);
    let result;
    if (action === 'reportError' || action === 'scripted') {
      const read = fs.readFileSync;
      const remove = fs.rmSync;
      const write = process.stdout.write;
      let stdout = '';
      const calls = [];
      process.stdout.write = (text) => { stdout += text; return true; };
      if (action === 'reportError') fs.readFileSync = () => { throw new Error(args[0]); };
      else {
        // Each "project:compiler" key lists one outcome per attempt; the last
        // one repeats. Unlisted runs are clean.
        const [cwd, , outcomes] = args;
        const diagnostic = 'src/a.ts(1,1): error TS2322: planted.';
        const probeHangs = outcomes.probe?.[0] === 'timeout';
        let clock = 0;
        childProcess.spawnSync = (_command, argv, options) => {
          const name = argv[0].includes('typescript7') ? 'TS7' : 'tsrs';
          const ok = { status: 0, signal: null, stdout: '', stderr: '' };
          const hang = () => {
            clock += options.timeout;
            return { ...ok, status: null, signal: 'SIGTERM', error: { code: 'ETIMEDOUT' } };
          };
          if (argv.includes('--version')) return probeHangs ? hang() : { ...ok, stdout: 'Version 7.1.0' };
          const config = argv[argv.indexOf('-p') + 1];
          const project = !argv.includes('-p') ? 'root' : config.endsWith('test.json') ? 'script tests' : 'scripts';
          const key = project + ':' + name;
          const attempt = calls.filter((call) => call.key === key).length;
          calls.push({ key, timeout: options.timeout });
          const listed = outcomes[key] ?? ['clean'];
          const outcome = listed[Math.min(attempt, listed.length - 1)];
          if (outcome === 'timeout') return hang();
          if (outcome === 'crash') return { ...ok, status: 3, stderr: 'panic' };
          if (outcome === 'diagnostics') return { ...ok, status: 2, stdout: diagnostic };
          return ok;
        };
        syncBuiltinESMExports();
        // A fake clock: a run that hangs uses up the whole time it was given.
        performance.now = () => clock;
      }
      const status = check.runSideCheck({ summary: args[1], ...(action === 'scripted' && { cwd: args[0] }) });
      fs.readFileSync = read;
      fs.rmSync = remove;
      process.stdout.write = write;
      result = { status, stdout, calls, elapsedMs: performance.now(), summary: read(args[1], 'utf8') };
    } else result = action === 'parseWorkflow'
      ? (await import('yaml')).parse(args[0])
      : action === 'readExport' ? check[args[0]]
      : check[action](...args);
    process.stdout.write(JSON.stringify(result));
  `,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      input: JSON.stringify({ action, args }),
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout);
};
const diagnostic =
  "src/a.ts(2,3): error TS2322: Type 'string' is not assignable to type 'number'.";
const run = (status: number | null, stdout = '', extra = {}) => ({
  status,
  stdout,
  stderr: '',
  ...extra,
});
const compare = (baseline: unknown, candidate: unknown) =>
  invoke('compareRuns', [baseline, candidate, '/repo']);

describe('tsrs side-check', () => {
  it('compares the same project arguments as the required typecheck script', () => {
    const typecheck = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    ).scripts.typecheck;
    const args = typecheck.split(' && ').map((command: string) => {
      expect(command).toMatch(/^node node_modules\/tsrs\/bin\/tsrs /);
      return command
        .replace(/^node node_modules\/tsrs\/bin\/tsrs /, '')
        .split(' ');
    });
    expect(
      invoke('readExport', ['PROJECTS']).map(
        (project: [string, string[]]) => project[1],
      ),
    ).toEqual(args);
  });

  it('uses a fence longer than every backtick run in the content', () => {
    expect(invoke('fenced', ['a ``` b'])).toBe('````text\na ``` b\n````\n');
    expect(invoke('fenced', ['```\n`````\n<script>text</script>'])).toBe(
      '``````text\n```\n`````\n<script>text</script>\n``````\n',
    );
  });

  it('clips oversized UTF-8 blocks and totals with a truncation note', () => {
    const text = 'x'.repeat(2 * 1024 * 1024);
    const block = invoke('fenced', [text]);
    expect(Buffer.byteLength(block)).toBeLessThanOrEqual(64 * 1024 + 13);
    expect(block).toContain('[truncated;');
    expect(block).toContain('job log');
    const summary = invoke('clip', [text, 900 * 1024]);
    expect(Buffer.byteLength(summary)).toBeLessThanOrEqual(900 * 1024);
    expect(summary).toContain('[truncated;');
    const unicode = invoke('clip', ['\u20ac'.repeat(64 * 1024)]);
    expect(Buffer.byteLength(unicode)).toBeLessThanOrEqual(64 * 1024);
    expect(unicode).not.toContain('\ufffd');
    expect(invoke('clip', ['unchanged'])).toBe('unchanged');
  });

  it('writes a clipped summary and preserves full stdout', () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsrs-report-'));
    try {
      const text = 'x'.repeat(2 * 1024 * 1024) + 'FULL_OUTPUT_END';
      const result = invoke('reportError', [
        text,
        path.join(temp, 'summary.md'),
      ]);
      expect(result.status).toBe(1);
      expect(Buffer.byteLength(result.summary)).toBeLessThanOrEqual(900 * 1024);
      expect(result.summary).toContain('[truncated;');
      expect(result.summary).not.toContain('FULL_OUTPUT_END');
      expect(result.stdout).toContain(text);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it('normalizes colors, CRLF, root prefixes and path separators without losing continuation text', () => {
    const output =
      '\u001b[31mC:\\repo\\src\\a.ts(1,2): error TS2769: No overload matches this call.\u001b[0m\r\n  Last overload failed.\r\n    Detail.\r\n';
    expect(invoke('normalizeDiagnostics', [output, 'C:/repo'])).toEqual({
      diagnostics: [
        'src/a.ts(1,2): error TS2769: No overload matches this call.\n  Last overload failed.\n    Detail.',
      ],
      unparsed: [],
    });
  });

  it('ignores diagnostic order and accepts exit 1 versus 2', () => {
    const global = 'error TS18003: No inputs were found.';
    expect(
      compare(
        run(1, `${diagnostic}\n${global}`),
        run(2, `${global}\n${diagnostic}`),
      ),
    ).toEqual({ parity: 'MATCH', diff: [] });
    expect(compare(run(0), run(0)).parity).toBe('MATCH');
  });

  it.each([0, 1, 2, 3, null])('classifies exit %s explicitly', (status) => {
    expect(invoke('classifyExit', [status])).toBe(
      status === 0
        ? 'clean'
        : status === 1 || status === 2
          ? 'diagnostics'
          : 'error',
    );
  });

  it('retains duplicate counts, locations, codes and full messages in diffs', () => {
    for (const changed of [
      `${diagnostic}\n${diagnostic}`,
      diagnostic.replace('(2,3)', '(2,4)'),
      diagnostic.replace('TS2322', 'TS2345'),
      `${diagnostic}\n  More detail.`,
      diagnostic.replace('number', 'boolean'),
    ]) {
      const result = compare(run(1, diagnostic), run(2, changed));
      expect(result.parity).toBe('MISMATCH');
      expect(result.diff.length).toBeGreaterThan(0);
    }
  });

  it('reports clean versus diagnostics as a mismatch', () => {
    expect(compare(run(0), run(2, diagnostic)).parity).toBe('MISMATCH');
  });

  it('distinguishes timeouts from plain error exits', () => {
    const result = compare(
      run(0),
      run(null, '', { signal: 'SIGTERM', error: { code: 'ETIMEDOUT' } }),
    );
    expect(result.parity).toBe('TIMEOUT');
    expect(result.diff).toContain('tsrs: TIMEOUT');
    expect(compare(run(0), run(3)).parity).toBe('ERROR');
  });

  it('reports crashes, signals, unexpected output and invalid exit/output combinations as errors', () => {
    for (const bad of [
      run(null, '', { signal: 'SIGTERM' }),
      run(null, '', { error: { message: 'spawn failed' } }),
      run(3),
      run(2),
      run(0, diagnostic),
      run(0, 'panic: checker crashed'),
      run(0, '', { stderr: 'unexpected warning' }),
    ]) {
      expect(compare(bad, bad).parity).toBe('ERROR');
    }
  });

  // A temporary install whose compilers are these scripts. The pin is 7.1.0.
  const withInstall = <T>(
    { tsrs = '', tsc = '', installed = '7.1.0' },
    use: (temp: string, summary: string) => T,
  ): T => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsrs-install-'));
    try {
      for (const [name, version, bin, source] of [
        ['tsrs', installed, 'tsrs', tsrs],
        ['typescript7', '7.1.0', 'tsc', tsc],
      ]) {
        const folder = path.join(temp, 'node_modules', name);
        fs.mkdirSync(path.join(folder, 'bin'), { recursive: true });
        fs.writeFileSync(
          path.join(folder, 'package.json'),
          JSON.stringify({ version }),
        );
        fs.writeFileSync(path.join(folder, 'bin', bin), source);
      }
      fs.writeFileSync(
        path.join(temp, 'package.json'),
        JSON.stringify({ devDependencies: { tsrs: '7.1.0' } }),
      );
      return use(temp, path.join(temp, 'summary.md'));
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  };
  // A fake compiler: answers --version, otherwise runs `body`.
  const fake = (body = '') =>
    "if (process.argv.includes('--version')) console.log('Version 7.1.0');" +
    `else { ${body} }`;
  const reporting = fake(
    `console.log(${JSON.stringify(diagnostic)}); process.exitCode = 2;`,
  );
  const cli = (temp: string, summary: string) =>
    spawnSync(
      process.execPath,
      [path.join(root, 'scripts/qc/tsrs-side-check.mjs')],
      {
        cwd: temp,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
      },
    );
  const warnings = (stdout: string) =>
    stdout.split('\n').filter((line) => line.startsWith('::warning '));

  it('fails when the compilers report different diagnostics', () => {
    withInstall({ tsc: fake(), tsrs: reporting }, (temp, summary) => {
      const result = cli(temp, summary);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('root parity: **MISMATCH**');
      expect(warnings(result.stdout)).toEqual([]);
    });
  });

  it('passes when the compilers agree', () => {
    withInstall({ tsc: reporting, tsrs: reporting }, (temp, summary) => {
      const result = cli(temp, summary);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('scripts parity: **MATCH**');
    });
  });

  it('warns, naming each project, when a compiler keeps crashing', () => {
    const crash = fake("throw new Error('boom');");
    withInstall({ tsc: fake(), tsrs: crash }, (temp, summary) => {
      const result = cli(temp, summary);
      expect(result.status).toBe(0);
      expect(warnings(result.stdout)).toEqual([
        expect.stringContaining('root project: ERROR'),
        expect.stringContaining('scripts project: ERROR'),
        expect.stringContaining('script tests project: ERROR'),
      ]);
    });
  });

  const scripted = (outcomes: Record<string, string[]>) =>
    withInstall({}, (temp, summary) =>
      invoke('scripted', [temp, summary, outcomes]),
    );
  const attempts = (result: { calls: { key: string }[] }, key: string) =>
    result.calls.filter((call) => call.key === key).length;

  it.each(['timeout', 'crash'])(
    'retries a %s once and passes when the retry compares',
    (failure) => {
      const result = scripted({ 'root:tsrs': [failure, 'clean'] });
      expect(result.status).toBe(0);
      expect(attempts(result, 'root:tsrs')).toBe(2);
      expect(attempts(result, 'root:TS7')).toBe(1);
      expect(result.summary).toContain('root parity: **MATCH**');
      expect(warnings(result.stdout)).toEqual([]);
    },
  );

  it('warns without failing when a timeout persists', () => {
    const result = scripted({ 'script tests:TS7': ['timeout'] });
    expect(result.status).toBe(0);
    expect(attempts(result, 'script tests:TS7')).toBe(2);
    expect(result.summary).toContain('script tests parity: **TIMEOUT**');
    expect(warnings(result.stdout)).toEqual([
      expect.stringContaining('script tests project: TIMEOUT'),
    ]);
  });

  it('fails when one project mismatches and another times out', () => {
    const result = scripted({
      'root:tsrs': ['diagnostics'],
      'script tests:tsrs': ['timeout'],
    });
    expect(result.status).toBe(1);
    expect(result.summary).toContain('root parity: **MISMATCH**');
    expect(warnings(result.stdout)).toEqual([
      expect.stringContaining('script tests project: TIMEOUT'),
    ]);
  });

  it.each([
    [
      'one compiler hangs on every project',
      ['root:TS7', 'scripts:TS7', 'script tests:TS7'],
    ],
    [
      'both compilers hang from the version check on',
      [
        'probe',
        'root:TS7',
        'root:tsrs',
        'scripts:TS7',
        'scripts:tsrs',
        'script tests:TS7',
        'script tests:tsrs',
      ],
    ],
  ])(
    'stops after two minutes in total and only warns when %s',
    (_name, keys) => {
      const result = scripted(
        Object.fromEntries(keys.map((key) => [key, ['timeout']])),
      );
      expect(result.status).toBe(0);
      expect(result.elapsedMs).toBeLessThanOrEqual(2 * 60 * 1000);
      expect(warnings(result.stdout)).toHaveLength(3);
      expect(result.stdout).toContain(
        'NOT RUN: the shared time limit is used up',
      );
    },
  );

  it('still fails on a mismatch found before the time ran out', () => {
    const result = scripted({
      'root:tsrs': ['diagnostics'],
      'scripts:TS7': ['timeout'],
      'scripts:tsrs': ['timeout'],
    });
    expect(result.status).toBe(1);
    expect(result.elapsedMs).toBeLessThanOrEqual(2 * 60 * 1000);
    expect(warnings(result.stdout)).toHaveLength(2);
  });

  it('refuses an installed tsrs that is not the pinned one, before running it', () => {
    const marker = "require('fs').writeFileSync('executed', '');";
    withInstall(
      { installed: '7.0.9', tsrs: marker, tsc: marker },
      (temp, summary) => {
        expect(cli(temp, summary).status).toBe(1);
        expect(fs.readFileSync(summary, 'utf8')).toContain(
          'tsrs 7.0.9 is installed but package.json pins 7.1.0',
        );
        expect(fs.existsSync(path.join(temp, 'executed'))).toBe(false);
      },
    );
  });

  it.each([
    ['no launcher', (temp: string) => fs.rmSync(temp)],
    [
      'a launcher whose compiler cannot start',
      (temp: string) =>
        fs.writeFileSync(temp, "throw new Error('missing native package');"),
    ],
  ])('fails on a setup error: %s', (_case, damage) => {
    withInstall({ tsc: fake(), tsrs: fake() }, (temp, summary) => {
      damage(path.join(temp, 'node_modules/tsrs/bin/tsrs'));
      const result = cli(temp, summary);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('Side-check: **ERROR**');
    });
  });

  it('runs as a blocking step of the read-only Simulation Checks and Linux Pack job', () => {
    const workflow = invoke('parseWorkflow', [
      fs.readFileSync(
        path.join(root, '.github/workflows/pr-checks.yml'),
        'utf8',
      ),
    ]);
    // The side-check runs as one late step of Simulation Checks and Linux
    // Pack: a read-only, non-persisted token, blocking, with its own timeout
    // (placement: scripts/ci/budget-workflow.test.mjs).
    const job = workflow.jobs['simulation-checks'];
    expect(job['runs-on']).toBe('ubuntu-latest');
    expect(job.permissions).toEqual({
      contents: 'read',
      actions: 'read',
      'pull-requests': 'read',
    });
    expect(job.steps[0]).toMatchObject({
      name: 'Checkout code',
      uses: 'actions/checkout@v6',
      with: { 'persist-credentials': false },
    });
    expect(job.steps).toContainEqual(
      expect.objectContaining({
        uses: './.github/actions/setup-node-and-install',
      }),
    );
    const tsrsSteps = job.steps.filter(
      (step: { run?: string }) => step.run?.includes('tsrs') ?? false,
    );
    expect(tsrsSteps.map((step: { run: string }) => step.run)).toEqual([
      'node scripts/qc/tsrs-side-check.mjs',
    ]);
    for (const step of tsrsSteps) {
      expect(step['continue-on-error']).toBeUndefined();
      expect(step['timeout-minutes']).toBe(10);
      expect(step.name).not.toContain('advisory');
      expect(step.if).toBe(
        "${{ !cancelled() && needs.detect-changes.outputs.compilers == 'true' }}",
      );
    }
    const reporter = job.steps.find(
      (step: { run?: string }) =>
        step.run === 'node scripts/ci/budget-github.mjs',
    );
    expect(reporter).toMatchObject({
      name: 'Prepare source-head graphs and prove advisory reporting read-only',
      if: "${{ !cancelled() && github.event_name != 'pull_request' }}",
      'continue-on-error': true,
      env: { GH_TOKEN: '${{ github.token }}' },
    });
    // Only the explicitly named read-only reporter is advisory. Every other
    // step, the compiler comparison included, blocks this job.
    for (const step of job.steps) {
      if (step === reporter) continue;
      expect(step['continue-on-error']).toBeUndefined();
    }
    const protection = fs.readFileSync(
      path.join(root, '.github/scripts/setup-branch-protection.sh'),
      'utf8',
    );
    expect(protection).not.toContain('tsrs');
  });
});
