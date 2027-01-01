import React from 'react';

import { withWholeCBills } from '@/types/campaign/Money';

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
  damaged: { icon: 'impact', word: 'Damaged', className: 'text-red-400' },
  intact: {
    icon: 'check-circle',
    word: 'Intact',
    className: 'text-emerald-400',
  },
  crippled: {
    icon: 'crippled',
    word: 'Crippled',
    className: 'text-orange-400',
  },
  ejected: { icon: 'ejected', word: 'Ejected', className: 'text-amber-400' },
  aborted: { icon: 'aborted', word: 'Aborted', className: 'text-amber-400' },
  withdrawal: {
    icon: 'sign-out',
    word: 'Withdrawal',
    className: 'text-amber-400',
  },
  objective: {
    icon: 'objective',
    word: 'Objective met',
    className: 'text-emerald-400',
  },
  concede: {
    icon: 'concede',
    word: 'Conceded',
    className: 'text-amber-400',
  },
  timeUp: { icon: 'time-up', word: 'Expired', className: 'text-amber-400' },
  notFought: {
    icon: 'unavailable',
    word: 'Not fought',
    className: 'text-amber-400',
  },
  person: { icon: 'pilot', word: 'Personnel', className: 'text-emerald-400' },
  hired: { icon: 'add-person', word: 'Hired', className: 'text-emerald-400' },
  left: { icon: 'sign-out', word: 'Left', className: 'text-amber-400' },
  deserted: {
    icon: 'deserted',
    word: 'Deserted',
    className: 'text-red-400',
  },
  promoted: {
    icon: 'promoted',
    word: 'Promoted',
    className: 'text-emerald-400',
  },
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
  cbills: { icon: 'c-bills', word: 'C-bills', className: '' },
  balance: {
    icon: 'balance',
    word: 'Balance',
    className: 'text-text-theme-secondary',
  },
  loan: { icon: 'loan', word: 'Loan payment', className: 'text-amber-400' },
  company: {
    icon: 'force',
    word: 'Company share',
    className: 'text-emerald-400',
  },
  employer: {
    icon: 'employer',
    word: 'Employer share',
    className: 'text-amber-400',
  },
  contract: { icon: 'contract', word: 'Contract', className: 'text-cyan-400' },
  bought: { icon: 'purchase', word: 'Bought', className: 'text-cyan-400' },
  sold: { icon: 'sold', word: 'Sold', className: 'text-emerald-400' },
  salvage: { icon: 'salvage', word: 'Salvage', className: 'text-amber-400' },
  refit: {
    icon: 'customizer',
    word: 'Refit',
    className: 'text-violet-400',
  },
  byHand: { icon: 'edit', word: 'Manual', className: 'text-amber-400' },
  repair: { icon: 'repair', word: 'Repair', className: 'text-violet-400' },
  salary: { icon: 'salary', word: 'Salaries', className: 'text-emerald-400' },
  maintenance: {
    icon: 'repair',
    word: 'Maintenance',
    className: 'text-violet-400',
  },
  travel: { icon: 'travel', word: 'Travel', className: 'text-cyan-400' },
  date: {
    icon: 'calendar',
    word: 'Day',
    className: 'text-text-theme-secondary',
  },
  gameMaster: {
    icon: 'lock',
    word: 'Game master',
    className: 'text-violet-400',
  },
  campaign: { icon: 'campaign', word: 'Campaign', className: 'text-cyan-400' },
  system: {
    icon: 'settings',
    word: 'System',
    className: 'text-text-theme-secondary',
  },
  news: { icon: 'info', word: 'News', className: 'text-cyan-400' },
  yourWorld: {
    icon: 'location',
    word: 'Your world',
    className: 'text-amber-400',
  },
  warning: { icon: 'warning', word: 'Warning', className: 'text-red-400' },
  better: {
    icon: 'arrow-up',
    word: 'Improved',
    className: 'text-emerald-400',
  },
  worse: {
    icon: 'arrow-down',
    word: 'Worsened',
    className: 'text-red-400',
  },
  passed: { icon: 'check', word: 'Passed', className: 'text-emerald-400' },
  failed: { icon: 'close', word: 'Failed', className: 'text-red-400' },
  gameOver: {
    icon: 'game-over',
    word: 'Game ended',
    className: 'text-text-theme-secondary',
  },
  objectiveMissed: {
    icon: 'objective-missed',
    word: 'Objective not met',
    className: 'text-red-400',
  },
  captured: { icon: 'prisoner', word: 'Captured', className: 'text-amber-400' },
  rescued: { icon: 'rescued', word: 'Rescued', className: 'text-emerald-400' },
  shutdown: { icon: 'power', word: 'Shut down', className: 'text-amber-400' },
  mission: { icon: 'mission', word: 'Mission', className: 'text-cyan-400' },
  unit: { icon: 'mech', word: 'Unit', className: 'text-cyan-400' },
  roll: { icon: 'roll', word: 'Rolled', className: '' },
  target: { icon: 'to-hit', word: 'Needed', className: '' },
  search: { icon: 'search', word: 'Searched for', className: 'text-cyan-400' },
  ordered: { icon: 'ordered', word: 'Ordered', className: 'text-cyan-400' },
  delivered: {
    icon: 'inbox',
    word: 'Delivered',
    className: 'text-emerald-400',
  },
  restocked: {
    icon: 'refresh',
    word: 'Restocked',
    className: 'text-emerald-400',
  },
  cancelled: { icon: 'close', word: 'Cancelled', className: 'text-red-400' },
  overhead: { icon: 'overhead', word: 'Overhead', className: 'text-amber-400' },
  food: { icon: 'food', word: 'Food and housing', className: 'text-amber-400' },
  tax: { icon: 'tax', word: 'Taxes', className: 'text-amber-400' },
  rent: { icon: 'home', word: 'Rent', className: 'text-amber-400' },
  tired: { icon: 'tired', word: 'Tired', className: 'text-amber-400' },
  standing: { icon: 'standing', word: 'Standing', className: 'text-cyan-400' },
  morale: { icon: 'morale', word: 'Morale', className: 'text-amber-400' },
  auction: { icon: 'auction', word: 'Auction', className: 'text-amber-400' },
  difficulty: {
    icon: 'difficulty',
    word: 'Difficulty',
    className: 'text-text-theme-secondary',
  },
  turns: {
    icon: 'clock',
    word: 'Turns',
    className: 'text-text-theme-secondary',
  },
  undone: { icon: 'undo', word: 'Undone', className: 'text-amber-400' },
});

export type LogKind = keyof typeof LOG_KINDS;

/** The icon of a kind inside a line, in place of its word. */
export function KindSign({
  kind,
  word = LOG_KINDS[kind].word,
  title = word,
}: {
  readonly kind: LogKind;
  /** Read out; empty when the text beside the icon says it. */
  readonly word?: string;
  readonly title?: string;
}): React.ReactElement {
  const { icon, className } = LOG_KINDS[kind];
  return (
    <span title={title.replace(/^[\s.,:;]+|[\s:;]+$/g, '')}>
      <LogSign icon={icon} word={word} className={className} />
    </span>
  );
}

/** The kind that says how a unit left a battle or in what state. */
const UNIT_END_KINDS: Readonly<Record<string, LogKind>> = {
  intact: 'intact',
  damaged: 'damaged',
  crippled: 'crippled',
  destroyed: 'destroyed',
  ejected: 'ejected',
  retreated: 'withdrawal',
  withdrawn: 'withdrawal',
  captured: 'captured',
  shutdown: 'shutdown',
  operational: 'intact',
};

/**
 * How a unit ended a battle, as its icon. `word` is read out and shown as the
 * tooltip; a code without an icon shows it as text.
 */
export function UnitEndSign({
  code,
  word,
}: {
  readonly code: string;
  readonly word?: string;
}): React.ReactElement {
  if (!Object.hasOwn(UNIT_END_KINDS, code)) return <>{word ?? code}</>;
  return <KindSign kind={UNIT_END_KINDS[code]} word={word} />;
}

/** Text of a log: whole C-bills, with their sign beside every amount. */
export function LogMoney({
  text,
}: {
  readonly text: string;
}): React.ReactElement {
  return (
    <>
      {withWholeCBills(text)
        .split(/(?<=\d )(C-[Bb]ills)/)
        .map((part, index) =>
          index % 2 ? <KindSign key={index} kind="cbills" word={part} /> : part,
        )}
    </>
  );
}

const withMoney = (content: React.ReactNode): React.ReactNode =>
  typeof content === 'string' ? <LogMoney text={content} /> : content;

/** A log line that starts with the icon of its kind. */
export function KindLogRow({
  kind,
  word = LOG_KINDS[kind].word,
  text,
  result,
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
          {word && <span className="sr-only">{word}</span>} {withMoney(text)}
        </>
      }
      result={withMoney(result)}
      {...rest}
    />
  );
}
