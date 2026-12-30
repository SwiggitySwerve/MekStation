import React from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';
import type { IFormattedEvent } from '@/types/gameplay';

import { type ILogParty, LogRow, LogSign } from '@/components/ui/Log';
import { type GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import type { IReplayLogRow, IReplayLogUnit } from './replayLogRows';

import { useBattleViewer } from '../battleSidesContext';
import { DEVICE_CHANGE_TEXT } from '../EventLogDisplay.conditionText';
import { getIconColor } from '../EventLogDisplay.formatters';
import { sideLook } from '../sideLook';
import { tabletopSideColor } from '../tabletop/TabletopLabels.headingTag';
import {
  BattleLogWords,
  initiativeResult,
  MARKED,
  markMatches,
  openingSign,
} from './BattleLogWords';

export const EVENT_ICON_NAMES: Readonly<
  Record<IFormattedEvent['icon'], AppIconName>
> = {
  movement: 'arrow-right',
  attack: 'swords',
  miss: 'swords',
  destroyed: 'destroyed',
  damage: 'impact',
  heat: 'flame',
  critical: 'warning',
  phase: 'encounter',
  status: 'info',
};

type LogText = (text: string) => React.ReactNode;

/** A unit in the side colour it has on the map. A name never gets icons; a
 * search only marks it. */
function party(
  unit: Pick<IReplayLogUnit, 'name' | 'side'> | undefined,
  highlight: string | undefined,
  viewer: GameSide | null,
): ILogParty | undefined {
  return (
    unit && {
      name: highlight ? markMatches(unit.name, highlight) : unit.name,
      color: unit.side && tabletopSideColor(sideLook(unit.side, viewer).paint),
    }
  );
}

/** One action of a battle, live or replayed. */
export function BattleLogRow({
  row,
  showRoll = false,
  highlight,
  ...rest
}: {
  readonly row: IReplayLogRow;
  /** Puts the dice of a shot in the line. */
  readonly showRoll?: boolean;
  /** Lower-case search text to mark. */
  readonly highlight?: string;
} & Omit<
  React.ComponentProps<typeof LogRow>,
  'text' | 'icon' | 'actor' | 'target' | 'detail' | 'result' | 'muted'
>): React.ReactElement {
  // A public player name can itself be a log word, such as “Passed”. It reads
  // as the actor, without a side or unit: the event records neither.
  const viewer = useBattleViewer();
  const deviceChange = row.text.endsWith(DEVICE_CHANGE_TEXT);
  const player = deviceChange
    ? { name: row.text.slice(0, -DEVICE_CHANGE_TEXT.length - 1) }
    : undefined;
  const show: LogText = (text) => {
    if (deviceChange) return highlight ? markMatches(text, highlight) : text;
    return <BattleLogWords text={text} highlight={highlight} />;
  };
  const sign = deviceChange ? undefined : openingSign(row.text);
  const labelledOrder =
    sign?.caption && sign.word === 'Initiative' && !!row.result;
  const found = highlight && sign?.word.toLowerCase().includes(highlight);
  const Word = found ? 'mark' : 'span';
  return (
    <LogRow
      data-initiative-order={labelledOrder || undefined}
      icon={sign?.icon ?? row.sign ?? EVENT_ICON_NAMES[row.icon]}
      iconClassName={
        found ? MARKED : (sign?.className ?? getIconColor(row.icon))
      }
      iconTitle={sign?.word === row.sentence ? undefined : sign?.word}
      actor={party(row.actor ?? player, highlight, viewer)}
      text={
        sign ? (
          <>
            <Word
              className={
                sign.caption ? (found ? MARKED : undefined) : 'sr-only'
              }
            >
              {sign.word}
            </Word>{' '}
            {show(sign.rest)}
          </>
        ) : (
          show(player ? DEVICE_CHANGE_TEXT : row.text)
        )
      }
      target={party(row.target, highlight, viewer)}
      targetSign={
        row.spotted && (
          <LogSign icon="spotter" word="spotted by" title="spotted by" />
        )
      }
      detail={showRoll && row.roll && show(row.roll)}
      result={
        row.result &&
        (labelledOrder
          ? initiativeResult(row.result, highlight, viewer)
          : show(row.result))
      }
      muted={row.muted}
      title={row.sentence}
      {...rest}
    />
  );
}
