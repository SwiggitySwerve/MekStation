import { useMemo } from 'react';

import type { IGameCreatedPayload, IGameUnit } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { GameEventType } from '@/types/gameplay';

import { useUnitDesignNames } from '../unitDesignNames';

const NO_UNITS: readonly IGameUnit[] = [];

/** The report with every unit named by its design, and its pilot in brackets. */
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
  const nameOf = useUnitDesignNames(opening);
  return useMemo(() => {
    if (!report) return report;
    const units = report.units.map((row) => {
      const unit = opening.find(({ id }) => id === row.unitId);
      const designation = unit && nameOf(unit);
      return designation ? { ...row, designation } : row;
    });
    return { ...report, units };
  }, [report, opening, nameOf]);
}
