import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

import { pipeFilteredOutput } from './lib/known-validation-output.mjs';

const CHANGE_ID = 'add-battlemech-combat-validation-suite';
const CHANGE_PATH = `openspec/changes/${CHANGE_ID}`;
const SPEC_ID = 'combat-resolution';
const OPENSPEC_ARGS = ['tools/openspec/run.mjs', '1.14.0'];

const COMBAT_VALIDATION_TESTS = [
  'packages/engine/src/simulation/__tests__/knownLimitations.test.ts',
  'packages/engine/src/simulation/runner/__tests__/battlemechCombatCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/atlasHydration.test.ts',
  'packages/engine/src/simulation/runner/__tests__/criticalHitEvents.test.ts',
  'packages/engine/src/simulation/runner/__tests__/criticalSlotHydrationBoundary.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/damageLifecycle.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/designatorMarkerLifecycle.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/ejectionLifecycle.integration.test.ts',
  'packages/engine/src/simulation/runner/__tests__/groundObjectActions.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/heatEvents.test.ts',
  'packages/engine/src/simulation/runner/__tests__/heatEnvironmentParity.behavior.test.ts',
  'packages/engine/src/simulation/runner/phases/__tests__/heatPhaseCalculations.test.ts',
  'packages/engine/src/simulation/runner/__tests__/matchTerminalState.test.ts',
  'packages/engine/src/simulation/runner/__tests__/movementPhase.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/physicalAttackRunner.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/physicalWeaponCatalogBoundary.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/psrPhase.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/SimulationRunner.gameCreated.test.ts',
  'packages/engine/src/simulation/runner/__tests__/simulationRunnerTerminalParity.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/torsoTwistState.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/weaponAttackEvents.test.ts',
  'packages/engine/src/simulation/runner/__tests__/weaponAttackIndirectFire.test.ts',
  'packages/engine/src/simulation/runner/__tests__/weaponAttackInvalidation.behavior.test.ts',
  'packages/engine/src/simulation/runner/phases/__tests__/weaponAttackPartialCover.test.ts',
  'packages/engine/src/simulation/runner/__tests__/weaponAttackToHitModifiers.behavior.test.ts',
  'packages/engine/src/simulation/runner/__tests__/withdrawalIntentBoundary.behavior.test.ts',
  'packages/engine/src/simulation/__tests__/scenarioObjectiveEngine.integration.test.ts',
  'packages/engine/src/simulation/__tests__/simulation-combat-integration.test.ts',
  'src/__tests__/unit/utils/gameplay/lineOfSight.test.ts',
  'src/components/gameplay/TacticalActionDock/commands/__tests__/physicalAttackCommands.test.ts',
  'src/hooks/gameplay/__tests__/usePhaseQueueProjection.test.ts',
  'packages/engine/src/simulation/__tests__/wireBotAiHelpersAndCapstone.smoke.test.ts',
  'packages/engine/src/utils/gameplay/c3Network/__tests__/automaticFormation.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/battlemechPhysicalCombat.behavior.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/combatImmobility.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/criticalHitResolution.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/damageDispatch.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/damagePipeline.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/electronicWarfare.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/fallMechanics.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/gameSessionGoProne.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/gameSessionMovementEnhancements.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/gameSessionPSR.quirks.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/groundObjectActions.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/heat.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/heatSystem.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/heatCriticalDamage.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/indirectFire.narc.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/pilotingSkillRolls.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/quirkModifiers.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/resolveHeatPhase.test.ts',
  'packages/engine/src/utils/gameplay/damage/__tests__/headDamageCap.test.ts',
  'packages/engine/src/utils/gameplay/damage/__tests__/pilotConsciousness.test.ts',
  'packages/engine/src/utils/gameplay/movement/__tests__/battlemechMovementTerrain.behavior.test.ts',
  'packages/engine/src/utils/gameplay/movement/__tests__/reachable.test.ts',
  'packages/engine/src/utils/gameplay/pilotingSkillRolls/__tests__/factoryReasonCode.test.ts',
  'packages/engine/src/utils/gameplay/pilotingSkillRolls/__tests__/getPSRReasonCategory.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/physicalAttacks.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/spaModifiers.test.ts',
  'packages/engine/src/utils/gameplay/spaModifiers/__tests__/abilityModifiers.regression.test.ts',
  'packages/engine/src/utils/gameplay/spaModifiers/__tests__/canonicalize.test.ts',
  'packages/engine/src/utils/gameplay/spaModifiers/__tests__/populateAttackerDesignations.test.ts',
  'packages/engine/src/utils/gameplay/spaModifiers/__tests__/weaponSpecialists.regression.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/specialWeaponMechanics.test.ts',
  'packages/engine/src/utils/gameplay/toHit/__tests__/battlemechToHitModifierSupport.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/gameSessionMinefields.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/unitStateExtension.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/unitImmobility.test.ts',
  'packages/engine/src/utils/gameplay/__tests__/weaponDataWiring.test.ts',
];

function run(label, command, args) {
  console.log(`\n[combat-validation] ${label}`);

  const child = spawn(command, args, {
    env: {
      ...process.env,
      BASELINE_BROWSER_MAPPING_IGNORE_OLD_DATA: 'true',
      BROWSERSLIST_IGNORE_OLD_DATA: 'true',
    },
    stdio: ['inherit', 'pipe', 'pipe'],
  });

  pipeFilteredOutput(child.stdout, process.stdout);
  pipeFilteredOutput(child.stderr, process.stderr);

  return new Promise((resolve) => {
    child.on('error', (error) => {
      console.error(error);
      process.exit(1);
    });

    child.on('exit', (code, signal) => {
      if (signal) {
        process.kill(process.pid, signal);
        return;
      }

      if (code !== 0) {
        process.exit(code ?? 1);
      }

      resolve();
    });
  });
}

await run('Jest equipment data and behavior coverage', process.execPath, [
  'node_modules/jest/bin/jest.js',
  '--runTestsByPath',
  ...COMBAT_VALIDATION_TESTS,
]);

if (existsSync(CHANGE_PATH)) {
  await run('OpenSpec strict validation', process.execPath, [
    ...OPENSPEC_ARGS,
    'validate',
    CHANGE_ID,
    '--strict',
  ]);
} else {
  await run('OpenSpec strict validation', process.execPath, [
    ...OPENSPEC_ARGS,
    'validate',
    SPEC_ID,
    '--type',
    'spec',
    '--strict',
  ]);
}
