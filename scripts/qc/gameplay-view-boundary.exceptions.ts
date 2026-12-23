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
      request: 'VM-R3',
      why: 'The launcher takes IQuickResolveBattleConfig, which carries engine types (IAdaptedUnit, IGameEngineConfig), so it cannot move to packages/engine/src/types; needs a launch-side home that keeps adapted units out of the view.',
      imports: {
        [`${G}/quickResolve/QuickResolveLauncher.tsx`]: [
          'packages/engine/src/simulation/QuickResolveService',
        ],
      },
    },
    {
      request: 'VM-R4',
      why: 'Board read helpers hexTerrainFromGrid and computeMovementHeat live in engine/simulation runner modules; needs them in a projection home.',
      imports: {
        [`${G}/GameplayLayout.tsx`]: [
          'packages/engine/src/engine/GameEngine.helpers',
          'packages/engine/src/simulation/runner/phases/heatPhaseCalculations',
        ],
        [`${G}/SpectatorView.logic.ts`]: [
          'packages/engine/src/engine/GameEngine.helpers',
        ],
      },
    },
    {
      request: 'VM-R6',
      why: 'The session page lifecycle still drives combat resolution from the view tree until that orchestration moves to src/pages-modules/gameplay/.',
      imports: {
        [`${G}/pages/gameSession/GameSessionPage.lifecycle.ts`]: [
          'packages/engine/src/lib/combat/combatResolution',
        ],
      },
    },
  ];
