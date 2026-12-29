import type { IQuickGameUnit } from '@/types/quickgame';

import { useBattleViewer } from '@/components/gameplay/battleSidesContext';
import { pickerLook } from '@/components/gameplay/forcePickerLook';
import { Card } from '@/components/ui';

interface ForceDisplayProps {
  title: string;
  force: {
    name: string;
    units: readonly {
      instanceId: string;
      name: string;
      chassis: string;
      variant: string;
      bv: number;
      tonnage: number;
      gunnery: number;
      piloting: number;
      pilotName?: string;
    }[];
    totalBV: number;
    totalTonnage: number;
  };
  isOpponent?: boolean;
  /** This side also brings the trucks the launch adds. */
  hasConvoy?: boolean;
  /** Units that join this side during the battle. */
  reinforcements: readonly IQuickGameUnit[];
}

/** What the launch adds to the force, outside its balance. */
function LaterArrival({
  name,
  testId,
  children,
}: {
  readonly name: string;
  readonly testId?: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="bg-surface-base rounded-control p-2" data-testid={testId}>
      <p className="text-text-theme-primary text-sm">{name}</p>
      <p className="text-text-theme-muted text-xs">{children}</p>
    </div>
  );
}

/** One side of the review: its units, and what joins it later. */
export function ForceDisplay({
  title,
  force,
  isOpponent,
  hasConvoy,
  reinforcements,
}: ForceDisplayProps): React.ReactElement {
  const look = pickerLook(
    isOpponent ? 'opponent' : 'player',
    useBattleViewer(),
  );
  return (
    <Card className={look.border}>
      <div className="border-edge-box border-b p-4">
        <div className="flex items-center justify-between">
          <h3 className={`font-semibold ${look.text}`}>{title}</h3>
          <div className="text-text-theme-muted text-sm">
            <span className={`font-normal ${look.text}`}>
              {force.totalBV.toLocaleString()}
            </span>{' '}
            BV / {force.totalTonnage} tons
          </div>
        </div>
      </div>

      <div className="p-4">
        <div className="space-y-2">
          {force.units.map((unit) => (
            <div
              key={unit.instanceId}
              className="bg-surface-base rounded-control flex items-center justify-between p-2"
            >
              <div>
                <p className="text-text-theme-primary text-sm">{unit.name}</p>
                <p className="text-text-theme-muted text-xs">
                  {unit.pilotName && `${unit.pilotName} - `}
                  {unit.gunnery}/{unit.piloting}
                </p>
              </div>
              <div className="text-text-theme-muted text-right text-xs">
                <p>{unit.tonnage}t</p>
                <p>{unit.bv.toLocaleString()} BV</p>
              </div>
            </div>
          ))}
          {reinforcements.map((unit) => (
            <LaterArrival
              key={unit.instanceId}
              testId="reinforcement-row"
              name={unit.name}
            >
              Arrives on turn {unit.arrivesOnTurn}. {unit.gunnery}/
              {unit.piloting}, {unit.bv.toLocaleString()} BV, not counted above.
            </LaterArrival>
          ))}
          {hasConvoy && (
            <LaterArrival name="4 Convoy Trucks">
              Flatbed Truck, 4/5. Not counted in Battle Value.
            </LaterArrival>
          )}
        </div>
      </div>
    </Card>
  );
}
