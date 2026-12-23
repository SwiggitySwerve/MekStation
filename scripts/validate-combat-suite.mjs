import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

import { pipeFilteredOutput } from './lib/known-validation-output.mjs';

const CHANGE_ID = 'add-battlemech-combat-validation-suite';
const CHANGE_PATH = `openspec/changes/${CHANGE_ID}`;
const SPEC_ID = 'combat-resolution';
const OPENSPEC_ARGS = ['tools/openspec/run.mjs', '1.14.0'];

const COMBAT_VALIDATION_TESTS = [
  'packages/engine/src/simulation/runner/__tests__/combatValidationCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatValidationRequirementCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatValidationScope.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/battlemechCombatCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatActionCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatAttackInvalidationCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatCriticalSlotHydrationCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatEventCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatIntegrationCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatPilotModifierApplicationCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatPilotSkillCatalog.contract.test.ts',
  'packages/engine/src/simulation/runner/__tests__/combatTerrainEnvironmentCatalog.contract.test.ts',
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

function run(label, command, args, options = {}) {
  console.log(`\n[combat-validation] ${label}`);

  const useShell = options.shellOnWindows && process.platform === 'win32';
  const child = spawn(command, args, {
    env: {
      ...process.env,
      BASELINE_BROWSER_MAPPING_IGNORE_OLD_DATA: 'true',
      BROWSERSLIST_IGNORE_OLD_DATA: 'true',
    },
    shell: useShell,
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

await run('Jest catalog and behavior coverage', process.execPath, [
  'node_modules/jest/bin/jest.js',
  '--runTestsByPath',
  ...COMBAT_VALIDATION_TESTS,
]);

await run(
  'Assert unresolved gap inventory baseline',
  'npx',
  [
    'tsx',
    'scripts/print-combat-validation-gaps.ts',
    '--format=summary',
    '--expect-total=0',
    '--expect-level=helper-only:0',
    '--expect-level=unsupported:0',
    '--expect-scope=aggregate:0',
    '--expect-scope=leaf:0',
    '--expect-section=damageAndDeath:0',
    '--expect-section=featureSupport:0',
    '--expect-section=ruleSupport:0',
    '--expect-section=validationScope:0',
  ],
  { shellOnWindows: true },
);

await run(
  'Assert exact unresolved leaf gap refs',
  'npx',
  [
    'tsx',
    'scripts/print-combat-validation-gaps.ts',
    '--format=refs',
    '--scope=leaf',
    '--expect-total=0',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-hot-load-inference',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-hot-load-inference',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-hot-load-mode-state-inference',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-hot-load-mode-state-inference',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-blue-shield-special-rules',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-unrepresented-explosive-metadata',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-hot-load-linked-ammo-inference',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-risc-laser-pulse-module-ambiguous-link',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-fuel-rac-hvac-incendiary-branches',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-fuel-incendiary-branches',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-blue-shield-special-rules',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-unrepresented-explosive-metadata',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-hot-load-linked-ammo-inference',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-risc-laser-pulse-module-ambiguous-link',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-fuel-rac-hvac-incendiary-branches',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-fuel-incendiary-branches',
    '--expect-no-ref=featureSupport.ammunitionCompatibility.unsupported-rotary-ac-10-20-ammo',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-link-network-lifecycle',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-active-probe-mode-authoring',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-ambiguous-fcs-allocation-authoring',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-ew-mode-authoring',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-stealth-mode-damage-lifecycle',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-dropship-secondary-hex',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-step-out-cfr',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-terrain-building-environment-fallout',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-secondary-fallout',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-variant-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-campaign-placement-authoring',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-clearing-sweeper-collateral-reset',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-hidden-reveal-detection',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-active-non-ground-triggers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-emp-effects',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-inferno-residual-controls',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-non-conventional-type-semantics',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-building-level-residual-cases',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-dropship-special-building-handling',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-grounded-dropship-cover-providers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-fuel-tank-damageable-cover-providers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-fuel-tank-elevation',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-hard-soft-building-cover-providers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-damageable-cover-hit-resolution-routing',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-industrial-zone-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-planted-field-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-elevation-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-combat-caller-option-propagation',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-underwater-depth-height-side-paths',
    '--expect-no-ref=pilotSkills.pilotModifierResolvers.heavy-lifter-throw-object-action-application',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.inarc-pod-event-replay-lifecycle',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.inarc-pod-brush-off-removal-lifecycle',
    '--expect-no-ref=featureSupport.canonicalPilotAbilityScope.bvdni',
    '--expect-no-ref=featureSupport.canonicalPilotAbilityScope.vdni',
    '--expect-no-ref=featureSupport.canonicalPilotAbilityScope.triple_core_processor',
    '--expect-no-ref=featureSupport.canonicalPilotAbilityScope.zweihander',
    '--expect-no-ref=featureSupport.canonicalPilotAbilityScope.boost_comm_implant',
    '--expect-no-ref=featureSupport.canonicalPilotAbilityScope.comm_implant',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-intervening-elevation-blocking',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-represented-encoded-damage-levels',
  ],
  { shellOnWindows: true },
);

await run(
  'Assert explicit non-BattleMech out-of-scope split',
  'npx',
  [
    'tsx',
    'scripts/print-combat-validation-gaps.ts',
    '--format=summary',
    '--level=out-of-scope',
    '--expect-total=155',
    '--expect-level=out-of-scope:155',
    '--expect-scope=aggregate:3',
    '--expect-scope=leaf:152',
    '--expect-section=actions:30',
    '--expect-section=damageAndDeath:6',
    '--expect-section=eventStream:16',
    '--expect-section=featureSupport:75',
    '--expect-section=lifecycleAndPsr:6',
    '--expect-section=pilotSkills:11',
    '--expect-section=ruleSupport:6',
    '--expect-section=validationScope:5',
    '--expect-ref=actions.physicalActionClassScope.battle-armor-vibro-claw',
    '--expect-ref=actions.physicalActionClassScope.protomek-physical',
    '--expect-ref=eventStream.nonBattleMechEventScope.swarm_damage',
    '--expect-ref=eventStream.nonBattleMechEventScope.vtol_crash_check',
    '--expect-ref=featureSupport.ammunitionCompatibility.non-battlemech-aerospace-capital-ammo',
    '--expect-ref=featureSupport.ammunitionCompatibility.non-battlemech-battle-armor',
    '--expect-ref=featureSupport.ammunitionCompatibility.non-battlemech-protomech',
    '--expect-ref=featureSupport.ammunitionCompatibility.unsupported-artillery-ammo',
    '--expect-ref=ruleSupport.movementEnhancements.supercharger-non-battlemech-side-paths',
    '--expect-ref=ruleSupport.terrainEnvironment.minefield-non-battlemech-sea-variants',
    '--expect-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-dropship-secondary-hex',
    '--expect-ref=ruleSupport.toHitModifiers.c3-equipment-network-formation',
    '--expect-ref=validationScope.knownLimitationsAndScope.non-battlemech-combat-system-split',
    '--expect-ref=validationScope.objectiveRequirements.non-battlemech-scope',
    '--expect-ref=validationScope.objectiveRequirements.physical-weapon-actions',
    '--expect-no-ref=pilotSkills.pilotModifierResolvers.heavy-lifter-carry-object-action-application',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-link-network-lifecycle',
    '--expect-no-ref=pilotSkills.pilotModifierResolvers.heavy-lifter-throw-object-action-application',
  ],
  { shellOnWindows: true },
);

await run(
  'Assert reviewer-readable unresolved leaf gap report',
  'npx',
  [
    'tsx',
    'scripts/print-combat-validation-gaps.ts',
    '--format=markdown',
    '--scope=leaf',
    '--expect-total=0',
    '--expect-level=helper-only:0',
    '--expect-level=unsupported:0',
    '--expect-scope=leaf:0',
    '--expect-section=damageAndDeath:0',
    '--expect-section=featureSupport:0',
    '--expect-section=ruleSupport:0',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-hot-load-inference',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-hot-load-inference',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-hot-load-mode-state-inference',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-hot-load-mode-state-inference',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-blue-shield-special-rules',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-unrepresented-explosive-metadata',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-hot-load-linked-ammo-inference',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-risc-laser-pulse-module-ambiguous-link',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-fuel-rac-hvac-incendiary-branches',
    '--expect-no-ref=damageAndDeath.criticalComponents.equipment-fuel-incendiary-branches',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-blue-shield-special-rules',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-unrepresented-explosive-metadata',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-hot-load-linked-ammo-inference',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-risc-laser-pulse-module-ambiguous-link',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-fuel-rac-hvac-incendiary-branches',
    '--expect-no-ref=damageAndDeath.criticalSlotEffects.equipment-fuel-incendiary-branches',
    '--expect-no-ref=featureSupport.ammunitionCompatibility.unsupported-rotary-ac-10-20-ammo',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-link-network-lifecycle',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-active-probe-mode-authoring',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-ambiguous-fcs-allocation-authoring',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-ew-mode-authoring',
    '--expect-no-ref=featureSupport.specialWeaponMechanics.artemis-stealth-mode-damage-lifecycle',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-dropship-secondary-hex',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-step-out-cfr',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-terrain-building-environment-fallout',
    '--expect-no-ref=ruleSupport.physicalLegalityGates.shared.displacement-domino-secondary-fallout',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-variant-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-campaign-placement-authoring',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-clearing-sweeper-collateral-reset',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-hidden-reveal-detection',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-active-non-ground-triggers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-emp-effects',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-inferno-residual-controls',
    '--expect-no-ref=ruleSupport.terrainEnvironment.minefield-non-conventional-type-semantics',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-building-level-residual-cases',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-dropship-special-building-handling',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-grounded-dropship-cover-providers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-fuel-tank-damageable-cover-providers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-fuel-tank-elevation',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-hard-soft-building-cover-providers',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-damageable-cover-hit-resolution-routing',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-industrial-zone-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-planted-field-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-elevation-side-paths',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-tacops-diagram-combat-caller-option-propagation',
    '--expect-no-ref=ruleSupport.terrainEnvironment.terrain-los-underwater-depth-height-side-paths',
  ],
  { shellOnWindows: true },
);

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
