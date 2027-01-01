import React from 'react';

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';

import { LogSign } from '@/components/ui/Log';
import {
  KindLogRow,
  KindSign,
  type LogKind,
  LogMoney,
} from '@/components/ui/LogKind';
import { withCampaignDates } from '@/lib/campaign/campaignCalendar';
import {
  displayPartNames,
  withUnitNames,
} from '@/lib/campaign/repair/partDisplayName';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { withWholeCBills } from '@/types/campaign/Money';

import { campaignLogLine, type ICampaignLogPart } from './campaignLogLine';

/**
 * Standard words of a message as their icon, and the short word seen beside
 * it. When that word is one of the stored ones, it is seen in its place, so
 * nothing is said twice. The rest is only read out.
 */
function StandardWords({
  text,
  shown,
  kind,
}: {
  readonly text: string;
  readonly shown?: string;
  /** Left out where the row's own icon is this one. */
  readonly kind?: LogKind;
}): React.ReactElement {
  const [, word, mark] = /^(.*?)( ·|:)?$/.exec(shown ?? '') ?? [];
  const at = word ? text.toLowerCase().indexOf(word) : -1;
  const stored = at >= 0;
  return (
    <>
      {kind ? (
        <KindSign kind={kind} word={stored ? '' : text} title={text} />
      ) : (
        !stored && <span className="sr-only">{text}</span>
      )}
      {stored ? (
        <span className={kind && 'ml-1'}>
          {at > 0 && <span className="sr-only">{text.slice(0, at)}</span>}
          {text.slice(at, at + word.length)}
          {at + word.length < text.length && (
            <span className="sr-only">{text.slice(at + word.length)}</span>
          )}
          {mark && <span aria-hidden="true">{mark}</span>}
        </span>
      ) : (
        shown && <span aria-hidden="true"> {shown}</span>
      )}
    </>
  );
}

/**
 * A campaign message with an icon for every standard word. What the icon of
 * its row says already is only read out.
 */
export function CampaignLogWords({
  parts,
  rowKind,
}: {
  readonly parts: readonly ICampaignLogPart[];
  /** Left out where the line has no icon of its own. */
  readonly rowKind?: LogKind;
}): React.ReactElement {
  // The icon says "Contract", so what is left starts the sentence. After any
  // other word stands a name, which keeps its own letters.
  const start =
    rowKind === 'contract'
      ? parts.findIndex(({ kind }) => kind !== rowKind)
      : -1;
  return (
    <>
      {parts.map(({ text, kind, shown }, index) => {
        if (!kind && shown === undefined)
          return (
            <LogMoney
              key={index}
              text={
                index === start
                  ? text.charAt(0).toUpperCase() + text.slice(1)
                  : text
              }
            />
          );
        if (!kind)
          return (
            <React.Fragment key={index}>
              <span className="sr-only">{text}</span>
              {shown}
              {text.endsWith(' ') && ' '}
            </React.Fragment>
          );
        const before = parts[index - 1]?.text ?? '(';
        const after = parts[index + 1]?.text ?? '.';
        return (
          <React.Fragment key={index}>
            {!/[(\s]$/.test(before) && ' '}
            <StandardWords
              text={text.trim()}
              shown={shown}
              kind={kind === rowKind ? undefined : kind}
            />
            {!/^[\s.,:;)]/.test(after) && ' '}
          </React.Fragment>
        );
      })}
    </>
  );
}

/** A stored message with units and parts by name, whole C-bills and campaign dates. */
export function useReadableMessage(): (message: string) => string {
  const units = useCampaignRosterStore((state) => state.units);
  return (message) =>
    withCampaignDates(
      displayPartNames(withWholeCBills(withUnitNames(message, units))),
    );
}

/** How a battle can end: the kinds that may stand for its row. */
const RESULT_KINDS: readonly (LogKind | undefined)[] = [
  'victory',
  'defeat',
  'draw',
];

/** One entry of the campaign log, wherever it is listed. */
export function CampaignLogRow({
  entry,
  resultFirst = false,
  ...rest
}: {
  readonly entry: Pick<ICampaignActivityDisplayRow, 'category' | 'message'>;
  /** A battle with a result starts with the icon of that result, not of a battle. */
  readonly resultFirst?: boolean;
} & Omit<
  React.ComponentProps<typeof KindLogRow>,
  'kind' | 'word' | 'text' | 'title'
>): React.ReactElement {
  const message = useReadableMessage()(entry.message);
  const line = campaignLogLine(entry.category, message);
  const { outcome } = line;
  const result = resultFirst
    ? line.parts.find((part) => RESULT_KINDS.includes(part.kind))?.kind
    : undefined;
  const kind = result ?? line.kind;
  // The words of the replaced icon are still read out, like those of the result.
  const parts = result
    ? line.parts.map((part) =>
        part.kind === line.kind ? { ...part, kind: result } : part,
      )
    : line.parts;
  return (
    <KindLogRow
      kind={kind}
      word={parts.some((part) => part.kind === kind) ? '' : undefined}
      text={
        <>
          <CampaignLogWords parts={parts} rowKind={kind} />
          {outcome && (
            <>
              {' '}
              <LogSign
                icon={outcome === 'done' ? 'check' : 'close'}
                word=""
                title={outcome === 'done' ? 'Done' : 'Failed'}
                className={
                  outcome === 'done' ? 'text-emerald-400' : 'text-red-400'
                }
              />
            </>
          )}
        </>
      }
      title={message}
      {...rest}
    />
  );
}
