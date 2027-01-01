#!/usr/bin/env node
/** A short feedback loop before and after changing a battle or campaign action. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { spawnInSlot } from './local-run.mjs';

const battle = [
  'packages/engine/src/engine/__tests__/sequencedInteractive.test.ts',
  'packages/engine/src/engine/__tests__/InteractiveSession.movement.validation.test.ts',
  'packages/engine/src/engine/__tests__/InteractiveSession.sequencedVolley.test.ts',
];
const campaign = [
  'src/__tests__/integration/campaignRestock.test.ts',
  'src/__tests__/integration/paidTrainingLostAnswer.test.ts',
];

// Use the production socket, save and restart paths only for delivery changes.
const delivery = [
  'src/stores/campaign/__tests__/campaignOutcomeDuringFailedCommit.test.ts',
  'packages/server/src/lib/multiplayer/server/__tests__/combatReconnectSocket.test.ts',
  'packages/server/src/lib/multiplayer/server/__tests__/ServerMatchHost.generationRecovery.test.ts',
  'packages/server/src/lib/multiplayer/server/__tests__/campaignGuestViews.socket.test.ts',
  'src/__tests__/integration/handleRoomCodeGuestJoin.guestMirror.test.ts',
  'packages/server/src/__tests__/api/campaigns/campaignCommandsRoute.liveHost.test.ts',
  'src/__tests__/integration/lateTradeSave.test.ts',
];

export function mechanicsFiles(args) {
  if (args.length === 0) return [...battle, ...campaign];
  if (args.length === 1 && args[0] === 'battle') return battle;
  if (args.length === 1 && args[0] === 'campaign') return campaign;
  if (args.length === 1 && args[0] === 'delivery') return delivery;
  throw new Error(
    'Usage: npm run test:mechanics [-- battle|campaign|delivery]',
  );
}

/** Jest can exit zero when only some requested files or tests ran. */
export function verifyMechanics(files, output) {
  if (!output?.trim()) throw new Error('Jest produced no report');
  const report = JSON.parse(output);
  if (!report.success) throw new Error('Jest reported a failure');
  for (const file of files) {
    const result = report.testResults.find(
      ({ name }) => name === path.resolve(file),
    );
    if (
      result?.status !== 'passed' ||
      !result.assertionResults?.length ||
      !result.assertionResults.every(({ status }) => status === 'passed')
    ) {
      throw new Error(`Incomplete or failed mechanics check in ${file}`);
    }
  }
}

function main(args) {
  const files = mechanicsFiles(args);
  const require = createRequire(import.meta.url);
  // One process shares startup and transformation work. Keep Jest's diagnostics
  // live on stderr. Only its machine-readable report goes to stdout.
  const result = spawnInSlot(
    process.execPath,
    [
      require.resolve('jest/bin/jest'),
      '--selectProjects',
      'unit',
      '--runInBand',
      '--bail=1',
      '--json',
      '--runTestsByPath',
      ...files,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) return result.status ?? 1;
  verifyMechanics(files, result.stdout);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
