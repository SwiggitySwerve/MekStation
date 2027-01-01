import { useId } from 'react';

import type { IQuickGameUnit } from '@/types/quickgame';

import { pickerLook } from '@/components/gameplay/forcePickerLook';
import { Badge, Card } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { plural } from '@/utils/formatting/plural';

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
  /** Another force is being drawn in place of this one. */
  replacing?: boolean;
}

/** A longer roster shows this many units and folds the rest. */
const SHOWN_UNITS = 4;

function range(values: readonly number[]): string {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? `${low}` : `${low}–${high}`;
}

const skillText = (gunnery: string | number, piloting: string | number) =>
  `Gunnery ${gunnery}, Piloting ${piloting}`;

/** One line for each unit; a second one only for what the heading leaves out. */
function UnitRow({
  name,
  details,
  mark,
  value,
  testId,
}: {
  readonly name: string;
  readonly details: readonly (string | false | undefined)[];
  /** When the unit arrives, for one that joins later. */
  readonly mark?: string;
  readonly value?: { readonly tonnage: number; readonly bv: number };
  readonly testId?: string;
}): React.ReactElement {
  const detail = details.filter(Boolean).join(' · ');
  return (
    <li
      className="flex min-h-11 items-center justify-between gap-2 py-1"
      data-testid={testId}
    >
      <div className="min-w-0">
        <p className="text-text-theme-primary flex flex-wrap items-center gap-x-2 text-sm">
          {name}
          {mark && <Badge size="sm">{mark}</Badge>}
        </p>
        {detail && <p className="text-text-theme-muted text-xs">{detail}</p>}
      </div>
      {value && (
        <p className="text-text-theme-secondary flex shrink-0 text-right text-xs tabular-nums">
          <span className="w-10">{value.tonnage}t</span>
          <span className="w-20">{value.bv.toLocaleString()} BV</span>
        </p>
      )}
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
  replacing = false,
}: ForceDisplayProps): React.ReactElement {
  const look = pickerLook(isOpponent ? 'opponent' : 'player');
  const headingId = useId();
  const { units } = force;
  const skills = skillText(
    range(units.map((unit) => unit.gunnery)),
    range(units.map((unit) => unit.piloting)),
  );
  /** A unit's skills, unless the heading already says exactly these. */
  const ownSkills = ({ gunnery, piloting }: (typeof units)[number]) => {
    const own = skillText(gunnery, piloting);
    return own !== skills && own;
  };
  const row = (unit: (typeof units)[number]) => (
    <UnitRow
      key={unit.instanceId}
      name={unit.name}
      details={[unit.pilotName, ownSkills(unit)]}
      value={unit}
    />
  );
  // A fold for one unit would take the place of that unit.
  const shown = units.length > SHOWN_UNITS + 1 ? SHOWN_UNITS : units.length;
  return (
    <Card className={look.border}>
      <section
        aria-labelledby={headingId}
        aria-busy={replacing || undefined}
        className={replacing ? 'opacity-70' : undefined}
      >
        <div className="border-edge-box mb-1 border-b pb-3">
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
          <p className="text-text-theme-secondary text-sm">
            {pilotTier ? `${pilotTier} · ${skills}` : skills}
          </p>
        </div>

        <ul className="divide-edge-box divide-y">
          {units.slice(0, shown).map(row)}
        </ul>
        {shown < units.length && (
          <Disclosure title={plural(units.length - shown, 'More Unit')}>
            <ul className="divide-edge-box divide-y">
              {units.slice(shown).map(row)}
            </ul>
          </Disclosure>
        )}
        {(reinforcements.length > 0 || hasConvoy) && (
          <div className="border-edge-box border-t pt-3">
            <h4 className="text-text-theme-secondary text-sm font-semibold">
              Not Counted Above
            </h4>
            <ul className="divide-edge-box divide-y">
              {reinforcements.map((unit) => (
                <UnitRow
                  key={unit.instanceId}
                  testId="reinforcement-row"
                  name={unit.name}
                  mark={`Arrives Turn ${unit.arrivesOnTurn}`}
                  details={[unit.pilotName, ownSkills(unit)]}
                  value={unit}
                />
              ))}
              {hasConvoy && (
                <UnitRow
                  name="4 Convoy Trucks"
                  details={['Flatbed Truck', skillText(4, 5)]}
                />
              )}
            </ul>
          </div>
        )}
      </section>
    </Card>
  );
}
