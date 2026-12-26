/**
 * The facts of one unit, for the pages of a stock and of a saved unit: the
 * same cards in the same order.
 */
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { ArmorAllocationCard } from '@/components/compendium/units/ArmorAllocationCard';
import { UnitEquipmentCard } from '@/components/compendium/units/UnitEquipmentCard';
import {
  Badge,
  CardSection,
  StatGrid,
  StatList,
  StatRow,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import { type IUnitDetails, calculateTotalArmor } from '@/types/pages';
import { getUnitEra } from '@/types/temporal/Era';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

import {
  getCompendiumDetailPresentation,
  type IDetailMovementStat,
} from './compendiumDetail.presentation';
import { enumWords, eraName, rulesLevelName } from './unitWords';

const TECH_VARIANTS: Partial<Record<string, 'emerald' | 'violet'>> = {
  CLAN: 'emerald',
  MIXED: 'violet',
};

/** What stands under the name: badges, then era, year and rules level. */
function UnitFacts({
  unit,
  badges,
}: {
  readonly unit: IUnitDetails;
  readonly badges?: React.ReactNode;
}): React.ReactElement {
  const era = getUnitEra(unit.year, unit.era);
  return (
    <div className="-mt-3 mb-6 space-y-2">
      <div className="flex flex-wrap gap-2">
        <Badge variant="warning">{unit.tonnage} tons</Badge>
        {unit.techBase && (
          <Badge variant={TECH_VARIANTS[unit.techBase] ?? 'info'}>
            {enumWords(unit.techBase)}
          </Badge>
        )}
        {unit.unitType && <Badge variant="muted">{unit.unitType}</Badge>}
        {unit.configuration && (
          <Badge variant="muted">{unit.configuration}</Badge>
        )}
        {badges}
      </div>
      <div className="text-text-theme-secondary flex flex-wrap gap-x-4 text-sm">
        {era && <span>Era: {eraName(era)}</span>}
        {unit.year && <span>Year: {unit.year}</span>}
        {unit.rulesLevel && (
          <span>Rules: {enumWords(rulesLevelName(unit.rulesLevel))}</span>
        )}
      </div>
    </div>
  );
}

function MovementCard({
  unit,
  stats,
}: {
  readonly unit: IUnitDetails;
  readonly stats?: readonly IDetailMovementStat[];
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Movement"
      icon={<AppIcon name="movement" />}
      titleColor="amber"
    >
      {stats?.length === 0 && (
        <p className="text-text-theme-secondary text-sm">Not Yet Available</p>
      )}
      <StatList>
        {stats ? (
          stats.map(({ label, value }) => (
            <StatRow key={label} label={label} value={value ?? '—'} />
          ))
        ) : (
          <>
            <StatRow label="Walk MP" value={unit.movement?.walk || '—'} />
            <StatRow
              label="Run MP"
              value={
                unit.movement?.walk
                  ? calculateRunMP(unit.movement.walk, unit.armor?.type)
                  : '—'
              }
            />
            <StatRow label="Jump MP" value={unit.movement?.jump || 0} />
            {unit.movement?.jumpJetType && (
              <StatRow
                label="Jump Jets"
                value={enumWords(unit.movement.jumpJetType)}
                mono={false}
              />
            )}
          </>
        )}
      </StatList>
      {unit.movement?.enhancements && unit.movement.enhancements.length > 0 && (
        <div className="border-border-theme mt-3 border-t pt-3">
          <span className="text-text-theme-secondary text-sm">
            Enhancements:
          </span>
          <div className="mt-1 flex flex-wrap gap-1">
            {unit.movement.enhancements.map((enhancement, index) => (
              <Badge key={index} variant="success" size="sm">
                {enumWords(enhancement)}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </CardSection>
  );
}

function CoreSystemsCard({
  unit,
  structuralIntegrity,
}: {
  readonly unit: IUnitDetails;
  readonly structuralIntegrity?: number;
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Core Systems"
      icon={<AppIcon name="engine" />}
      titleColor="cyan"
    >
      <StatList>
        {structuralIntegrity !== undefined && (
          <StatRow label="SI" value={structuralIntegrity} />
        )}
        {unit.engine && (
          <>
            <StatRow
              label="Engine"
              value={enumWords(unit.engine.type)}
              mono={false}
            />
            {unit.engine.rating !== undefined && (
              <StatRow label="Rating" value={unit.engine.rating} />
            )}
          </>
        )}
        {unit.gyro && (
          <StatRow
            label="Gyro"
            value={enumWords(unit.gyro.type)}
            mono={false}
          />
        )}
        {unit.cockpit && (
          <StatRow
            label="Cockpit"
            value={enumWords(unit.cockpit)}
            mono={false}
          />
        )}
        {unit.structure && (
          <StatRow
            label="Structure"
            value={enumWords(unit.structure.type)}
            mono={false}
          />
        )}
      </StatList>
    </CardSection>
  );
}

function HeatArmorCard({
  unit,
  totalArmor,
}: {
  readonly unit: IUnitDetails;
  readonly totalArmor: number;
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Heat & Armor"
      icon={<AppIcon name="flame" />}
      titleColor="rose"
    >
      <StatList>
        {unit.heatSinks && (
          <>
            <StatRow label="Heat Sinks" value={unit.heatSinks.count} />
            <StatRow
              label="Type"
              value={enumWords(unit.heatSinks.type)}
              mono={false}
            />
          </>
        )}
        {unit.armor && (
          <>
            <StatRow
              label="Armor Type"
              value={enumWords(unit.armor.type)}
              mono={false}
            />
            <StatRow label="Total Armor" value={`${totalArmor} pts`} />
          </>
        )}
      </StatList>
    </CardSection>
  );
}

export function UnitDetailFacts({
  unit,
  family,
  badges,
  children,
}: {
  readonly unit: IUnitDetails;
  readonly family: UnitFamily;
  /** More badges under the name. */
  readonly badges?: React.ReactNode;
  /** What stands between the badges and the cards. */
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const { armor, movementStats, structuralIntegrity } =
    getCompendiumDetailPresentation(unit, family);

  return (
    <>
      <UnitFacts unit={unit} badges={badges} />
      {children}
      <StatGrid cols={3} className="mb-6">
        <MovementCard unit={unit} stats={movementStats} />
        <CoreSystemsCard
          unit={unit}
          structuralIntegrity={structuralIntegrity}
        />
        <HeatArmorCard unit={unit} totalArmor={calculateTotalArmor(armor)} />
      </StatGrid>
      <ArmorAllocationCard armor={armor} />
      <UnitEquipmentCard unit={unit} />
      <UnitQuirkSummary
        quirks={unit.quirks}
        weaponQuirks={unit.weaponQuirks}
        className="mb-6"
      />
    </>
  );
}
