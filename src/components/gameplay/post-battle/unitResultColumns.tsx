import type { DataColumn } from '@/components/ui';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { recordedUnitName } from '../recordedUnitName';

type UnitResultColumn = DataColumn<IPostBattleReport['units'][number]>;

/** Narrow cells and 12 px text on a phone, so that no column is cut off. */
export const UNIT_RESULT_TABLE_CLASS =
  'max-sm:text-xs max-sm:[&_:is(td,th)]:px-1';

/** What every unit results table starts with. */
export const UNIT_RESULT_COLUMNS: readonly UnitResultColumn[] = [
  {
    key: 'unit',
    header: 'Unit',
    cell: (unit) => recordedUnitName(unit.designation),
    className: 'font-medium',
  },
  {
    key: 'side',
    header: 'Side',
    cell: (unit) => <span className="capitalize">{unit.side}</span>,
  },
  {
    key: 'dealt',
    header: 'Damage Dealt',
    cell: (unit) => unit.damageDealt,
    numeric: true,
  },
  {
    key: 'taken',
    header: 'Damage Taken',
    cell: (unit) => unit.damageReceived,
    numeric: true,
    // A phone has no room for it. Damage and Losses below shows it.
    className: 'max-sm:hidden',
  },
  { key: 'kills', header: 'Kills', cell: (unit) => unit.kills, numeric: true },
];
