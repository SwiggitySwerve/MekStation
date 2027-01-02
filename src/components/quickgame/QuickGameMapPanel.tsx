/** The picture of a Quick Game's generated map on Review. */
import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { TerrainPreset } from '@/types/encounter';
import { type IQuickGameScenarioConfig } from '@/types/quickgame';
import { type IScenarioBattlefield } from '@/types/scenario/ScenarioGeneration';
import { sizeOf } from '@/utils/gameplay/boardShape';

export default function QuickGameMapPanel({
  battlefield: { board },
  hiddenInformation,
  stale,
}: {
  readonly battlefield: IScenarioBattlefield;
  readonly hiddenInformation: IQuickGameScenarioConfig['hiddenInformation'];
  readonly stale: boolean;
}): React.ReactElement {
  return (
    <>
      {/* No mission: a Quick Game's convoy starts on the usual rows, and the
          board already has its road. */}
      <DeploymentZonePreview
        size={sizeOf(board)}
        preset={TerrainPreset.Clear}
        board={board}
        hiddenInformation={hiddenInformation}
        foldKey
        stale={stale}
      />
      {hiddenInformation && (
        <p className="text-text-theme-muted mt-2 text-xs">
          Auto-Resolve and Watch AI Battle hide nothing and start on the usual
          rows of this map.
        </p>
      )}
    </>
  );
}
