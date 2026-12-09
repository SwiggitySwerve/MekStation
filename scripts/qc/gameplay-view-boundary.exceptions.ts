/**
 * Named exceptions to the gameplay-view-model-boundary rule in
 * check-domain-ownership.ts. Each group is one request to the Battle Engine &
 * Campaign lead (ids match the battle-view 2.7.1 view-model CONTRACT.md); an
 * entry is removed when that request lands and the import moves to the
 * view-model home. Keys are importing files, values are resolved import targets.
 * An entry covers every import of that target in that file, never another
 * target or file. An entry whose file is gone or no longer imports the target
 * fails the check as stale, so remove it in the PR that repoints the import.
 */
export interface IImportBoundaryExceptionGroup {
  readonly request: string;
  readonly why: string;
  readonly imports: Readonly<Record<string, readonly string[]>>;
}

const G = 'src/components/gameplay';

export const GAMEPLAY_VIEW_BOUNDARY_EXCEPTIONS: readonly IImportBoundaryExceptionGroup[] =
  [
    {
      request: 'VM-R1',
      why: 'Views hold the live InteractiveSession object; needs an Engine-owned view-facing session port type in src/types/gameplay.',
      imports: {
        [`${G}/ConcedeButton.tsx`]: ['src/engine/InteractiveSession'],
        [`${G}/GameplayLayout.actionDockSlot.tsx`]: [
          'src/engine/InteractiveSession',
        ],
        [`${G}/GameplayLayout.render.tsx`]: ['src/engine/InteractiveSession'],
        [`${G}/GameplayLayout.sections.tsx`]: ['src/engine/InteractiveSession'],
        [`${G}/GameplayLayout.selection.ts`]: ['src/engine/InteractiveSession'],
        [`${G}/GameplayLayout.types.ts`]: ['src/engine/InteractiveSession'],
        [`${G}/PhysicalAttackPanel.commit.ts`]: ['src/engine/GameEngine'],
        [`${G}/SpectatorView.logic.ts`]: ['src/engine/GameEngine'],
        [`${G}/SpectatorViewPanels.tsx`]: ['src/engine/GameEngine'],
        [`${G}/useSpectatorPlayback.ts`]: ['src/engine/GameEngine'],
      },
    },
    {
      request: 'VM-R2',
      why: 'The weapon row type IWeapon lives in src/simulation/ai/types; needs a types-only home under src/types.',
      imports: {
        [`${G}/CombatPlanningPanel.model.ts`]: ['src/simulation/ai/types'],
        [`${G}/CombatPlanningPanel.sections.tsx`]: ['src/simulation/ai/types'],
        [`${G}/CombatPlanningPanel.stories.tsx`]: ['src/simulation/ai/types'],
        [`${G}/CombatPlanningPanel.tsx`]: ['src/simulation/ai/types'],
        [`${G}/ToHitForecastModal.tsx`]: ['src/simulation/ai/types'],
        [`${G}/WeaponSelector.range.tsx`]: ['src/simulation/ai/types'],
        [`${G}/WeaponSelector.row.tsx`]: ['src/simulation/ai/types'],
        [`${G}/WeaponSelector.types.ts`]: ['src/simulation/ai/types'],
        [`${G}/pages/gameSession/GameSessionPage.weaponPlanning.ts`]: [
          'src/simulation/ai/types',
        ],
      },
    },
    {
      request: 'VM-R3',
      why: 'Quick-sim result DTOs (IBatchResult, IBatchTurnCount, IQuickResolveBattleConfig) live in simulation modules; needs a types-only home under src/types.',
      imports: {
        [`${G}/QuickSimResultPanel.casualties.tsx`]: [
          'src/simulation/batchOutcome',
        ],
        [`${G}/QuickSimResultPanel.rawData.tsx`]: [
          'src/simulation/batchOutcome',
        ],
        [`${G}/QuickSimResultPanel.summary.tsx`]: [
          'src/simulation/batchOutcome',
        ],
        [`${G}/QuickSimResultPanel.types.ts`]: ['src/simulation/batchOutcome'],
        [`${G}/QuickSimResultSummary.tsx`]: ['src/simulation/batchOutcome'],
        [`${G}/TurnCountHistogram.tsx`]: ['src/simulation/batchOutcome'],
        [`${G}/quickResolve/QuickResolveLauncher.tsx`]: [
          'src/simulation/batchOutcome',
          'src/simulation/QuickResolveService',
        ],
      },
    },
    {
      request: 'VM-R4',
      why: 'Board read helpers hexTerrainFromGrid and computeMovementHeat live in engine/simulation runner modules; needs them in a projection home.',
      imports: {
        [`${G}/GameplayLayout.tsx`]: [
          'src/engine/GameEngine.helpers',
          'src/simulation/runner/phases/heatPhaseCalculations',
        ],
        [`${G}/SpectatorView.logic.ts`]: ['src/engine/GameEngine.helpers'],
      },
    },
    {
      request: 'VM-R5',
      why: 'Phase reads isPhaseActivationEligible and GAME_PHASE_ORDER live in session reducer modules; needs them exported from a non-reducer home.',
      imports: {
        [`${G}/GameplayLayout.actionContext.ts`]: [
          'src/utils/gameplay/gameSession',
        ],
        [`${G}/GameplayLayout.sections.tsx`]: [
          'src/utils/gameplay/gameSession',
        ],
        [`${G}/TacticalActionDock/commands/commandDescriptorHelpers.ts`]: [
          'src/utils/gameplay/gamePhaseTransitions',
        ],
      },
    },
    {
      request: 'VM-R6',
      why: 'Page session controllers in the view tree construct and drive the engine; needs an Engine-owned launch/session facade or a ruling on a controller home outside src/components/gameplay.',
      imports: {
        [`${G}/pages/gameSession/GameSessionPage.lifecycle.ts`]: [
          'src/engine/GameEngine',
          'src/lib/combat/combatResolution',
        ],
        [`${G}/pages/gameSession/GameSessionPage.movement.helpers.ts`]: [
          'src/engine/GameEngine',
        ],
        [`${G}/pages/gameSession/GameSessionPage.movement.ts`]: [
          'src/engine/GameEngine',
        ],
        [`${G}/pages/gameSession/GameSessionPage.spectator.ts`]: [
          'src/engine/GameEngine',
        ],
        [`${G}/pages/preBattle/preBattleLaunchLinkage.ts`]: [
          'src/engine/InteractiveSession.types',
        ],
        [`${G}/pages/preBattle/usePreBattleLaunch.ts`]: [
          'src/engine/InteractiveSession',
          'src/engine/InteractiveSession.types',
          'src/engine/combatOutcomeBus',
          'src/engine/GameEngine',
          'src/engine/GameEngine.helpers',
          'src/engine/InteractiveSession.persistence',
          'src/lib/combat/outcome/combatOutcome',
        ],
        [`${G}/pages/preBattle/usePreBattleSkirmish.ts`]: [
          'src/engine/InteractiveSession',
          'src/engine/types',
          'src/engine/adapters/CompendiumAdapter',
          'src/engine/GameEngine',
          'src/engine/GameEngine.helpers',
          'src/engine/InteractiveSession.persistence',
        ],
        [`${G}/pages/preBattleSessionBuilder.ts`]: [
          'src/engine/types',
          'src/engine/adapters/CompendiumAdapter',
        ],
      },
    },
    {
      request: 'VM-R7',
      why: 'Catalog data UNIT_TEMPLATES and resolveCatalogDamage live in simulation modules; needs them in a catalog/data home.',
      imports: {
        [`${G}/pages/campaigns/create/CreateCampaignPage.RosterStep.tsx`]: [
          'src/simulation/generator',
        ],
        [`${G}/pages/gameSession/GameSessionPage.weaponPlanning.ts`]: [
          'src/simulation/runner/UnitHydrationWeapons',
        ],
      },
    },
  ];
