import type { LogKind } from '@/components/ui/LogKind';
import type { ActivityLogCategory } from '@/types/campaign/ActivityLog';

export const CATEGORY_KIND: Readonly<Record<ActivityLogCategory, LogKind>> = {
  battle: 'battle',
  personnel: 'person',
  medical: 'medical',
  finances: 'finances',
  acquisitions: 'bought',
  technical: 'repair',
  travel: 'travel',
};

export const CATEGORY_LABELS: Readonly<Record<ActivityLogCategory, string>> = {
  battle: 'Battle',
  personnel: 'Personnel',
  medical: 'Medical',
  finances: 'Finances',
  acquisitions: 'Acquisitions',
  technical: 'Technical',
  travel: 'Travel',
};

interface ICampaignLogLine {
  readonly kind: LogKind;
  /** The message around the words the icon says; `said` stays for readers. */
  readonly before: string;
  readonly said: string;
  readonly after: string;
  readonly outcome?: 'done' | 'failed';
}

/**
 * How campaign messages begin or end, and the kind that says it. The matched
 * words are what the icon replaces; a lookahead keeps them in the text.
 */
const MESSAGE_KINDS: readonly (readonly [
  RegExp,
  LogKind,
  ICampaignLogLine['outcome']?,
])[] = [
  [/^Spent (?=[\d,.]+ C-bills)/, 'moneyOut'],
  [/^Received (?=[\d,.]+ C-bills)/, 'moneyIn'],
  [/^Sold /, 'moneyIn'],
  [/^(?=(?:Daily costs|Travel fees|Loan payment|Monthly|Taxes)\b)/, 'moneyOut'],
  [
    /^(?=(?:Final payment for contract|Contract ".*" final payment)\b)/,
    'moneyIn',
  ],
  [/^(?:Bought|Purchased) /, 'bought'],
  [/^Hired /, 'hired'],
  [/^Removed participant /, 'left'],
  [/^Accepted contract /, 'contract'],
  [/^Contract (?=")/, 'contract'],
  [/^Repair completed for /, 'repair', 'done'],
  [/^Repair blocked for /, 'repair', 'failed'],
  [/^(?=Allocated .* of salvage)/, 'salvage'],
  [/^(?=Everyone earned .* experience)/, 'experience'],
  [/^Jumped to /, 'travel'],
  [/ recovered$/, 'healed'],
  [/ destroyed$/, 'destroyed'],
];

/** One campaign message as a log line: its icon, and what is left to say. */
export function campaignLogLine(
  category: ActivityLogCategory,
  message: string,
): ICampaignLogLine {
  for (const [words, kind, outcome] of MESSAGE_KINDS) {
    const match = words.exec(message);
    if (!match) continue;
    return {
      kind,
      before: message.slice(0, match.index),
      said: match[0],
      after: message.slice(match.index + match[0].length),
      outcome,
    };
  }
  return {
    kind: CATEGORY_KIND[category],
    before: '',
    said: '',
    after: message,
  };
}
