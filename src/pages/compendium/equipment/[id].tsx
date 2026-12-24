import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import type { IEquipmentItem } from '@/types/equipment';

import { CompendiumLayout } from '@/components/compendium';
import {
  fixedAmount,
  weaponDamage,
  weaponRanges,
} from '@/components/compendium/equipment/weaponFacts';
import {
  LoadingState,
  PageError,
  Card,
  CardSection,
  Badge,
  TechBaseBadge,
  StatRow,
  StatList,
  StatGrid,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
/**
 * Equipment Detail Page (Compendium Section)
 * Displays full specifications for a single equipment item.
 */
import { enumWords, rulesLevelName } from '@/pages-modules/units/unitWords';
import { formatCBills } from '@/types/campaign/Money';
import { TechBase } from '@/types/enums/TechBase';

interface EquipmentData extends Pick<
  IEquipmentItem,
  'damage' | 'ranges' | 'ammoPerTon' | 'variableEquipmentId'
> {
  id: string;
  name: string;
  category?: string;
  techBase?: TechBase;
  sharedTechBase?: true;
  rulesLevel?: string;
  weight?: number;
  criticalSlots?: number;
  costCBills?: number;

  heat?: number;

  // Temporal
  introductionYear?: number;
  extinctionYear?: number;
  reintroductionYear?: number;

  // Additional
  description?: string;
  specialRules?: string[];
  battleValue?: number;
}

/** What stands under the name: category, tech base and rules level. */
function EquipmentBadges({
  equipment,
}: {
  readonly equipment: EquipmentData;
}): React.ReactElement {
  return (
    <div className="-mt-3 mb-6 flex flex-wrap gap-2">
      {equipment.category && <Badge variant="cyan">{equipment.category}</Badge>}
      {equipment.techBase && (
        <TechBaseBadge
          techBase={equipment.techBase}
          sharedTechBase={equipment.sharedTechBase}
        />
      )}
      {equipment.rulesLevel && (
        <Badge variant="muted">
          {enumWords(rulesLevelName(equipment.rulesLevel))}
        </Badge>
      )}
    </div>
  );
}

/** For a hatchet or a MASC, whose size follows the unit that carries it. */
const VARIES = 'Varies by Unit';

function PhysicalPropertiesCard({
  equipment,
}: {
  readonly equipment: EquipmentData;
}): React.ReactElement {
  const [weight, slots, cost, battleValue] = [
    equipment.weight,
    equipment.criticalSlots,
    equipment.costCBills,
    equipment.battleValue,
  ].map((amount) => fixedAmount(amount, equipment));
  return (
    <CardSection
      asCard
      title="Physical Properties"
      icon={<AppIcon name="weight" />}
      titleColor="cyan"
    >
      <StatList>
        {equipment.weight !== undefined && (
          <StatRow
            label="Weight"
            value={weight === undefined ? VARIES : `${weight} tons`}
          />
        )}
        {equipment.criticalSlots !== undefined && (
          <StatRow label="Critical Slots" value={slots ?? VARIES} />
        )}
        {equipment.costCBills !== undefined && (
          <StatRow
            label="Cost"
            value={cost === undefined ? VARIES : formatCBills(cost)}
            highlight
          />
        )}
        {equipment.battleValue !== undefined && (
          <StatRow label="Battle Value" value={battleValue ?? VARIES} />
        )}
      </StatList>
    </CardSection>
  );
}

function AvailabilityCard({
  equipment,
}: {
  readonly equipment: EquipmentData;
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Availability"
      icon={<AppIcon name="calendar" />}
      titleColor="amber"
    >
      <StatList>
        {equipment.introductionYear !== undefined && (
          <StatRow label="Introduced" value={equipment.introductionYear} />
        )}
        {equipment.extinctionYear !== undefined && (
          <StatRow label="Extinct" value={equipment.extinctionYear} />
        )}
        {equipment.reintroductionYear !== undefined && (
          <StatRow label="Reintroduced" value={equipment.reintroductionYear} />
        )}
      </StatList>
    </CardSection>
  );
}

/** What a weapon does; nothing for equipment that is no weapon. */
function CombatStatsGrid({
  equipment,
}: {
  readonly equipment: EquipmentData;
}): React.ReactElement | null {
  const damage = weaponDamage(equipment);
  if (!damage) return null;

  const ranges = weaponRanges(equipment);

  return (
    <StatGrid cols={2} className="mb-6">
      <CardSection
        asCard
        title="Combat Stats"
        icon={<AppIcon name="weapon" />}
        titleColor="rose"
      >
        <StatList>
          <StatRow label="Damage" value={damage.full} highlight mono={false} />
          {equipment.heat !== undefined && (
            <StatRow label="Heat" value={equipment.heat} />
          )}
          {!!equipment.ammoPerTon && (
            <StatRow label="Shots per Ton" value={equipment.ammoPerTon} />
          )}
        </StatList>
      </CardSection>

      {ranges.length > 0 && (
        <CardSection
          asCard
          title="Range"
          icon={<AppIcon name="range" />}
          titleColor="emerald"
        >
          <StatList>
            {ranges.map(({ label, hexes }) => (
              <StatRow
                key={label}
                label={label}
                value={hexes === 1 ? '1 hex' : `${hexes} hexes`}
              />
            ))}
          </StatList>
        </CardSection>
      )}
    </StatGrid>
  );
}

function SpecialRulesCard({
  rules,
}: {
  readonly rules?: readonly string[];
}): React.ReactElement | null {
  if (!rules || rules.length === 0) return null;

  return (
    <Card variant="dark" className="mb-6">
      <CardSection title="Special Rules" />
      <div className="flex flex-wrap gap-2">
        {rules.map((rule, index) => (
          <Badge key={index} variant="purple">
            {rule}
          </Badge>
        ))}
      </div>
    </Card>
  );
}

function DescriptionCard({
  description,
}: {
  readonly description?: string;
}): React.ReactElement | null {
  if (!description) return null;

  return (
    <Card variant="dark">
      <CardSection title="Description" />
      <p className="text-text-theme-secondary leading-relaxed">{description}</p>
    </Card>
  );
}

export default function EquipmentDetailPage(): React.ReactElement {
  const router = useRouter();
  const { id } = router.query;

  const [equipment, setEquipment] = useState<EquipmentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || typeof id !== 'string') return;

    async function fetchEquipment() {
      try {
        const response = await fetch(
          `/api/equipment?id=${encodeURIComponent(id as string)}`,
        );
        const data = (await response.json()) as {
          success: boolean;
          data?: EquipmentData;
          error?: string;
        };

        if (data.success && data.data) {
          setEquipment(data.data);
        } else {
          setError(data.error || 'Equipment not found');
        }
      } catch {
        setError('Failed to load equipment');
      } finally {
        setLoading(false);
      }
    }

    fetchEquipment();
  }, [id]);

  if (loading) {
    return <LoadingState fullPage message="Loading equipment data..." />;
  }

  if (error || !equipment) {
    return (
      <PageError
        title="Equipment Not Found"
        message={error || 'The requested equipment could not be found.'}
        backLink="/compendium/equipment"
        backLabel="Back to Equipment"
      />
    );
  }

  return (
    <CompendiumLayout
      title={equipment.name}
      breadcrumbs={[
        { label: 'Equipment', href: '/compendium/equipment' },
        { label: equipment.name },
      ]}
    >
      <EquipmentBadges equipment={equipment} />

      <CombatStatsGrid equipment={equipment} />

      <StatGrid cols={2} className="mb-6">
        <PhysicalPropertiesCard equipment={equipment} />
        <AvailabilityCard equipment={equipment} />
      </StatGrid>

      <SpecialRulesCard rules={equipment.specialRules} />
      <DescriptionCard description={equipment.description} />
    </CompendiumLayout>
  );
}
