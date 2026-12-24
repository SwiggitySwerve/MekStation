import React from 'react';

import type { AppIconName } from './AppIcon';

import { LogRow, LogSign } from './Log';

interface ILogKind {
  readonly icon: AppIconName;
  readonly word: string;
  readonly className: string;
}

const kinds = <K extends string>(table: Record<K, ILogKind>) => table;

/** What a record can be about: one icon, word and colour for every log. */
export const LOG_KINDS = kinds({
  battle: { icon: 'swords', word: 'Battle', className: 'text-amber-400' },
  victory: { icon: 'trophy', word: 'Victory', className: 'text-emerald-400' },
  defeat: { icon: 'defeat', word: 'Defeat', className: 'text-red-400' },
  draw: { icon: 'draw', word: 'Draw', className: 'text-amber-400' },
  destroyed: {
    icon: 'destroyed',
    word: 'Destroyed',
    className: 'text-red-400',
  },
  notFought: {
    icon: 'unavailable',
    word: 'Not fought',
    className: 'text-amber-400',
  },
  person: { icon: 'pilot', word: 'Personnel', className: 'text-emerald-400' },
  hired: { icon: 'add-person', word: 'Hired', className: 'text-emerald-400' },
  left: { icon: 'sign-out', word: 'Left', className: 'text-amber-400' },
  wounded: { icon: 'wound', word: 'Wounded', className: 'text-red-400' },
  killed: { icon: 'destroyed', word: 'KIA', className: 'text-red-400' },
  missing: { icon: 'missing', word: 'MIA', className: 'text-amber-400' },
  healed: { icon: 'medical', word: 'Healed', className: 'text-emerald-400' },
  medical: { icon: 'medical', word: 'Medical', className: 'text-red-400' },
  experience: { icon: 'star', word: 'Experience', className: 'text-amber-400' },
  award: { icon: 'award', word: 'Award', className: 'text-rose-400' },
  finances: { icon: 'money', word: 'Finances', className: 'text-amber-400' },
  moneyIn: {
    icon: 'money-in',
    word: 'Received',
    className: 'text-emerald-400',
  },
  moneyOut: { icon: 'money-out', word: 'Spent', className: 'text-red-400' },
  contract: { icon: 'contract', word: 'Contract', className: 'text-cyan-400' },
  bought: { icon: 'purchase', word: 'Bought', className: 'text-cyan-400' },
  salvage: { icon: 'salvage', word: 'Salvage', className: 'text-amber-400' },
  repair: { icon: 'repair', word: 'Repair', className: 'text-violet-400' },
  travel: { icon: 'travel', word: 'Travel', className: 'text-cyan-400' },
  date: {
    icon: 'calendar',
    word: 'Day',
    className: 'text-text-theme-secondary',
  },
  campaign: { icon: 'campaign', word: 'Campaign', className: 'text-cyan-400' },
  system: {
    icon: 'settings',
    word: 'System',
    className: 'text-text-theme-secondary',
  },
  news: { icon: 'info', word: 'News', className: 'text-cyan-400' },
  warning: { icon: 'warning', word: 'Warning', className: 'text-red-400' },
});

export type LogKind = keyof typeof LOG_KINDS;

/** The icon of a kind inside a line, in place of its word. */
export function KindSign({
  kind,
  word = LOG_KINDS[kind].word,
}: {
  readonly kind: LogKind;
  readonly word?: string;
}): React.ReactElement {
  const { icon, className } = LOG_KINDS[kind];
  return (
    <span title={word.replace(/:$/, '')}>
      <LogSign icon={icon} word={word} className={className} />
    </span>
  );
}

/** A log line that starts with the icon of its kind. */
export function KindLogRow({
  kind,
  word = LOG_KINDS[kind].word,
  text,
  ...rest
}: Omit<
  React.ComponentProps<typeof LogRow>,
  'icon' | 'iconClassName' | 'text'
> & {
  readonly kind: LogKind;
  /** Read out in place of the kind's word; empty when the text says it. */
  readonly word?: string;
  readonly text?: React.ReactNode;
}): React.ReactElement {
  const { icon, className } = LOG_KINDS[kind];
  return (
    <LogRow
      icon={icon}
      iconClassName={className}
      title={word || LOG_KINDS[kind].word}
      text={
        <>
          {word && <span className="sr-only">{word}</span>} {text}
        </>
      }
      {...rest}
    />
  );
}
