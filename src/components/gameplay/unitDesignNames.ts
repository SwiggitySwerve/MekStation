import { useCallback, useEffect, useMemo, useState } from 'react';

import type { IGameSession, IGameUnit } from '@/types/gameplay';

import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { nameEchoesUnitIdentity } from '@/utils/gameplay/unitIdentityName';
import { composeUnitName } from '@/utils/unit/composeUnitName';

const NO_DESIGNS: Readonly<Record<string, string>> = {};
const NO_UNITS: readonly IGameUnit[] = [];

/** A stock design's file says "model" where others say "variant". */
function designName(design: {
  readonly chassis?: string;
  readonly variant?: string;
  readonly model?: unknown;
}): string | undefined {
  return (
    design.chassis &&
    composeUnitName(
      design.chassis,
      String(design.variant ?? design.model ?? ''),
    )
  );
}

/** The design's name where the battle or the stock list already tells it. */
function knownDesign(unit: IGameUnit): string | undefined {
  return unit.customUnitDefinition
    ? designName(unit.customUnitDefinition)
    : representativeUnitByRef(unit.unitRef)?.unitName;
}

/**
 * Names a recorded unit by its design, with its pilot in brackets. A battle
 * records a unit under its pilot's name alone, or under its design's file name
 * when it has no pilot. Until the catalog answers, or when it does not know the
 * design, the result is undefined and the recorded name stays.
 */
export function useUnitDesignNames(
  units: readonly IGameUnit[],
): (unit: IGameUnit) => string | undefined {
  const [catalog, setCatalog] = useState(NO_DESIGNS);
  // As text, so that a new array of the same units asks nothing again.
  const unknown = JSON.stringify([
    ...new Set(
      units
        .filter((unit) => unit.unitRef && !knownDesign(unit))
        .map((unit) => unit.unitRef),
    ),
  ]);
  useEffect(() => {
    let cancelled = false;
    for (const ref of JSON.parse(unknown) as string[]) {
      getCanonicalUnitService()
        .getById(ref)
        .then((design) => {
          const name = design && designName(design);
          if (name && !cancelled)
            setCatalog((old) => ({ ...old, [ref]: name }));
        })
        // The recorded name stays.
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [unknown]);
  return useCallback(
    (unit) => {
      const design = knownDesign(unit) ?? catalog[unit.unitRef];
      if (!design) return undefined;
      return nameEchoesUnitIdentity(unit) || unit.name.includes(design)
        ? design
        : `${design} (${unit.name})`;
    },
    [catalog],
  );
}

/** The units under the names of useUnitDesignNames; the same array when no name changes. */
export function useNamedUnits(
  units: readonly IGameUnit[],
): readonly IGameUnit[] {
  const nameOf = useUnitDesignNames(units);
  return useMemo(() => {
    const named = units.map((unit) => ({
      ...unit,
      // A unit recorded under its own id is one the recording does not name.
      name: (unit.name !== unit.id && nameOf(unit)) || unit.name,
    }));
    return named.every(({ name }, index) => name === units[index].name)
      ? units
      : named;
  }, [units, nameOf]);
}

/**
 * A contract battle to show, with each unit named by its design and its pilot
 * in brackets, so that the map can label it by its chassis. Every other battle
 * records its units under their design's name already. For display only: the
 * recorded names stay.
 */
export function useNamedBattle(session: IGameSession): IGameSession {
  const units = useNamedUnits(
    session.config.contractId ? session.units : NO_UNITS,
  );
  return useMemo(
    () =>
      units === NO_UNITS || units === session.units
        ? session
        : { ...session, units },
    [session, units],
  );
}
