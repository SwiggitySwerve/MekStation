import React from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { useVehicleStore } from '@/stores/useVehicleStore';
import {
  offeredAerospaceQuirks,
  offeredVehicleQuirks,
} from '@/utils/serialization/designQuirkRules';

import { QuirkEditorCard } from './QuirkEditorCard';

interface IFamilyQuirksCardProps {
  readonly className?: string;
  readonly readOnly: boolean;
}

/** Said of the weapon quirks a file brought: no rule here reads them. */
const carriedNote = (
  weaponQuirks: Readonly<Record<string, readonly string[]>> | undefined,
): string | undefined =>
  weaponQuirks &&
  'Weapon quirks on this design have no effect in battle. Saving keeps them.';

export function VehicleQuirksCard({
  className,
  readOnly,
}: IFamilyQuirksCardProps): React.ReactElement | null {
  const quirks = useVehicleStore((s) => s.quirks) ?? [];
  const weaponQuirks = useVehicleStore((s) => s.weaponQuirks);
  const addQuirk = useVehicleStore((s) => s.addQuirk);
  const removeQuirk = useVehicleStore((s) => s.removeQuirk);
  return (
    <QuirkEditorCard
      className={className}
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      offered={offeredVehicleQuirks(quirks)}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      note={carriedNote(weaponQuirks)}
    />
  );
}

export function AerospaceQuirksCard({
  className,
  readOnly,
}: IFamilyQuirksCardProps): React.ReactElement | null {
  const quirks = useAerospaceStore((s) => s.quirks) ?? [];
  const weaponQuirks = useAerospaceStore((s) => s.weaponQuirks);
  const unitType = useAerospaceStore((s) => s.unitType);
  const addQuirk = useAerospaceStore((s) => s.addQuirk);
  const removeQuirk = useAerospaceStore((s) => s.removeQuirk);
  return (
    <QuirkEditorCard
      className={className}
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      offered={offeredAerospaceQuirks(unitType, quirks)}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      note={carriedNote(weaponQuirks)}
    />
  );
}
