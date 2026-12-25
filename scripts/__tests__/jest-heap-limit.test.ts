import { spawnSync } from 'node:child_process';

// `PATH` is empty so that the run takes no test slot from this machine.
const child = "console.log(process.env.NODE_OPTIONS ?? 'none')";
const script = (code: string) => `
  import { spawnInSlot } from './scripts/jest/local-run.mjs';
  const run = spawnInSlot(process.execPath, ['-e', ${JSON.stringify(code)}]);
  process.stdout.write(run.stdout);
`;

function run(code: string, env: Record<string, string>) {
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', script(code)],
    { env: { NODE_ENV: 'test', PATH: '', ...env }, encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(result.stderr);
  return result;
}

it.each<[string, Record<string, string>, string]>([
  ['a local run', {}, '--max-old-space-size=1500'],
  [
    'a local run with other options',
    { NODE_OPTIONS: '--no-warnings' },
    '--no-warnings --max-old-space-size=1500',
  ],
  [
    'a run that sets its own limit',
    { NODE_OPTIONS: '--max-old-space-size=4096' },
    '--max-old-space-size=4096',
  ],
  [
    'a run with MEK_JEST_HEAP_MB',
    { MEK_JEST_HEAP_MB: '3000' },
    '--max-old-space-size=3000',
  ],
  ['a run with MEK_JEST_HEAP_MB=0', { MEK_JEST_HEAP_MB: '0' }, 'none'],
  ['hosted CI', { CI: 'true' }, 'none'],
])('gives %s its memory limit', (_name, env, expected) => {
  expect(run(child, env).stdout.trim()).toBe(expected);
});

it('names the setting when a limited run fails, and only then', () => {
  const setting = 'MEK_JEST_HEAP_MB=4000 raises it';
  expect(run('process.exit(1)', {}).stderr).toContain(setting);
  expect(run('process.exit(1)', { CI: 'true' }).stderr).toBe('');
  expect(run('process.exit(0)', {}).stderr).toBe('');
});
