import { useCallback, useEffect, useState } from 'react';

import type { IGameUnit } from '@/types/gameplay';

import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { nameEchoesUnitIdentity } from '@/utils/gameplay/unitIdentityName';
import { composeUnitName } from '@/utils/unit/composeUnitName';

const NO_DESIGNS: Readonly<Record<string, string>> = {};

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
  /** Keep the same array between renders: a new one asks the catalog again. */
  units: readonly IGameUnit[],
): (unit: IGameUnit) => string | undefined {
  const [catalog, setCatalog] = useState(NO_DESIGNS);
  useEffect(() => {
    let cancelled = false;
    const refs = new Set(
      units
        .filter((unit) => unit.unitRef && !knownDesign(unit))
        .map((unit) => unit.unitRef),
    );
    for (const ref of refs) {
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
  }, [units]);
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
