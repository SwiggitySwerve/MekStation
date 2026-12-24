import {
  Card,
  CardSection,
  DataTable,
  StatList,
  StatRow,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

/** What a saved design records, one card per subject. */
import type { IDetailEquipmentRow, IParsedUnitFields } from './detail.parse';
import type { UnitData } from './detail.types';

import { enumWords, eraName } from './unitWords';

export function PhysicalPropertiesCard({
  unit,
  structure,
  engine,
}: {
  readonly unit: UnitData;
  readonly structure?: IParsedUnitFields['structure'];
  readonly engine?: IParsedUnitFields['engine'];
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Physical Properties"
      icon={<AppIcon name="weight" />}
      titleColor="emerald"
    >
      <StatList>
        <StatRow label="Tonnage" value={`${unit.tonnage} tons`} highlight />
        {structure?.type && (
          <StatRow
            label="Internal Structure"
            value={enumWords(structure.type)}
          />
        )}
        {engine?.type && (
          <StatRow label="Engine Type" value={enumWords(engine.type)} />
        )}
        {engine?.rating && (
          <StatRow label="Engine Rating" value={engine.rating} />
        )}
      </StatList>
    </CardSection>
  );
}

export function MovementCard({
  movement,
}: {
  readonly movement?: IParsedUnitFields['movement'];
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Movement"
      icon={<AppIcon name="movement" />}
      titleColor="cyan"
    >
      <StatList>
        {movement?.walkMP !== undefined && (
          <StatRow label="Walk MP" value={movement.walkMP} highlight />
        )}
        {movement?.runMP !== undefined && (
          <StatRow label="Run MP" value={movement.runMP} />
        )}
        {movement?.cruiseMP !== undefined && (
          <StatRow label="Cruise MP" value={movement.cruiseMP} highlight />
        )}
        {movement?.flankMP !== undefined && (
          <StatRow label="Flank MP" value={movement.flankMP} />
        )}
        {movement?.jumpMP !== undefined && movement.jumpMP > 0 && (
          <StatRow label="Jump MP" value={movement.jumpMP} />
        )}
      </StatList>
    </CardSection>
  );
}

export function ArmorCard({
  armor,
  totalArmor,
}: {
  readonly armor?: IParsedUnitFields['armor'];
  readonly totalArmor?: IParsedUnitFields['totalArmor'];
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Armor"
      icon={<AppIcon name="shield" />}
      titleColor="rose"
    >
      <StatList>
        {totalArmor !== undefined && (
          <StatRow label="Total Armor" value={totalArmor} highlight />
        )}
        {armor &&
          Object.entries(armor).map(([location, points]) => (
            <StatRow
              key={location}
              label={enumWords(location)}
              value={points}
            />
          ))}
      </StatList>
    </CardSection>
  );
}

export function HeatManagementCard({
  heatSinks,
}: {
  readonly heatSinks?: IParsedUnitFields['heatSinks'];
}): React.ReactElement | null {
  if (!heatSinks) return null;

  return (
    <CardSection
      asCard
      title="Heat Management"
      icon={<AppIcon name="flame" />}
      titleColor="amber"
    >
      <StatList>
        {heatSinks.total !== undefined && (
          <StatRow label="Heat Sinks" value={heatSinks.total} highlight />
        )}
        {heatSinks.type && (
          <StatRow label="Type" value={enumWords(heatSinks.type)} />
        )}
      </StatList>
    </CardSection>
  );
}

const EQUIPMENT_COLUMNS = [
  {
    key: 'name',
    header: 'Equipment',
    cell: (row: IDetailEquipmentRow) => row.name,
  },
  {
    key: 'location',
    header: 'Location',
    className: 'text-text-theme-secondary',
    cell: (row: IDetailEquipmentRow) => row.location && enumWords(row.location),
  },
];

export function EquipmentCard({
  equipment,
}: {
  readonly equipment?: IParsedUnitFields['equipment'];
}): React.ReactElement | null {
  if (!equipment || equipment.length === 0) return null;

  return (
    <Card variant="dark" className="mb-6">
      <CardSection title="Mounted Equipment" />
      <DataTable
        label="Mounted Equipment"
        columns={EQUIPMENT_COLUMNS}
        // The same item can be mounted twice in one place, so rows are keyed by
        // their position.
        rows={equipment.map((item, index) => ({ ...item, index }))}
        rowKey={(row) => String(row.index)}
      />
    </Card>
  );
}

export function UnitInformationCard({
  unit,
}: {
  readonly unit: UnitData;
}): React.ReactElement {
  return (
    <Card variant="dark">
      <CardSection title="Unit Information" />
      <StatList>
        <StatRow label="Era" value={eraName(unit.era)} />
        <StatRow label="Version" value={`v${unit.currentVersion}`} />
        <StatRow
          label="Created"
          value={new Date(unit.createdAt).toLocaleDateString()}
        />
        <StatRow
          label="Last Updated"
          value={new Date(unit.updatedAt).toLocaleDateString()}
        />
      </StatList>
    </Card>
  );
}
