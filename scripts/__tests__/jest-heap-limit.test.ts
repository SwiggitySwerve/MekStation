import { spawnSync } from 'node:child_process';

// `PATH` is empty so that the run takes no test slot from this machine.
const child = "console.log(process.env.NODE_OPTIONS ?? 'none')";
const script = `
  import { spawnInSlot } from './scripts/jest/local-run.mjs';
  const run = spawnInSlot(process.execPath, ['-e', ${JSON.stringify(child)}]);
  process.stdout.write(run.stdout);
`;

function optionsOfARun(env: Record<string, string>) {
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', script],
    { env: { NODE_ENV: 'test', PATH: '', ...env }, encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

it.each<[string, Record<string, string>, string]>([
  ['a local run', {}, '--max-old-space-size=900'],
  [
    'a local run with other options',
    { NODE_OPTIONS: '--no-warnings' },
    '--no-warnings --max-old-space-size=900',
  ],
  [
    'a run that sets its own limit',
    { NODE_OPTIONS: '--max-old-space-size=4096' },
    '--max-old-space-size=4096',
  ],
  ['hosted CI', { CI: 'true' }, 'none'],
])('gives %s its memory limit', (_name, env, expected) => {
  expect(optionsOfARun(env)).toBe(expected);
});
