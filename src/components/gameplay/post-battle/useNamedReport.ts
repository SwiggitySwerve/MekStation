import { useEffect, useMemo, useState } from 'react';

import type { IGameCreatedPayload, IGameUnit } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType } from '@/types/gameplay';
import { nameEchoesUnitIdentity } from '@/utils/gameplay/unitIdentityName';
import { composeUnitName } from '@/utils/unit/composeUnitName';

const NO_UNITS: readonly IGameUnit[] = [];

/** The design's name where the battle or the stock list already tells it. */
function knownDesign(unit: IGameUnit): string | undefined {
  const custom = unit.customUnitDefinition;
  return custom
    ? composeUnitName(custom.chassis, custom.model ?? '')
    : representativeUnitByRef(unit.unitRef)?.unitName;
}

/**
 * The report with every unit named by its design, and its pilot in brackets.
 * A battle records a unit with a pilot under the pilot's name alone. Until the
 * catalog answers, or when it does not know the design, that name stays.
 */
export function useNamedReport<T extends IPostBattleReport | undefined>(
  report: T,
): T {
  const opening = useMemo(
    () =>
      (
        report?.log.find((event) => event.type === GameEventType.GameCreated)
          ?.payload as Partial<IGameCreatedPayload> | undefined
      )?.units ?? NO_UNITS,
    [report],
  );
  const [catalog, setCatalog] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => {
    let cancelled = false;
    const refs = new Set(
      opening
        .filter((unit) => unit.unitRef && !knownDesign(unit))
        .map((unit) => unit.unitRef),
    );
    for (const ref of refs) {
      getCanonicalUnitService()
        .getById(ref)
        .then((design) => {
          if (cancelled || !design) return;
          // A stock design's file says "model" where others say "variant".
          const { chassis, variant, model } = design;
          const name = composeUnitName(chassis, String(variant ?? model ?? ''));
          setCatalog((old) => ({ ...old, [ref]: name }));
        })
        // The recorded name stays.
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [opening]);
  return useMemo(() => {
    if (!report) return report;
    const units = report.units.map((row) => {
      const unit = opening.find(({ id }) => id === row.unitId);
      const design = unit && (knownDesign(unit) ?? catalog[unit.unitRef]);
      if (!unit || !design) return row;
      const anonymous =
        nameEchoesUnitIdentity(unit) || unit.name.includes(design);
      return {
        ...row,
        designation: anonymous ? design : `${design} (${unit.name})`,
      };
    });
    return { ...report, units };
  }, [report, opening, catalog]);
}
