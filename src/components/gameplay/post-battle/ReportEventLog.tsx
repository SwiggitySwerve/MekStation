/**
 * The saved battle's log on the match report: the lines every battle log has.
 * The page loads it apart, as the lines bring the rules with them.
 */
import { Fragment, useMemo } from 'react';

import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { LogHeading } from '@/components/ui/Log';

import { BattleLogRow } from '../battleLog/BattleLogRow';
import { replayLog } from '../battleLog/replayLogRows';
import { recordedUnitName } from '../recordedUnitName';

/** One line per action, grouped by turn, with units named as the report does. */
export function ReportEventLog({
  report,
}: {
  readonly report: IPostBattleReport;
}): React.ReactElement {
  const turns = useMemo(
    () =>
      replayLog(
        report.log,
        Object.fromEntries(
          report.units.map((unit) => [
            unit.unitId,
            recordedUnitName(unit.designation),
          ]),
        ),
      ),
    [report],
  );
  return (
    <>
      {turns.map(({ label, rows }) => (
        <Fragment key={rows[0].id}>
          <LogHeading>{label}</LogHeading>
          {rows.map((row) => (
            <BattleLogRow
              key={row.id}
              row={row}
              showRoll
              data-testid={`match-report-log-${row.id}`}
            />
          ))}
        </Fragment>
      ))}
    </>
  );
}
