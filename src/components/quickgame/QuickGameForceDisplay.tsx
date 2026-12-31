import { useId } from 'react';

import type { IQuickGameUnit } from '@/types/quickgame';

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
  /** How good the pilots were asked to be, before their skills. */
  pilotTier?: string;
  /** This side also brings the trucks the launch adds. */
  hasConvoy?: boolean;
  /** Units that join this side during the battle. */
  reinforcements: readonly IQuickGameUnit[];
}

function range(values: readonly number[]): string {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? `${low}` : `${low}–${high}`;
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
    <li className="bg-surface-base rounded-control p-2" data-testid={testId}>
      <p className="text-text-theme-primary text-sm">{name}</p>
      <p className="text-text-theme-muted text-xs">{children}</p>
    </li>
  );
}

/** One side of the review: its value, weight, pilots and units, and what joins it later. */
export function ForceDisplay({
  title,
  force,
  isOpponent,
  pilotTier,
  hasConvoy,
  reinforcements,
}: ForceDisplayProps): React.ReactElement {
  const look = pickerLook(isOpponent ? 'opponent' : 'player');
  const headingId = useId();
  const skills = `Gunnery ${range(force.units.map((unit) => unit.gunnery))}, Piloting ${range(force.units.map((unit) => unit.piloting))}`;
  return (
    <Card className={look.border}>
      <section aria-labelledby={headingId}>
        <div className="border-edge-box mb-3 border-b pb-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 id={headingId} className={`font-semibold ${look.text}`}>
              {title}
            </h3>
            <p className="text-text-theme-muted text-sm">
              <span className={look.text}>
                {force.totalBV.toLocaleString()}
              </span>{' '}
              BV / {force.totalTonnage} tons
            </p>
          </div>
          <p className={`text-sm ${look.text}`}>
            {pilotTier ? `${pilotTier} · ${skills}` : skills}
          </p>
        </div>

        <ul className="space-y-2">
          {force.units.map((unit) => (
            <li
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
            </li>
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
        </ul>
      </section>
    </Card>
  );
}
