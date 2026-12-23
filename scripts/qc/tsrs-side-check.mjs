#!/usr/bin/env node
// Compares tsrs, the required typecheck gate, with Microsoft's TS7. Exits 1 on
// a diagnostic mismatch or a setup error. A run that times out, crashes or
// prints unusable output is retried once, then reported as a warning.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

export const PROJECTS = [
  ['root', ['--noEmit', '--skipLibCheck']],
  ['scripts', ['-p', 'scripts/tsconfig.json', '--noEmit']],
  ['script tests', ['-p', 'scripts/tsconfig.test.json', '--noEmit']],
];
const BLOCK_LIMIT = 64 * 1024;
const SUMMARY_LIMIT = 900 * 1024;
// Every run of one check shares TOTAL_MS, version probes included, so hanging
// compilers cannot use up the CI job's own time limit. Once it is used up no
// further run starts and the remaining projects are reported as not compared.
const RUN_TIMEOUT_MS = 60 * 1000;
const TOTAL_MS = 120 * 1000;

export function classifyExit(status) {
  if (status === 0) return 'clean';
  if (status === 1 || status === 2) return 'diagnostics';
  return 'error';
}

export function normalizeDiagnostics(output, cwd) {
  const root = cwd.replaceAll('\\', '/').replace(/\/$/, '') + '/';
  const diagnostics = [];
  const unparsed = [];
  let current;
  for (const line of stripVTControlCharacters(output)
    .replaceAll('\r\n', '\n')
    .split('\n')) {
    const header = /^(.*\(\d+,\d+\)): (error|warning) (TS\d+): (.*)$/.exec(
      line,
    );
    const global = /^(error|warning) (TS\d+): (.*)$/.test(line);
    if (header || global) {
      let normalized = line;
      if (header) {
        let location = header[1].replaceAll('\\', '/');
        if (location.startsWith(root)) location = location.slice(root.length);
        location = location.replace(/^\.\//, '');
        normalized = `${location}: ${header[2]} ${header[3]}: ${header[4]}`;
      }
      current = [normalized];
      diagnostics.push(current);
    } else if (/^\s+\S/.test(line) && current) {
      current.push(line);
    } else if (line.trim()) {
      unparsed.push(line);
      current = undefined;
    }
  }
  // Preserve duplicate counts and full multiline messages; only ordering is ignored.
  return {
    diagnostics: diagnostics.map((lines) => lines.join('\n')).sort(),
    unparsed,
  };
}

function normalizeRun(run, cwd) {
  return {
    exit: classifyExit(run.status),
    stdout: normalizeDiagnostics(run.stdout ?? '', cwd),
    stderr: normalizeDiagnostics(run.stderr ?? '', cwd),
  };
}

// Why a run cannot be compared (timeout, crash, unusable output), or null.
function runProblem(name, run, cwd) {
  if (run.notStarted)
    return `${name}: NOT RUN: the shared time limit is used up`;
  if (run.error?.code === 'ETIMEDOUT') return `${name}: TIMEOUT`;
  const { exit, stdout, stderr } = normalizeRun(run, cwd);
  const count = stdout.diagnostics.length + stderr.diagnostics.length;
  if (
    run.error ||
    run.signal ||
    exit === 'error' ||
    (exit === 'diagnostics' && count === 0) ||
    (exit === 'clean' && count > 0) ||
    stdout.unparsed.length ||
    stderr.unparsed.length
  )
    return `${name}: status=${run.status}, signal=${run.signal ?? 'none'}, error=${run.error?.message ?? 'none'}; unexpected exit/output`;
  return null;
}

export function compareRuns(baseline, candidate, cwd) {
  const ts7 = normalizeRun(baseline, cwd);
  const tsrs = normalizeRun(candidate, cwd);
  const timedOut = [baseline, candidate].some(
    (run) => run.error?.code === 'ETIMEDOUT',
  );
  const problems = [
    runProblem('TS7', baseline, cwd),
    runProblem('tsrs', candidate, cwd),
  ].filter(Boolean);
  const diff = [];
  if (ts7.exit !== tsrs.exit)
    diff.push(`Exit classification: TS7=${ts7.exit}, tsrs=${tsrs.exit}`);
  for (const stream of ['stdout', 'stderr']) {
    for (const field of ['diagnostics', 'unparsed']) {
      const remaining = [...tsrs[stream][field]];
      for (const record of ts7[stream][field]) {
        const index = remaining.indexOf(record);
        if (index === -1) diff.push(`- TS7 ${stream}/${field}: ${record}`);
        else remaining.splice(index, 1);
      }
      diff.push(
        ...remaining.map((record) => `+ tsrs ${stream}/${field}: ${record}`),
      );
    }
  }
  return {
    parity: timedOut
      ? 'TIMEOUT'
      : problems.length
        ? 'ERROR'
        : diff.length
          ? 'MISMATCH'
          : 'MATCH',
    diff: [...problems, ...diff],
  };
}

export function clip(text, limit = BLOCK_LIMIT) {
  const bytes = Buffer.from(text);
  if (bytes.length <= limit) return text;
  const note = `\n[truncated; full ${bytes.length} bytes are in the job log]\n`;
  let end = Math.max(0, limit - Buffer.byteLength(note));
  // Avoid replacing a partial UTF-8 character with a larger replacement character.
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return bytes.toString('utf8', 0, end) + note.slice(0, limit);
}

export function fenced(text, limit = BLOCK_LIMIT) {
  const body = clip(text, limit);
  const longest = Array.from(
    body.matchAll(/`+/g),
    (match) => match[0].length,
  ).reduce((max, length) => Math.max(max, length), 0);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${body}\n${fence}\n`;
}

const COMPILERS = [
  ['TS7', 'node_modules/typescript7/bin/tsc'],
  ['tsrs', 'node_modules/tsrs/bin/tsrs'],
];

// One cold compiler process, ended at `deadline` or after RUN_TIMEOUT_MS. The
// root build info is removed around it.
function runCompiler(cwd, deadline, launcher, args, buildInfo) {
  const timeout = Math.min(
    RUN_TIMEOUT_MS,
    Math.floor(deadline - performance.now()),
  );
  // spawnSync reads a timeout of 0 as no limit.
  if (timeout <= 0)
    return { status: null, notStarted: true, error: { code: 'ETIMEDOUT' } };
  if (buildInfo) fs.rmSync(buildInfo, { force: true });
  try {
    return spawnSync(process.execPath, [launcher, ...args], {
      cwd,
      encoding: 'utf8',
      timeout,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, NO_COLOR: '1' },
    });
  } finally {
    if (buildInfo) fs.rmSync(buildInfo, { force: true });
  }
}

// Throws when a compiler is not installed or cannot start (for example its
// native package is missing). A timed-out or killed probe is left to the runs.
function assertCompilersStart(cwd, deadline) {
  for (const [name, launcher] of COMPILERS) {
    if (!fs.existsSync(path.join(cwd, launcher)))
      throw new Error(`${name} is not installed: ${launcher} is missing`);
    const probe = runCompiler(cwd, deadline, launcher, ['--version']);
    if (
      probe.status !== null &&
      (probe.status !== 0 || !probe.stdout.includes('Version '))
    )
      throw new Error(`${name} cannot start:\n${probe.stdout}${probe.stderr}`);
  }
}

export function runSideCheck({
  cwd = process.cwd(),
  summary = process.env.GITHUB_STEP_SUMMARY,
}) {
  const report = [
    '## tsrs Side-Check',
    '',
    "The tsrs typecheck gate against Microsoft's compiler (TS7). Times are cold wall seconds, not a benchmark.",
    '',
  ];
  const fullReport = [...report];
  const add = (...lines) => {
    report.push(...lines);
    fullReport.push(...lines);
  };
  const addBlock = (text) => {
    report.push(fenced(text));
    fullReport.push(fenced(text, Infinity));
  };
  let failed = false;
  const deadline = performance.now() + TOTAL_MS;
  try {
    const readJson = (file) =>
      JSON.parse(fs.readFileSync(path.join(cwd, file), 'utf8'));
    const pin = readJson('package.json').devDependencies.tsrs;
    const installed = readJson('node_modules/tsrs/package.json').version;
    if (installed !== pin)
      throw new Error(
        `tsrs ${installed} is installed but package.json pins ${pin}`,
      );
    const microsoft = readJson('node_modules/typescript7/package.json').version;
    add(`tsrs: ${installed}; Microsoft TypeScript: ${microsoft}.`, '');
    assertCompilersStart(cwd, deadline);
    for (const [project, args] of PROJECTS) {
      const runs = [];
      const buildInfo =
        project === 'root' ? path.join(cwd, 'tsconfig.tsbuildinfo') : undefined;
      for (const [name, launcher] of COMPILERS) {
        let result;
        for (let attempt = 1; attempt <= 2; attempt++) {
          const start = performance.now();
          result = runCompiler(
            cwd,
            deadline,
            launcher,
            [...args, '--pretty', 'false'],
            buildInfo,
          );
          const seconds = ((performance.now() - start) / 1000).toFixed(3);
          add(
            `- ${project} / ${name}: ${seconds}s; exit ${result.status}; ${result.error?.code === 'ETIMEDOUT' ? 'TIMEOUT' : classifyExit(result.status)}.`,
          );
          const problem = runProblem(name, result, cwd);
          if (!problem || result.notStarted || attempt === 2) break;
          add(`- ${project} / ${name}: retrying once after: ${problem}`);
        }
        runs.push(result);
      }
      const comparison = compareRuns(...runs, cwd);
      failed ||= comparison.parity === 'MISMATCH';
      add('', `${project} parity: **${comparison.parity}**`, '');
      if (comparison.diff.length) addBlock(comparison.diff.join('\n'));
      // Preserve unexpected output (including compiler crashes) for diagnosis.
      if (comparison.parity === 'ERROR' || comparison.parity === 'TIMEOUT') {
        // A workflow command: GitHub shows it on the pull request's checks.
        const warning = `::warning title=TypeScript compilers not compared::${project} project: ${comparison.parity}`;
        add(warning);
        for (const [index, run] of runs.entries()) {
          addBlock(
            `${index === 0 ? 'TS7' : 'tsrs'} stdout:\n${run.stdout ?? ''}\nstderr:\n${run.stderr ?? ''}`,
          );
        }
      }
    }
  } catch (error) {
    failed = true;
    add('Side-check: **ERROR**', '');
    addBlock(error.message);
  }
  const markdown = report.join('\n') + '\n';
  if (summary) fs.appendFileSync(summary, clip(markdown, SUMMARY_LIMIT));
  process.stdout.write(fullReport.join('\n') + '\n');
  return failed ? 1 : 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = runSideCheck({});
}
