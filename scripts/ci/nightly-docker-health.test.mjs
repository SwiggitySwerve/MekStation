import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

import { SERVER_RUNTIME_BUNDLES } from '../../packages/server/src/lib/server/serverRuntimeBundles.js';
import { inducedWorkflowCensus } from './workflow-graph.mjs';

const workflowFile = '.github/workflows/nightly-validation.yml';
const script = path.resolve('scripts/ci/nightly-docker-health.sh');
const nightly = () => parse(fs.readFileSync(workflowFile, 'utf8'));

test('Nightly builds the production image and health-checks it, outside every PR trigger', () => {
  const wf = nightly();
  assert.deepEqual(Object.keys(wf.on).sort(), [
    'schedule',
    'workflow_dispatch',
  ]);
  assert.deepEqual(wf.on.schedule, [{ cron: '17 6 * * *' }], 'once a night');
  const census = inducedWorkflowCensus(process.cwd(), ['Dockerfile']);
  assert.ok(!census.files.includes('nightly-validation.yml'));
  const job = wf.jobs['docker-health'];
  assert.ok(job, 'docker-health job is present');
  assert.equal(job['runs-on'], 'ubuntu-latest');
  // Owner-held (PARITY-PLAN §207): 5 min, from the first hosted run (job 115 s).
  assert.equal(job['timeout-minutes'], 5);
  assert.deepEqual(job.permissions, { contents: 'read' });
  assert.equal(job.needs, undefined);
  const [checkout, check, upload] = job.steps;
  assert.match(checkout.uses, /^actions\/checkout@/);
  assert.equal(checkout.with['persist-credentials'], false);
  assert.equal(
    check.run,
    'bash scripts/ci/nightly-docker-health.sh "$RUNNER_TEMP/docker-health"',
  );
  assert.ok(!check['continue-on-error']);
  assert.match(upload.uses, /^actions\/upload-artifact@/);
  assert.equal(upload.if, '${{ always() }}');
  assert.equal(upload.with.name, 'nightly-docker-health');
  assert.equal(upload.with.path, '${{ runner.temp }}/docker-health/');
  assert.equal(upload.with['if-no-files-found'], 'error');
  assert.equal(job.steps.length, 3);
  // No buildx GHA cache (the Actions cache is at its cap) and no expression in a script.
  const text = JSON.stringify(job);
  assert.doesNotMatch(text, /type=gha|cache-from|cache-to|setup-buildx/);
  for (const step of job.steps)
    if (step.run) assert.ok(!step.run.includes('${{'), step.name);
  // A red Docker leg reaches the failure issue like the other legs.
  assert.ok(wf.jobs['notify-on-failure'].needs.includes('docker-health'));
  assert.match(
    wf.jobs['notify-on-failure'].steps[0].run,
    /Lanes:.*production Docker image health/,
  );
});

/** Runs the script with a fake docker and curl; returns the exit, the report and every docker/curl call. */
function runScript(t, env = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docker-health-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, 'bin');
  const out = path.join(root, 'out');
  fs.mkdirSync(bin);
  const calls = path.join(root, 'calls');
  fs.writeFileSync(
    path.join(bin, 'docker'),
    [
      '#!/bin/sh',
      'echo "docker $*" >> "$CALLS"',
      'case "$1 $2" in',
      '  "build "*) echo "step 1/9"; exit "${DOCKER_BUILD_EXIT:-0}" ;;',
      // .Size is the content (compressed) size on the containerd store; VirtualSize may be absent.
      '  "image inspect") case "$*" in *len*) echo 10 ;; *VirtualSize*) echo "${VIRTUAL_SIZE-}" ;; *) echo 163866125 ;; esac ;;',
      // Per-layer sizes in bytes; HISTORY_SIZES uses | for newlines, HISTORY_EXIT fails the command.
      '  "history "*) printf "%s\\n" "${HISTORY_SIZES-500000000|478589314|0}" | tr "|" "\\n"; exit "${HISTORY_EXIT:-0}" ;;',
      '  "info "*) printf "%s\\n" "${DOCKER_INFO-overlayfs [[\\"driver-type\\",\\"io.containerd.snapshotter.v1\\"]]}" ;;',
      '  "run "*) [ "${DOCKER_RUN_EXIT:-0}" = 0 ] && : > "$RAN"; exit "${DOCKER_RUN_EXIT:-0}" ;;',
      '  "container inspect") [ -f "$RAN" ]; exit $? ;;',
      // The image's /app/server-runtime is FAKE_RUNTIME; DOCKER_CP_EXIT fails the copy.
      '  "cp "*) [ "${DOCKER_CP_EXIT:-0}" = 0 ] || exit "$DOCKER_CP_EXIT"; cp -r "$FAKE_RUNTIME" "$3" ;;',
      // Like the real `docker logs` of a `docker run -d` container: its stdout on stdout, its stderr (where
      // server.js writes the [mp-boot] warning) on stderr. DOCKER_LOGS_EXIT fails the command.
      '  "logs "*) echo "MEKSTATION_LISTENER_READY"; [ -z "${CONTAINER_LOG-}" ] || echo "$CONTAINER_LOG" >&2; exit "${DOCKER_LOGS_EXIT:-0}" ;;',
      'esac',
      'exit 0',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(bin, 'curl'),
    [
      '#!/bin/sh',
      'echo "curl $*" >> "$CALLS"',
      'while [ $# -gt 0 ]; do [ "$1" = -o ] && body="$2"; shift; done',
      'printf "%s" "$CURL_BODY" > "$body"',
      'printf "%s" "$CURL_CODE"',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  const runtime = path.join(root, 'server-runtime');
  fs.mkdirSync(runtime);
  for (const { output, map } of Object.values(SERVER_RUNTIME_BUNDLES))
    for (const file of map ? [output, map] : [output])
      if (file !== env.FAKE_RUNTIME_DROP)
        fs.writeFileSync(path.join(runtime, file), 'module.exports = {};\n');
  const result = spawnSync('bash', [script, out], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      CALLS: calls,
      RAN: path.join(root, 'ran'),
      FAKE_RUNTIME: runtime,
      GITHUB_STEP_SUMMARY: '',
      HEALTH_ATTEMPTS: '3',
      HEALTH_INTERVAL: '0',
      CURL_CODE: '200',
      CURL_BODY: JSON.stringify({
        status: 'healthy',
        checks: { server: 'ok', memory: 'ok' },
        environment: 'production',
        version: '0.0.0',
      }),
      ...env,
    },
  });
  const read = (file) =>
    fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  return {
    status: result.status,
    stdout: result.stdout,
    output: result.stdout + result.stderr,
    report: JSON.parse(read(path.join(out, 'report.json')) || 'null'),
    calls: read(calls).split('\n').filter(Boolean),
    out,
    runtime,
  };
}

test('a healthy image: loopback-only port, the image own env, a bounded probe, then removal', (t) => {
  const run = runScript(t);
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.report.verdict, 'healthy');
  assert.equal(run.report.bodyOk, true);
  assert.equal(run.report.httpCode, '200');
  assert.equal(run.report.buildExit, 0);
  // Both sizes: content (compressed) from inspect, uncompressed from the history layer sum.
  assert.equal(run.report.imageBytes, 163866125);
  assert.equal(run.report.imageBytesUncompressed, 978589314);
  assert.equal(
    run.report.imageStore,
    'overlayfs [[driver-type,io.containerd.snapshotter.v1]]',
  );
  assert.match(
    run.stdout,
    /image 163866125 bytes content \(compressed\), 978589314 bytes uncompressed, 10 layers, store overlayfs/,
  );
  assert.ok(
    run.calls.includes(
      'docker history --human=false --no-trunc --format {{.Size}} mekstation-nightly-health:local',
    ),
  );
  assert.equal(run.report.layers, 10);
  assert.equal(typeof run.report.buildSeconds, 'number');
  assert.equal(typeof run.report.healthSeconds, 'number');
  assert.ok(
    run.calls.includes(
      'docker build --progress=plain -f Dockerfile -t mekstation-nightly-health:local .',
    ),
  );
  // Run exactly as `npm run docker:run` publishes it: 127.0.0.1 only, no env override.
  const started = run.calls.find((call) => call.startsWith('docker run '));
  assert.equal(
    started,
    'docker run -d --name mekstation-nightly-health -p 127.0.0.1:3600:3600 mekstation-nightly-health:local',
  );
  assert.doesNotMatch(started, / -e /);
  const probes = run.calls.filter((call) => call.startsWith('curl '));
  assert.equal(probes.length, 1);
  assert.match(probes[0], /--max-time 5 /);
  assert.match(probes[0], /http:\/\/127\.0\.0\.1:3600\/api\/health$/);
  assert.equal(run.calls.at(-1), 'docker rm -f mekstation-nightly-health');
  assert.ok(fs.existsSync(path.join(run.out, 'container.log')));
  // The prebuilt server runtime is copied out of the running container and checked.
  assert.equal(run.report.serverRuntimeOk, true);
  assert.match(run.stdout, /server runtime ok true/);
  assert.ok(
    run.calls.some((call) =>
      /^docker cp mekstation-nightly-health:\/app\/server-runtime \S+\/server-runtime$/.test(
        call,
      ),
    ),
    run.calls.join('\n'),
  );
  assert.match(run.stdout, /server-runtime OK: /);
});

test('a healthy image without its prebuilt server runtime fails', (t) => {
  const missing = Object.values(SERVER_RUNTIME_BUNDLES)[0].output;
  for (const [label, env, expected] of [
    [
      'a bundle missing',
      { FAKE_RUNTIME_DROP: missing },
      new RegExp(`missing \\S*${missing.replace('.', '\\.')}`),
    ],
    ['copy fails (no /app/server-runtime)', { DOCKER_CP_EXIT: '1' }, null],
    [
      'boot warning in the log',
      {
        CONTAINER_LOG:
          '[mp-boot] prebuilt server runtime missing: /app/server-runtime/x.cjs. This',
      },
      /prebuilt server runtime missing/,
    ],
    ['docker logs fails', { DOCKER_LOGS_EXIT: '1' }, null],
  ]) {
    const run = runScript(t, env);
    assert.equal(run.status, 1, label);
    assert.equal(run.report.verdict, 'server-runtime-missing', label);
    assert.equal(run.report.serverRuntimeOk, false, label);
    assert.equal(run.report.bodyOk, true, label);
    if (expected) assert.match(run.output, expected, label);
    assert.equal(
      run.calls.at(-1),
      'docker rm -f mekstation-nightly-health',
      label,
    );
  }
});

test('every failure exits 1 with a report and still removes the container', (t) => {
  for (const [label, env, verdict, ranContainer, probes] of [
    ['build fails', { DOCKER_BUILD_EXIT: '1' }, 'build-failed', false, 0],
    ['run fails', { DOCKER_RUN_EXIT: '125' }, 'run-failed', false, 0],
    ['health 503 every time', { CURL_CODE: '503' }, 'unhealthy', true, 3],
    ['no answer', { CURL_CODE: '000' }, 'unhealthy', true, 3],
    [
      '200 with an unhealthy body',
      {
        CURL_BODY: JSON.stringify({
          status: 'unhealthy',
          checks: { server: 'error' },
        }),
      },
      'unhealthy',
      true,
      1,
    ],
    ['200 with a non-JSON body', { CURL_BODY: 'ok' }, 'unhealthy', true, 1],
  ]) {
    const run = runScript(t, env);
    assert.equal(run.status, 1, label);
    assert.equal(run.report.verdict, verdict, label);
    assert.equal(run.report.bodyOk, false, label);
    assert.equal(
      run.calls.some((call) => call.startsWith('docker run ')),
      label !== 'build fails',
      label,
    );
    assert.equal(
      run.calls.filter((call) => call.startsWith('curl ')).length,
      probes,
      label,
    );
    assert.equal(
      run.calls.at(-1),
      'docker rm -f mekstation-nightly-health',
      label,
    );
    assert.equal(
      fs.existsSync(path.join(run.out, 'container.log')),
      ranContainer,
      label,
    );
  }
});

test('the uncompressed size falls back to VirtualSize, then null; an unreadable store is unknown', (t) => {
  for (const [label, env, expected] of [
    [
      'history fails, VirtualSize present',
      { HISTORY_EXIT: '1', HISTORY_SIZES: '', VIRTUAL_SIZE: '978589314' },
      978589314,
    ],
    [
      'history empty, no VirtualSize',
      { HISTORY_SIZES: '', VIRTUAL_SIZE: '' },
      null,
    ],
    [
      'history not numeric, VirtualSize not numeric',
      { HISTORY_SIZES: '12.3MB', VIRTUAL_SIZE: '<no value>' },
      null,
    ],
    [
      'history sums the numeric lines only',
      { HISTORY_SIZES: '100|<missing>|23' },
      123,
    ],
  ]) {
    const run = runScript(t, env);
    assert.equal(run.status, 0, label);
    assert.equal(run.report.imageBytes, 163866125, label);
    assert.equal(run.report.imageBytesUncompressed, expected, label);
  }
  const noInfo = runScript(t, { DOCKER_INFO: '' });
  assert.equal(noInfo.report.imageStore, 'unknown');
  // A failed build records no sizes and no store.
  const failed = runScript(t, { DOCKER_BUILD_EXIT: '1' });
  assert.equal(failed.report.imageBytes, null);
  assert.equal(failed.report.imageBytesUncompressed, null);
  assert.equal(failed.report.imageStore, 'unknown');
});

test('the Docker image uses the Node version of .nvmrc', () => {
  const version = fs.readFileSync('.nvmrc', 'utf8').trim();
  for (const [, image] of fs
    .readFileSync('Dockerfile', 'utf8')
    .matchAll(/^FROM (node:\S+)/gm))
    assert.equal(image, `node:${version}-alpine`);
});
