/**
 * What a list shows for a platoon or squad where other units show tonnage:
 * troopers and motion type, or troopers and weight class.
 */
import { useEffect, useState } from 'react';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { infantryKind } from '@/utils/gameplay/infantry/identity';

/** The catalog fields the line reads; infantry and battle armor differ. */
interface ISmallUnitRecord {
  readonly motionType?: string;
  readonly platoon?: { readonly totalTroopers?: number };
  readonly squadSize?: number;
  readonly weightClass?: string;
}

/** A catalog weight class as players read it (`PAL` is PA(L)). */
function weightClassLabel(raw: string): string {
  const key = (value: string) => value.replace(/[^a-z]/gi, '').toLowerCase();
  return (
    Object.values(BattleArmorWeightClass).find(
      (value) => key(value) === key(raw),
    ) ?? raw
  );
}

/** A motion type in title case; VTOL and UMU stay acronyms. */
function motionLabel(raw: string): string {
  return ['VTOL', 'UMU'].includes(raw.toUpperCase())
    ? raw.toUpperCase()
    : raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

/** The line for one catalog record, or an empty string if it has no facts. */
function describe(record: ISmallUnitRecord): string {
  const troopers = record.platoon?.totalTroopers ?? record.squadSize;
  const trait = record.platoon
    ? record.motionType && motionLabel(record.motionType)
    : record.weightClass && weightClassLabel(record.weightClass);
  return [troopers !== undefined && `${troopers} Troopers`, trait]
    .filter(Boolean)
    .join(' · ');
}

/** `fallback` for other units; the looked-up trooper line for these two. */
export function SmallUnitLine({
  reference,
  fallback,
}: {
  readonly reference: string;
  readonly fallback: string;
}): React.ReactElement {
  const small =
    infantryKind({ unitType: parseUnitReference(reference).family }) !==
    undefined;
  const [line, setLine] = useState('');
  useEffect(() => {
    if (!small) return;
    let cancelled = false;
    getCanonicalUnitService()
      .getById(reference)
      .then((unit) => {
        if (!cancelled && unit)
          setLine(describe(unit as unknown as ISmallUnitRecord));
      })
      // The row stays usable without its trooper line.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reference, small]);
  return <>{small ? line : fallback}</>;
}
