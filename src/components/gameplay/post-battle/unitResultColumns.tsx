import type { DataColumn } from '@/components/ui';
import type { GameSide } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { useBattleSides } from '../battleSidesContext';
import { recordedUnitName } from '../recordedUnitName';
import { sideName } from '../sideLook';

function SideName({ side }: { readonly side: GameSide }): React.ReactElement {
  return <span>{sideName(side, useBattleSides())}</span>;
}

type UnitResultColumn = DataColumn<IPostBattleReport['units'][number]>;

/** What every unit results table starts with. */
export const UNIT_RESULT_COLUMNS: readonly UnitResultColumn[] = [
  {
    key: 'unit',
    header: 'Unit',
    cell: (unit) => recordedUnitName(unit.designation),
    className: 'font-medium',
    rowHeader: true,
  },
  {
    key: 'side',
    header: 'Side',
    cell: (unit) => <SideName side={unit.side} />,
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
  },
  { key: 'kills', header: 'Kills', cell: (unit) => unit.kills, numeric: true },
];
