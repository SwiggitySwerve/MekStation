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
      why: 'Spectator playback drives the live session (runAITurn, advancePhase); needs the stepSpectatorTurn store action backed by an engine runSpectatorTurn.',
      imports: {
        [`${G}/SpectatorView.logic.ts`]: ['src/engine/GameEngine'],
        [`${G}/useSpectatorPlayback.ts`]: ['src/engine/GameEngine'],
      },
    },
    {
      request: 'VM-R3',
      why: 'The launcher takes IQuickResolveBattleConfig, which carries engine types (IAdaptedUnit, IGameEngineConfig), so it cannot move to src/types; needs a launch-side home that keeps adapted units out of the view.',
      imports: {
        [`${G}/quickResolve/QuickResolveLauncher.tsx`]: [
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
      request: 'VM-R6',
      why: 'Page session controllers in the view tree construct and drive the engine; needs an Engine-owned launch/session facade or a ruling on a controller home outside src/components/gameplay.',
      imports: {
        [`${G}/pages/gameSession/GameSessionPage.lifecycle.ts`]: [
          'src/lib/combat/combatResolution',
        ],
        [`${G}/pages/preBattle/usePreBattleLaunch.ts`]: [
          'src/engine/InteractiveSession',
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
  ];
