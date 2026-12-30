#!/usr/bin/env node
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import {
  CHECKED_ENV,
  isHosted,
  runsEveryFile,
  spawnInSlot,
  withFewWorkers,
} from './local-run.mjs';
import { table } from './test-sections.mjs';

const require = createRequire(import.meta.url);
const { TEST_PACKAGES } = require('../../config/jest/test-packages.js');
const { sectionNames } = require('../../config/jest/test-sections.js');

const perfSensitiveTests = [
  'packages/engine/src/simulation/__tests__/simulation.test.ts',
  'packages/engine/src/simulation/__tests__/integration.test.ts',
  'packages/engine/src/simulation/__tests__/simulation-combat-integration.test.ts',
  'packages/engine/src/simulation/__tests__/swarm-pilot-skills-batch.test.ts',
  'packages/engine/src/simulation/__tests__/swarm-throughput.test.ts',
  'packages/engine/src/simulation/__tests__/scenarioGenerator.test.ts',
  'src/components/gameplay/__tests__/perfBudgets.test.tsx',
  // Stays in the package tests for its functional assertions; its broadcast
  // wall-clock budget is asserted only here (SIMULATION_PERF_ASSERTIONS=true).
  'packages/engine/src/lib/multiplayer/server/__tests__/fogOfWar.test.ts',
  'packages/server/src/lib/multiplayer/server/__tests__/campaignHostIntentServerTime.test.ts',
  'packages/server/src/lib/multiplayer/server/__tests__/MatchStoreStress.test.ts',
  'packages/server/src/lib/replay-library/__tests__/storedBvRepair.cost.test.ts',
];

const lanes = {
  // One lane per package: `npm run test:engine`, and so on. Together they run
  // every file of `npm test` once (config/jest/test-packages.js). Section names
  // right after the lane name run only those (config/jest/test-sections.js).
  ...Object.fromEntries(
    TEST_PACKAGES.map((name) => [
      name,
      { env: { TEST_PACKAGE: name }, args: ['jest', '--watchAll=false'] },
    ]),
  ),
  // `npm test`: every package.
  all: { env: {}, args: ['jest'] },
  stable: {
    env: {
      JEST_EXCLUDE_PERF_SENSITIVE: 'true',
    },
    args: ['jest', '--watchAll=false'],
  },
  // Whole-catalog suites, split out of `unit` by JEST_SPLIT_CORPUS
  // (config/jest/corpus-suites.js). CI runs them as their own project;
  // locally, `test:corpus` runs just those.
  corpus: {
    env: { JEST_SPLIT_CORPUS: 'true' },
    args: ['jest', '--selectProjects', 'corpus', '--watchAll=false'],
  },
  'perf-sensitive': {
    env: {
      SIMULATION_PERF_ASSERTIONS: 'true',
    },
    baseArgs: [
      'jest',
      '--selectProjects',
      'unit',
      '--watchAll=false',
      '--runInBand',
      '--runTestsByPath',
    ],
    isolatedPaths: perfSensitiveTests,
  },
};

export function buildLaneInvocations(lane, extraArgs = []) {
  const selectedLane = lanes[lane];

  if (!selectedLane) {
    return {
      exitCode: 1,
      error: `Unknown Jest lane "${lane ?? ''}". Expected one of: ${Object.keys(lanes).join(', ')}`,
    };
  }

  if (selectedLane.isolatedPaths) {
    // Each fixed file runs alone --runInBand; extra Jest args would conflict
    // with that loop, so refuse them instead of silently dropping them.
    if (extraArgs.length > 0) {
      return {
        exitCode: 2,
        error: `${lane} runs fixed files --runInBand; extra arguments are not supported: ${extraArgs.join(' ')}`,
      };
    }

    return {
      env: selectedLane.env,
      invocations: selectedLane.isolatedPaths.map((testPath) => ({
        label: testPath,
        args: [...selectedLane.baseArgs, testPath],
      })),
    };
  }

  const names = TEST_PACKAGES.includes(lane) ? sectionNames(lane) : [];
  const firstOther = extraArgs.findIndex((arg) => !names.includes(arg));
  const count = firstOther === -1 ? extraArgs.length : firstOther;
  if (count > 0) {
    return {
      env: {
        ...selectedLane.env,
        TEST_SECTIONS: extraArgs.slice(0, count).join(','),
      },
      invocations: [
        { args: [...selectedLane.args, ...extraArgs.slice(count)] },
      ],
    };
  }

  return {
    env: selectedLane.env,
    // Forward everything after the lane name (`npm run test:corpus -- ...`).
    invocations: [{ args: [...selectedLane.args, ...extraArgs] }],
  };
}

/**
 * Why a local run of a whole package or of everything may not start, or null.
 * It needs `--all`; a section, a path or hosted CI does not.
 */
export function wholeRunRefusal(lane, args, env = process.env) {
  const isWhole =
    [...TEST_PACKAGES, 'all', 'stable'].includes(lane) && runsEveryFile(args);
  if (!isWhole || args.includes('--all') || isHosted(env)) return null;
  const one = TEST_PACKAGES.includes(lane);
  return [
    `This would run every test${one ? ` of ${lane}` : ''}. Nothing ran.`,
    'Tests of what you changed: npm run test:changed',
    'One section:',
    ...table(one ? [lane] : TEST_PACKAGES),
    `All of them: add -- --all`,
  ].join('\n');
}

/**
 * Runs the installed Jest for `args`, a plan that starts with the word `jest`.
 * Not through npx, which costs time on each run and asks the registry for Jest
 * when it is not installed; here Node then says that it cannot find the module.
 */
function runJest([, ...args], env) {
  const command = [require.resolve('jest/bin/jest'), ...args];
  return spawnInSlot(process.execPath, command, {
    env: {
      ...process.env,
      ...env,
      // wholeRunRefusal already ran; jest.config.js must not ask again.
      [CHECKED_ENV]: '1',
    },
    stdio: 'inherit',
  });
}

function main(lane, args) {
  const refusal = wholeRunRefusal(lane, args);
  if (refusal) {
    console.error(refusal);
    return 2;
  }
  const extraArgs = args.filter((arg) => arg !== '--all');
  const plan = buildLaneInvocations(lane, extraArgs);

  if (plan.error) {
    console.error(plan.error);
    return plan.exitCode;
  }

  for (const invocation of plan.invocations) {
    if (invocation.label)
      console.log(`[jest-lane:${lane}] ${invocation.label}`);
    const result = runJest(
      isHosted() ? invocation.args : withFewWorkers(invocation.args),
      plan.env,
    );

    if (result.error) {
      console.error(result.error);
      return 1;
    }

    if (result.status !== 0) {
      return result.status ?? 1;
    }
  }

  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv[2], process.argv.slice(3)));
}
