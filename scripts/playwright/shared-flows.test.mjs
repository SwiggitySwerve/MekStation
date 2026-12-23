import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  CI_SUITES,
  NIGHTLY_GREP_INVERT,
  PR_TASK_TIMEOUT_MS,
  prCensusArgs,
  prTaskArgs,
  suitesForDataSpecs,
} from './ci-e2e-plan.mjs';
import {
  SHARED_FLOWS,
  flowSpecsForChanges,
  nightlyFlowHits,
} from './shared-flows.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const map = JSON.parse(fs.readFileSync(path.join(root, SHARED_FLOWS), 'utf8'));
const flow = (id) => map.flows.find((entry) => entry.id === id);
const specsOf = (...ids) =>
  [...new Set(ids.flatMap((id) => flow(id).specs))].sort();
const prSelectable = new Set(
  map.flows.filter(({ tier }) => tier === 'pr').flatMap(({ specs }) => specs),
);
const tracked = execFileSync('git', ['-C', root, 'ls-files', '-z'], {
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
})
  .split('\0')
  .filter(Boolean);
// Every live spec no PR-tier flow lists: the by-design list, nightly-tier
// flows and env-gated tooling.
const nightlyOnly = tracked.filter(
  (file) => /^e2e\/.*\.spec\.ts$/.test(file) && !prSelectable.has(file),
);

// @spec openspec/specs/campaign-combat-loop/spec.md
test('Solo campaign changes select the operations, custom design and recovery journeys', () => {
  const journeys = [
    'e2e/campaign-solo-operations.spec.ts',
    'e2e/campaign-solo-custom-journey.spec.ts',
    'e2e/campaign-solo-recovery.spec.ts',
  ];
  for (const file of [
    'src/pages/gameplay/campaigns/[id]/operations.tsx',
    'src/pages/api/campaigns/[id]/solo.ts',
    'src/pages-modules/gameplay/campaigns/solo/useSoloOperations.ts',
    'packages/server/src/pages-modules/api/soloCampaignCommands.ts',
    'packages/server/src/pages-modules/api/legacySoloWorkspaceGuard.ts',
    'src/components/gameplay/soloDesk/deployment/SoloDeploymentForm.tsx',
    'src/components/gameplay/soloBattle/SoloBattleBoard.tsx',
    'src/components/gameplay/overlays/FiringArcOverlay.tsx',
    'src/components/gameplay/soloReview/SoloBattleReview.tsx',
    'packages/server/src/lib/campaign/authority/soloCampaign.ts',
    'packages/server/src/lib/campaign/battle/soloSettlement.ts',
    'packages/play/src/lib/campaign/recovery/soloWorkshop.ts',
    'packages/play/src/lib/campaign/repair/repairQueueBuilder.ts',
    'packages/play/src/lib/campaign/processors/repairProgressProcessor.ts',
    'packages/server/src/services/campaignPersistence/SoloOperationStore.ts',
    'packages/engine/src/types/campaign/SoloOperations.ts',
    'scripts/phase4/convertedSoloCopy.stdin.ts',
    'e2e/helpers/convertedSoloCompany.ts',
    'e2e/helpers/soloCampaignSettlement.ts',
    'e2e/helpers/soloCustomJourney.ts',
  ]) {
    const selected = flowSpecsForChanges(map, [file]).specs;
    for (const journey of journeys) {
      assert.ok(selected.includes(journey), file + ' should select ' + journey);
    }
  }
  for (const journey of journeys) {
    assert.deepEqual(flowSpecsForChanges(map, [journey]).specs, [journey]);
  }
  const testOnly = flowSpecsForChanges(map, [
    'packages/server/src/lib/campaign/battle/__tests__/soloSettlement.test.ts',
  ]);
  assert.ok(!testOnly.specs.some((spec) => journeys.includes(spec)));
});

// @spec openspec/specs/campaign-combat-loop/spec.md
test('solo modules moved out of the solo folders select the journey from either path, and their neighbours do not', () => {
  const spec = 'e2e/campaign-solo-operations.spec.ts';
  // Detect Changes diffs with --no-renames: an edit or deletion lists one
  // path and a move lists both, so each old and new path must select alone.
  for (const file of [
    'src/components/gameplay/soloBattle/soloBattleWeaponForecast.ts',
    'packages/engine/src/lib/gameplay/soloBattleWeaponForecast.ts',
    'src/components/gameplay/soloReview/soloReplayOpening.ts',
    'src/hooks/replay/soloReplayOpening.ts',
    'src/components/gameplay/soloBattle/soloBattleBoard.model.ts',
    'packages/engine/src/lib/gameplay/soloRoster.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]),
      {
        flows: [{ id: 'campaign-solo-operations', file }],
        specs: specsOf('campaign-solo-operations'),
        dropped: [],
      },
      file,
    );
  }
  for (const file of [
    'packages/engine/src/lib/gameplay/preBattleSessionBuilder.ts',
    'src/hooks/replay/useSharedReplayPlayer.ts',
  ])
    assert.ok(!flowSpecsForChanges(map, [file]).specs.includes(spec), file);
});

// @spec openspec/specs/campaign-combat-loop/spec.md
test('the shared roster and attack projections select the solo and interactive journeys', () => {
  const ids = ['campaign-solo-operations', 'gm-intervention-tactical-command'];
  for (const file of [
    'packages/engine/src/utils/gameplay/adaptedUnitProjection.ts',
    'packages/engine/src/utils/gameplay/combatProjection.committedAttack.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]),
      {
        flows: ids.map((id) => ({ id, file })),
        specs: specsOf(...ids),
        dropped: [],
      },
      file,
    );
  }
  const neighbour =
    'packages/engine/src/utils/gameplay/combatProjection.state.ts';
  const { flows } = flowSpecsForChanges(map, [neighbour]);
  assert.ok(!flows.some(({ id }) => ids.includes(id)), neighbour);
});

test('a save-dialog change selects the save, open and editor flows and nothing else', () => {
  const { flows, specs, dropped } = flowSpecsForChanges(map, [
    'src/components/customizer/dialogs/SaveUnitDialog.tsx',
  ]);
  assert.deepEqual(
    flows.map(({ id }) => id),
    ['editor-commit', 'unit-open', 'unit-save-load'],
  );
  assert.deepEqual(
    specs,
    specsOf('editor-commit', 'unit-open', 'unit-save-load'),
  );
  assert.ok(specs.includes('e2e/campaign-customizer-handoff.spec.ts'));
  assert.deepEqual(dropped, []);
});

test('a critical-slot notice change selects both editor-commit and unit-save-load', () => {
  const ids = flowSpecsForChanges(map, [
    'packages/engine/src/services/units/unitLoaderService/criticalSlotEquipment.ts',
  ]).flows.map(({ id }) => id);
  assert.ok(ids.includes('editor-commit') && ids.includes('unit-save-load'));
});

test("#3590's movement-rule change selects movement-rules", () => {
  const { flows, specs } = flowSpecsForChanges(map, [
    'packages/engine/src/utils/gameplay/movement/__tests__/intentRouting.test.ts',
    'packages/engine/src/utils/gameplay/movement/intentRouting.ts',
  ]);
  assert.deepEqual(flows, [
    {
      id: 'movement-rules',
      file: 'packages/engine/src/utils/gameplay/movement/intentRouting.ts',
    },
  ]);
  assert.deepEqual(specs, specsOf('movement-rules'));
});

test('each #3611 runtime change independently selects the three movement journeys', () => {
  const specs = [
    'e2e/battle-view-3d.spec.ts',
    'e2e/playable-command-feature-screens.spec.ts',
    'e2e/tactical-command-journey.spec.ts',
  ];
  for (const file of [
    'src/components/gameplay/pages/gameSession/GameSessionPage.movementIntent.ts',
    'packages/engine/src/engine/adapters/CompendiumAdapter.turnRules.ts',
    'src/stores/useGameplayStore.movementIntent.ts',
  ]) {
    assert.deepEqual(flowSpecsForChanges(map, [file]), {
      flows: [{ id: 'movement-rules', file }],
      specs,
      dropped: [],
    });
  }
});

test('movement inputs, reachable hexes, composer and commit each trigger movement-rules', () => {
  for (const file of [
    'packages/engine/src/engine/adapters/CompendiumAdapter.movementProfiles.ts',
    'packages/engine/src/utils/gameplay/hexGrid.ts',
    'packages/engine/src/utils/gameplay/hexMath.ts',
    'packages/engine/src/utils/gameplay/terrainMovementCost.ts',
    'packages/engine/src/utils/gameplay/tacticalMapProjection.ts',
    'src/components/gameplay/HexMapDisplay/HexCell.movementOptionSummaries.ts',
    'src/components/gameplay/pages/gameSession/GameSessionPage.movementIntent.hook.ts',
    'src/components/gameplay/MovementIntentComposer/CostLedger.tsx',
    'src/components/gameplay/MovementIntentComposer/posturePaletteSource.ts',
    'src/components/gameplay/overlays/FacingPickerOverlay.tsx',
    'src/stores/useGameplayStore.movementPlan.ts',
    'packages/engine/src/utils/gameplay/gameSessionCore.movement.ts',
    'packages/engine/src/utils/gameplay/gameSessionMovementTerrain.ts',
    'packages/engine/src/utils/gameplay/gameEvents/movementDeclared.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]).specs,
      specsOf('movement-rules'),
      file,
    );
  }
});

test('movement and GM command flows share one copy of the tactical journey', () => {
  for (const file of [
    'packages/engine/src/engine/InteractiveSession.actions.movement.ts',
    'src/components/gameplay/TacticalActionDock/commands/movementTraversalCommands.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]).specs,
      specsOf('gm-intervention-tactical-command', 'movement-rules'),
      file,
    );
  }
});

test('display details, other movement domains and non-app files skip movement-rules', () => {
  for (const file of [
    'src/components/gameplay/HexMapDisplay/HexCell.movementReachBadge.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.movementOptionRows.tsx',
    'packages/engine/src/utils/gameplay/tacticalMapProjection.movementFormatting.ts',
    'src/components/gameplay/MovementIntentComposer/composer.types.ts',
    'src/components/gameplay/MovementIntentComposer/CostLedger.stories.tsx',
    'src/components/gameplay/MovementIntentComposer/__tests__/CostLedger.test.tsx',
    'src/components/gameplay/pages/gameSession/GameSessionPage.movement.test-helpers.ts',
    'packages/engine/src/utils/gameplay/movement/__tests__/commitValidation.turning.test.ts',
    'packages/engine/src/utils/gameplay/aerospace/movement.ts',
    'packages/engine/src/utils/gameplay/toHit/movementModifiers.ts',
    'packages/engine/src/utils/construction/mechMovement.ts',
    'packages/engine/src/simulation/runner/phases/movement.ts',
    'src/hooks/replay/useReplayMovementAnimations.ts',
  ]) {
    const { flows } = flowSpecsForChanges(map, [file]);
    assert.ok(!flows.some(({ id }) => id === 'movement-rules'), file);
  }
});

// The Tabletop board is the default play view: tactical-command-journey picks
// its raised tops, walls, models and fogged contacts, battle-view-3d clicks
// every map control (minimap included) in Tabletop and returns from Orbit to
// it, and combat-turn-rail-regression opens a real game on it.
const TABLETOP_SPECS = [
  'e2e/battle-view-3d.spec.ts',
  'e2e/combat-turn-rail-regression.spec.ts',
  'e2e/tactical-command-journey.spec.ts',
];

test('tabletop board, miniature, minimap, terrain art and viewer fog owners select the tabletop journeys', () => {
  for (const file of [
    'src/components/gameplay/tabletop/TabletopTile.tsx',
    'src/components/gameplay/tabletop/sceneryPopulate.ts',
    'src/components/gameplay/tabletop/TabletopLabels.tsx',
    'src/components/gameplay/sprites/MechMiniature.tsx',
    'src/components/gameplay/sprites/mechMiniatureProfiles.ts',
    'src/components/gameplay/minimap/MinimapTabletopBoard.tsx',
    'src/components/gameplay/minimap/useMinimapInteractions.ts',
    'src/components/gameplay/terrain/TerrainCartography.model.ts',
    'src/components/gameplay/terrain/TerrainArtLayer.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.tabletop.tsx',
    'src/components/gameplay/HexMapDisplay/TabletopContext.tsx',
    'src/components/gameplay/HexMapDisplay/tabletopProjection.ts',
    'src/components/gameplay/HexMapDisplay/useTabletopCursor.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.boardSurroundTabletopLayer.tsx',
    'src/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor.tsx',
    // Shared board files that branch on Tabletop mode: tile picks, the
    // camera turns and the Tabletop projection.
    'src/components/gameplay/HexMapDisplay/HexCell.tsx',
    'src/components/gameplay/HexMapDisplay/HexCell.terrainBadges.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.layers.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.boardSurroundLayer.tsx',
    'src/components/gameplay/HexMapDisplay/Overlays.tsx',
    'src/components/gameplay/HexMapDisplay/projection.ts',
    'src/components/gameplay/HexMapDisplay/useMapInteraction.ts',
    'src/components/gameplay/HexMapDisplay/useMapInteraction.camera.ts',
    'src/components/gameplay/HexMapDisplay/useMapLayerState.ts',
    'src/components/gameplay/UnitToken/UnknownContact.tsx',
    'src/components/gameplay/fogVisibility.ts',
    'packages/engine/src/utils/gameplay/viewerVisibility.ts',
    'packages/engine/src/utils/gameplay/visibility.ts',
    // The token fog rules fogVisibility and projection read: which contacts
    // the journey's camera turns may draw or pick, and where.
    'packages/engine/src/utils/gameplay/viewerTokenVisibility.ts',
    'e2e/helpers/tabletopPickGeometry.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]),
      {
        flows: [{ id: 'tabletop-board', file }],
        specs: TABLETOP_SPECS,
        dropped: [],
      },
      file,
    );
  }
  // Already a battle-view-3d input; it now selects both rows.
  const symbols = 'src/components/gameplay/terrain/TerrainSymbolBodies.tsx';
  assert.deepEqual(
    flowSpecsForChanges(map, [symbols]).flows.map(({ id }) => id),
    ['battle-view-3d', 'tabletop-board'],
  );
  for (const file of [
    'src/components/gameplay/tabletop/__tests__/sceneryPopulate.test.ts',
    'src/components/gameplay/HexMapDisplay/HexCell.badgeStack.tsx',
    'src/components/gameplay/HexMapDisplay/HexCell.movementOptionSummaries.ts',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.isometricSceneLayer.tsx',
    'src/components/gameplay/HexMapDisplay/useMapInteraction.refs.ts',
    'packages/engine/src/utils/gameplay/fogEventProjection.ts',
    'src/components/gameplay/UnitToken/UnitTokenForType.tsx',
  ]) {
    const { flows } = flowSpecsForChanges(map, [file]);
    assert.ok(!flows.some(({ id }) => id === 'tabletop-board'), file);
  }
  // Only the fixed tactical-map-visual-smoke asserts these: fogged-contact
  // target hexes (data-combat-target-visibility) and the manual zoom cap,
  // which no PR journey reaches (the default fit stops at its own cap).
  for (const file of [
    'packages/engine/src/utils/gameplay/combatProjection.targeting.ts',
    'src/components/gameplay/HexMapDisplay/useMapInteraction.constants.ts',
  ]) {
    assert.deepEqual(flowSpecsForChanges(map, [file]).flows, [], file);
  }
});

test('the tactical map harness frame and scenario switch select only the journey that loads it', () => {
  // tactical-command-journey loads the default /e2e/tactical-map scenario for
  // its Tabletop picks; the fixed smoke covers the harness's other scenarios.
  for (const file of [
    'src/testing/TacticalMapE2EHarness.tsx',
    'src/testing/tactical-map.e2e-harness-config.ts',
    'src/testing/tactical-map.tabletop-urban-scenario.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]),
      {
        flows: [{ id: 'tactical-map-harness', file }],
        specs: ['e2e/tactical-command-journey.spec.ts'],
        dropped: [],
      },
      file,
    );
  }
  for (const file of [
    'src/testing/__tests__/TacticalMapE2EHarness.layout.test.tsx',
    'src/testing/__tests__/tactical-map.tabletop-urban-scenario.test.ts',
    'src/testing/__tests__/tactical-map.combat-scenarios.07-arcs.cases.ts',
  ]) {
    assert.deepEqual(flowSpecsForChanges(map, [file]).flows, [], file);
  }
});

test('map controls split out of HexMapDisplay.controls and the map tools tray select battle-view-3d', () => {
  for (const file of [
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.viewControls.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.controlParts.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.layerToggles.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.controlIcons.tsx',
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.projectionControls.ts',
    'src/components/gameplay/GameplayLayout.mapTools.tsx',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]),
      {
        flows: [{ id: 'battle-view-3d', file }],
        specs: ['e2e/battle-view-3d.spec.ts'],
        dropped: [],
      },
      file,
    );
  }
});

test('record-sheet view helpers select their PR-tier sheet journeys', () => {
  assert.deepEqual(
    flowSpecsForChanges(map, ['e2e/helpers/recordSheetViews.ts']),
    {
      flows: ['print-record-sheet', 'record-sheet-offline'].map((id) => ({
        id,
        file: 'e2e/helpers/recordSheetViews.ts',
      })),
      specs: specsOf('print-record-sheet', 'record-sheet-offline'),
      dropped: [],
    },
  );
  const { flows, specs } = flowSpecsForChanges(map, [
    'e2e/helpers/keyboardNavigation.ts',
  ]);
  assert.deepEqual(
    flows.map(({ id }) => id),
    ['print-record-sheet'],
  );
  assert.ok(specs.includes('e2e/customizer-sheet-accessibility.spec.ts'));
});

// @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
// @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md
test('saved-design comparison, files, eligibility and fighter guidance select the designer journey', () => {
  const journey = 'e2e/designer-journey.spec.ts';
  const only = (file) => ({
    flows: [{ id: 'designer-journey', file }],
    specs: [journey],
    dropped: [],
  });
  // Owners no other flow lists select the journey alone.
  for (const file of [
    'src/components/compare/DesignDiffView.tsx',
    'src/components/compare/DesignDiffView.module.css',
    'src/components/compare/DesignComparePickers.tsx',
    'src/components/pages/compare/ComparePage.components.tsx',
    'src/components/units/UnitDesignDownloads.tsx',
    'src/components/units/SavedDesignEligibility.tsx',
    'src/pages/compare/index.tsx',
    'src/pages/api/catalog.ts',
    'src/pages/compendium/units/[id].tsx',
    'packages/server/src/pages-modules/api/catalogRoute.ts',
    'packages/server/src/pages-modules/api/customDesignEligibilityRoute.ts',
    'src/pages-modules/compare/compareFetch.ts',
    'src/pages-modules/compare/designCompareLoader.ts',
    'src/pages-modules/units/OpenDesignButton.tsx',
    'src/pages-modules/units/UnitComparisonLink.tsx',
    'src/hooks/units/useSavedDesignEligibility.ts',
    'src/components/common/MobileBottomNav.tsx',
    'e2e/fixtures/unit-library-import.pinned.json',
  ])
    assert.deepEqual(flowSpecsForChanges(map, [file]), only(file), file);
  for (const file of [
    'src/pages-modules/units/UnitImportDialog.tsx',
    'src/pages-modules/units/useUnitImport.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]).specs,
      specsOf('unit-import', 'designer-journey'),
    );
  }
  // Shared owners keep their flows and add the journey.
  for (const file of [
    'src/pages/units/[id].tsx',
    'src/pages/units/index.tsx',
    'src/pages/api/units/import.ts',
    'src/pages/api/units/custom/index.ts',
    'src/pages/api/units/custom/[id].ts',
    'src/pages/api/units/custom/[id]/eligibility.ts',
    'src/pages/api/units/custom/[id]/versions/[version].ts',
    'packages/server/src/services/units/savedDesignEligibility.ts',
    'packages/engine/src/services/units/unitDesignExport.ts',
    'packages/engine/src/services/units/unitDesignExportReadBack.ts',
    'packages/engine/src/services/conversion/MTFExportService.ts',
    'packages/engine/src/services/conversion/BlkExportVehicle.ts',
    'packages/engine/src/services/conversion/BlkExportServiceCore.writers.ts',
    'packages/engine/src/types/unit/SavedDesignEligibility.ts',
    'packages/engine/src/stores/unitSaveLineage.ts',
    'packages/server/src/lib/campaign/authority/soloEnrollment.ts',
    'src/components/customizer/aerospace/AerospaceArmorTab.tsx',
    'src/components/customizer/aerospace/AerospaceArmorTabSections.tsx',
    'src/components/customizer/aerospace/AerospaceStatusBar.tsx',
    'src/components/customizer/aerospace/aerospaceBuildGuidance.ts',
    'src/components/customizer/aerospace/useAerospaceValidationErrors.ts',
    'src/components/customizer/shared/FamilyBuildStatus.tsx',
    'src/components/customizer/shared/familyBuildGuidance.ts',
    'src/components/customizer/shared/ValidationSummaryRows.tsx',
    'e2e/helpers/soloCustomJourney.ts',
  ]) {
    const { flows, specs } = flowSpecsForChanges(map, [file]);
    assert.ok(
      flows.some(({ id }) => id === 'designer-journey'),
      file + ' should hit designer-journey',
    );
    assert.ok(specs.includes(journey), file + ' should select ' + journey);
  }
  // Neighbours the journey never opens, and files the app never loads.
  for (const file of [
    'src/components/units/UnitQuirkSummary.tsx',
    'src/components/units/SavedDesignPicker.tsx',
    'src/pages/compendium/units/index.tsx',
    'src/pages/api/units/custom/combat-catalog.ts',
    'src/pages/api/units/custom/suggest-name.ts',
    'src/pages/api/units/custom/[id]/export.ts',
    'src/pages-modules/units/list.filter.ts',
    'packages/engine/src/services/units/CustomUnitApiService.ts',
    'packages/engine/src/services/conversion/BlkExportInfantry.ts',
    'packages/engine/src/services/conversion/BlkExportAerospace.ts',
    'src/components/customizer/protomech/protoMechBuildGuidance.ts',
    'src/components/compare/__tests__/DesignDiffView.test.tsx',
    'src/pages-modules/compare/__tests__/designDiff.test.ts',
    'e2e/helpers/guideLayout.ts',
  ])
    assert.ok(
      !flowSpecsForChanges(map, [file]).specs.includes(journey),
      file + ' should not select ' + journey,
    );
  assert.deepEqual(flowSpecsForChanges(map, [journey]), {
    flows: [],
    specs: [journey],
    dropped: [],
  });
});

// @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
test('guided battle and shared layout helpers select their browser journeys', () => {
  for (const file of [
    'src/components/gameplay/battleDemo/DemoDamageTable.tsx',
    'src/pages/gameplay/demo.tsx',
    'src/pages-modules/gameplay/GuidedBattlePage.tsx',
    'packages/engine/src/utils/equipmentNameAbbreviations.ts',
    'e2e/helpers/guideLayout.ts',
  ])
    assert.ok(
      flowSpecsForChanges(map, [file]).specs.includes(
        'e2e/guided-battle.spec.ts',
      ),
      file,
    );
  assert.deepEqual(
    flowSpecsForChanges(map, ['e2e/helpers/compactLayout.ts']).specs,
    specsOf('guided-battle', 'designer-journey', 'print-record-sheet'),
  );
});

// @spec openspec/changes/compact-battle-header/specs/app-navigation/spec.md
test('shared mark changes exercise the editor and live battle headers', () => {
  for (const file of [
    'src/components/common/CustomizerAppMenu.tsx',
    'src/components/common/MekStationBrand.tsx',
    'src/components/common/TopBar.tsx',
    'src/components/common/icons/NavigationIcons.tsx',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]).specs,
      [
        'e2e/combat-turn-rail-regression.spec.ts',
        'e2e/customizer-header-icons.spec.ts',
      ],
      file,
    );
  }
});

test('turn rail changes select only the turn rail regression', () => {
  for (const file of [
    'src/components/gameplay/TacticalTurnRail/TacticalTurnRail.tsx',
    'src/components/gameplay/TacticalTurnRail/TacticalTurnRail.advance.tsx',
    'src/components/gameplay/TacticalTurnRail/TacticalTurnRail.tokens.ts',
  ]) {
    assert.deepEqual(
      flowSpecsForChanges(map, [file]),
      {
        flows: [{ id: 'tactical-turn-rail', file }],
        specs: ['e2e/combat-turn-rail-regression.spec.ts'],
        dropped: [],
      },
      file,
    );
  }
});

test('unmapped, test-only and docs-only changes select nothing', () => {
  for (const changed of [
    ['docs/audits/README.md'],
    ['openspec/specs/README.md', 'scripts/qc/machine-idle.mjs'],
    ['src/components/customizer/__tests__/SaveUnitDialog.test.tsx'],
    ['src/utils/construction/engineCalculations.test.ts'],
    ['src/lib/multiplayer/MODE_AVAILABILITY.md'],
    ['e2e/visual-regression.spec.ts'],
  ])
    assert.deepEqual(flowSpecsForChanges(map, changed), {
      flows: [],
      specs: [],
      dropped: [],
    });
});

test('an edited PR-tier spec selects itself, not its whole flow', () => {
  assert.deepEqual(flowSpecsForChanges(map, ['e2e/customizer.spec.ts']), {
    flows: [],
    specs: ['e2e/customizer.spec.ts'],
    dropped: [],
  });
});

test('a change hitting every flow, nightly tier included, selects no nightly-only spec', () => {
  assert.ok(nightlyOnly.includes('e2e/campaign-unload-adoption.spec.ts'));
  assert.ok(
    nightlyOnly.includes('e2e/coop-campaign-two-browser-journey.spec.ts'),
  );
  // Every live spec, plus one app file per glob of every flow (matching all of
  // tracked against every glob would cost each E2E shard about ten seconds).
  const appFile = (glob) => {
    const prefix = glob.slice(0, glob.search(/[*?[{]|$/));
    return tracked.find(
      (file) =>
        file.startsWith(prefix) &&
        !/__tests__|\.test\.|\.md$/.test(file) &&
        path.posix.matchesGlob(file, glob),
    );
  };
  const changed = [
    ...tracked.filter((file) => /^e2e\/.*\.spec\.ts$/.test(file)),
    // A glob naming only a unit test has no app file.
    ...map.flows.flatMap(({ paths }) => paths.map(appFile).filter(Boolean)),
  ];
  const { flows, specs } = flowSpecsForChanges(map, changed);
  assert.deepEqual(
    flows.map(({ id }) => id),
    map.flows
      .filter(({ tier }) => tier === 'pr')
      .map(({ id }) => id)
      .sort(),
  );
  assert.deepEqual([...prSelectable].sort(), specs);
  for (const spec of nightlyOnly) assert.ok(!specs.includes(spec), spec);
});

test('server and service-worker paths select only their PR-sized subsets', () => {
  assert.deepEqual(
    flowSpecsForChanges(map, ['src/lib/multiplayer/server/index.ts']).specs,
    specsOf('multiplayer-session-pr'),
  );
  assert.deepEqual(
    flowSpecsForChanges(map, ['public/service-worker.js']).specs,
    [
      'e2e/campaign-lifecycle-sw-vary.spec.ts',
      'e2e/campaign-pending-write-adoption.spec.ts',
      'e2e/customizer-record-sheet-offline.spec.ts',
    ],
  );
});

function mapWith(flows) {
  return { flows, 'nightly-only-by-design': [] };
}
const entry = (id, specs, tier = 'pr', paths = [`src/${id}/**`]) => ({
  id,
  owner: 'C4',
  tier,
  paths,
  specs,
  notes: 'fixture',
});

test('a map change runs every changed flow from both maps and logs specs it takes off PRs', () => {
  const base = mapWith([
    entry('a', ['e2e/a.spec.ts', 'e2e/b.spec.ts', 'e2e/c.spec.ts']),
    entry('b', ['e2e/d.spec.ts']),
    entry('gone', ['e2e/e.spec.ts']),
    entry('quiet', ['e2e/q.spec.ts']),
  ]);
  const head = mapWith([
    entry('a', ['e2e/a.spec.ts']),
    entry('b', ['e2e/b.spec.ts', 'e2e/d.spec.ts']),
    entry('night', ['e2e/c.spec.ts', 'e2e/e.spec.ts'], 'nightly'),
    entry('quiet', ['e2e/q.spec.ts']),
  ]);
  assert.deepEqual(flowSpecsForChanges(head, [SHARED_FLOWS], base), {
    flows: [
      { id: 'a', file: SHARED_FLOWS },
      { id: 'b', file: SHARED_FLOWS },
      { id: 'gone', file: SHARED_FLOWS },
    ],
    specs: ['e2e/a.spec.ts', 'e2e/b.spec.ts', 'e2e/d.spec.ts'],
    dropped: ['e2e/c.spec.ts', 'e2e/e.spec.ts'],
  });
  // Without the map in the diff, the base map is not consulted.
  assert.deepEqual(flowSpecsForChanges(head, ['docs/x.md'], base).specs, []);
});

test('a map change to notes or owner alone re-runs nothing', () => {
  const base = mapWith([entry('a', ['e2e/a.spec.ts'])]);
  const head = mapWith([
    { ...entry('a', ['e2e/a.spec.ts']), owner: 'C3', notes: 'reworded' },
  ]);
  assert.deepEqual(flowSpecsForChanges(head, [SHARED_FLOWS], base), {
    flows: [],
    specs: [],
    dropped: [],
  });
});

// @spec openspec/specs/campaign-persistence/spec.md
test('the flush comparison, roster reload and reader gate select the recovery journeys and unload sweep', () => {
  for (const file of [
    'src/stores/campaign/campaignFlushedCopy.ts',
    'src/stores/campaign/campaignRosterStore.helpers.ts',
    'src/stores/campaign/useCampaignRosterStore.ts',
    'packages/server/src/pages-modules/api/campaignLifecycleGate.ts',
    'e2e/helpers/campaignUnload.ts',
  ]) {
    const { specs } = flowSpecsForChanges(map, [file]);
    for (const spec of specsOf('campaign-persistence'))
      assert.ok(specs.includes(spec), file + ' should run ' + spec);
    assert.ok(
      nightlyFlowHits(map, [file]).some(
        ({ id }) => id === 'campaign-persistence-sweep',
      ),
      file,
    );
  }
});

test('nightly-tier flows a change hits are reported, never selected', () => {
  const changed = ['public/service-worker.js'];
  assert.deepEqual(nightlyFlowHits(map, changed), [
    { id: 'campaign-persistence-sweep', file: 'public/service-worker.js' },
  ]);
  assert.ok(
    !flowSpecsForChanges(map, changed).specs.includes(
      'e2e/campaign-unload-adoption.spec.ts',
    ),
  );
  assert.deepEqual(nightlyFlowHits(map, ['src/lib/multiplayer/server/x.ts']), [
    { id: 'multiplayer-session', file: 'src/lib/multiplayer/server/x.ts' },
  ]);
});

test('every PR-selectable spec has a recorded file weight that fits one PR task', () => {
  const { fileMilliseconds } = JSON.parse(
    fs.readFileSync(
      path.join(root, 'config/playwright/ci-durations.json'),
      'utf8',
    ),
  );
  const fixed = new Set(CI_SUITES.flatMap(({ files }) => files));
  for (const spec of prSelectable) {
    const file = spec.slice('e2e/'.length);
    if (fixed.has(file)) continue;
    const weight = fileMilliseconds[file];
    assert.ok(Number.isFinite(weight) && weight > 0, `no file weight: ${file}`);
    assert.ok(weight < PR_TASK_TIMEOUT_MS, `too long for a PR shard: ${file}`);
  }
});

test('a PR-selected spec with journal-armed rows runs without them', () => {
  // Only Nightly's armed step sets the combat-journal fixture arm; unarmed,
  // these rows time out (nightly-validation.yml).
  const tags = NIGHTLY_GREP_INVERT.split('|');
  const armed = [...prSelectable].filter((spec) => {
    const text = fs.readFileSync(path.join(root, spec), 'utf8');
    return tags.some((tag) => new RegExp(`test\\([^\\n]*${tag}\\b`).test(text));
  });
  assert.deepEqual(armed, ['e2e/gm-two-player-privacy.pack.spec.ts']);
  const suites = suitesForDataSpecs(armed);
  const invert = (args) =>
    args[args.indexOf('--grep-invert') + 1] === NIGHTLY_GREP_INVERT;
  assert.ok(invert(prCensusArgs(suites)), 'census');
  for (const suite of suites)
    assert.ok(invert(prTaskArgs(suite, 'list.txt')), suite.name);
});
