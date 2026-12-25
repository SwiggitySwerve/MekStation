/**
 * Browser tests by screen: `npm run test:e2e -- --flow <id>` runs the specs of
 * one flow of config/playwright/shared-flows.json.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const LOCAL_WORKERS = '--workers=2';
/** Options that choose the tests themselves, or run none. */
const CHOOSES =
  /^(?:-g|--(?:grep|project|list|ui|ui-host|ui-port|last-failed|only-changed|test-list|help)(?:=.*)?)$/;
/**
 * Options that read the next argument as their value, when it does not start
 * with a dash, so that argument is not a spec.
 */
const TAKES_VALUE =
  /^(?:-[cjGu]|--(?:config|workers|reporter|add-reporter|output|retries|timeout|repeat-each|max-failures|global-timeout|shard|trace|grep-invert|test-list-invert|last-failed-file|browser|tsconfig|run-agents|update-source-method|update-snapshots|debug|shuffle))$/;

const { flows } = JSON.parse(
  readFileSync(
    new URL('../../config/playwright/shared-flows.json', import.meta.url),
    'utf8',
  ),
);

export const flowList = () =>
  flows.map(({ id, specs }) => `  ${id.padEnd(34)}${specs.length} specs`);

/** The flows whose source or specs hold one of `files`. */
export const flowsFor = (files) =>
  flows
    .filter(({ paths, specs }) =>
      files.some(
        (file) =>
          specs.includes(file) ||
          paths.some((pattern) => path.posix.matchesGlob(file, pattern)),
      ),
    )
    .map(({ id }) => id);

/**
 * Playwright's arguments with `--flow <id>` replaced by its specs, or a
 * `refusal`: on a local machine every spec runs only with `--all`.
 */
export function planLocalRun(args, hosted) {
  const at = args.indexOf('--flow');
  if (at !== -1) {
    const flow = flows.find(({ id }) => id === args[at + 1]);
    if (!flow) return { refusal: `"${args[at + 1] ?? ''}" is not a flow:` };
    const others = args.toSpliced(at, 2);
    const workers =
      hosted || others.some((arg) => /^(?:-j|--workers)/.test(arg))
        ? []
        : [LOCAL_WORKERS];
    return { args: [...others, ...flow.specs, ...workers] };
  }
  const chooses = args.some(
    (arg, i) =>
      CHOOSES.test(arg) ||
      (i > 0 && !arg.startsWith('-') && !TAKES_VALUE.test(args[i - 1])),
  );
  if (args[0] === 'test' && !chooses && !hosted && !args.includes('--all'))
    return {
      refusal:
        'This would run every browser test. Nothing ran. Name a spec, add -- --all, or add -- --flow with one of:',
    };
  return { args: args.filter((arg) => arg !== '--all') };
}
