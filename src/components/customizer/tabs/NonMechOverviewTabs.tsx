/**
 * NonMechOverviewTabs — per-type Overview wrappers for non-mech customizers
 *
 * The wrappers differ only in the store hook they read and the label; one
 * shared component does the rest. Vehicle / Aerospace / ProtoMech carry a
 * `tonnage`, BattleArmor / Infantry a `setTechBase` instead.
 *
 * The stores' `setChassis` and `setModel` keep `name` in sync with `chassis` +
 * `model`, so the persisted unit name tracks identity edits.
 */

import React from 'react';

import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { TechBase } from '@/types/enums/TechBase';
import type { SourceRulesLevel } from '@/utils/construction/unitTechnologyDecoder';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { useInfantryStore } from '@/stores/useInfantryStore';
import { useProtoMechStore } from '@/stores/useProtoMechStore';
import { useVehicleStore } from '@/stores/useVehicleStore';
import {
  type IRulesLevelSource,
  offeredRulesLevels,
  shownRulesLevel,
} from '@/utils/serialization/unofficialRulesLevel';

import { NonMechIdentityPanel } from './NonMechIdentityPanel';

// =============================================================================
// Types
// =============================================================================

/**
 * Props each per-type Overview wrapper accepts. `unitType` is intentionally
 * absent — every wrapper is already bound to its family — so the wrapper is
 * still structurally assignable to the registry's
 * `ComponentType<DispatchedOverviewProps>` slot (the extra `unitType` prop the
 * dispatcher passes is simply ignored).
 */
export interface NonMechOverviewWrapperProps {
  /** Read-only mode — forwarded to the identity panel. */
  readOnly?: boolean;
  /** Optional extra CSS classes. */
  className?: string;
}

// =============================================================================
// Shared editor
// =============================================================================

/** The identity fields and setters every non-mech store has. */
interface IdentityStore extends IRulesLevelSource {
  readonly chassis: string;
  readonly model: string;
  readonly mulId: string;
  readonly year: number;
  readonly rulesLevel: RulesLevel;
  readonly techBase: TechBase;
  readonly tonnage?: number;
  readonly setChassis: (chassis: string) => void;
  readonly setModel: (model: string) => void;
  readonly setMulId: (mulId: string) => void;
  readonly setYear: (year: number) => void;
  readonly pickRulesLevel: (rulesLevel: SourceRulesLevel) => void;
  readonly setTechBase?: (techBase: TechBase) => void;
}

type UseIdentityStore = <T>(selector: (state: IdentityStore) => T) => T;

function IdentityOverview({
  useStore,
  unitTypeLabel,
  hasTonnage = false,
  readOnly = false,
  className = '',
}: NonMechOverviewWrapperProps & {
  useStore: UseIdentityStore;
  unitTypeLabel: string;
  hasTonnage?: boolean;
}): React.ReactElement {
  const chassis = useStore((s) => s.chassis);
  const model = useStore((s) => s.model);
  const setChassis = useStore((s) => s.setChassis);
  const setModel = useStore((s) => s.setModel);

  return (
    <NonMechIdentityPanel
      unitTypeLabel={unitTypeLabel}
      chassis={chassis}
      model={model}
      mulId={useStore((s) => s.mulId)}
      year={useStore((s) => s.year)}
      rulesLevel={useStore(shownRulesLevel)}
      rulesLevels={useStore(offeredRulesLevels)}
      techBase={useStore((s) => s.techBase)}
      tonnage={useStore((s) => (hasTonnage ? s.tonnage : undefined))}
      onChassisChange={setChassis}
      onModelChange={setModel}
      onMulIdChange={useStore((s) => s.setMulId)}
      onYearChange={useStore((s) => s.setYear)}
      onRulesLevelChange={useStore((s) => s.pickRulesLevel)}
      onTechBaseChange={useStore((s) => s.setTechBase)}
      readOnly={readOnly}
      className={className}
    />
  );
}

// =============================================================================
// Per-type wrappers
// =============================================================================

/** Overview editor for Vehicle / VTOL / Support Vehicle units. */
export function VehicleOverviewTab(
  props: NonMechOverviewWrapperProps,
): React.ReactElement {
  return (
    <IdentityOverview
      {...props}
      useStore={useVehicleStore}
      unitTypeLabel="Vehicle"
      hasTonnage
    />
  );
}

/** Overview editor for Aerospace Fighter / Conventional Fighter units. */
export function AerospaceOverviewTab(
  props: NonMechOverviewWrapperProps,
): React.ReactElement {
  return (
    <IdentityOverview
      {...props}
      useStore={useAerospaceStore}
      unitTypeLabel="Aerospace Fighter"
      hasTonnage
    />
  );
}

/** Overview editor for Battle Armor units. */
export function BattleArmorOverviewTab(
  props: NonMechOverviewWrapperProps,
): React.ReactElement {
  return (
    <IdentityOverview
      {...props}
      useStore={useBattleArmorStore}
      unitTypeLabel="Battle Armor"
    />
  );
}

/** Overview editor for conventional Infantry platoons. */
export function InfantryOverviewTab(
  props: NonMechOverviewWrapperProps,
): React.ReactElement {
  return (
    <IdentityOverview
      {...props}
      useStore={useInfantryStore}
      unitTypeLabel="Infantry"
    />
  );
}

/** Overview editor for ProtoMech units. */
export function ProtoMechOverviewTab(
  props: NonMechOverviewWrapperProps,
): React.ReactElement {
  return (
    <IdentityOverview
      {...props}
      useStore={useProtoMechStore}
      unitTypeLabel="ProtoMech"
      hasTonnage
    />
  );
}
