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
  'game-master': 'gameMaster',
};

export const CATEGORY_LABELS: Readonly<Record<ActivityLogCategory, string>> = {
  battle: 'Battle',
  personnel: 'Personnel',
  medical: 'Medical',
  finances: 'Finances',
  acquisitions: 'Acquisitions',
  technical: 'Technical',
  travel: 'Travel',
  'game-master': 'Game Master',
};

/** A piece of a message; with a kind, words that an icon says. */
export interface ICampaignLogPart {
  readonly text: string;
  readonly kind?: LogKind;
}

interface ICampaignLogLine {
  /** What the whole message is about: the icon at the start of the row. */
  readonly kind: LogKind;
  /** Joined, the parts are the message, word for word. */
  readonly parts: readonly ICampaignLogPart[];
  readonly outcome?: 'done' | 'failed';
}

/** Which messages are about what. The words themselves are in `WORD_KINDS`. */
const MESSAGE_KINDS: readonly (readonly [
  RegExp,
  LogKind,
  ICampaignLogLine['outcome']?,
])[] = [
  [
    /^(?:Spent [\d,.]+ C-|Daily (?:costs|salaries|maintenance)|Travel fees|Loan (?:re)?payment|Monthly|Taxes)/,
    'moneyOut',
  ],
  [
    /^(?:Received [\d,.]+ C-|Final payment for contract|Contract ".*" final payment)/,
    'moneyIn',
  ],
  [/^Kept the wreck of /, 'salvage'],
  [/ was lost in battle\. The employer offers /, 'destroyed'],
  [/^Sold /, 'sold'],
  [/^(?:Bought|Purchased) /, 'bought'],
  [/^Hired /, 'hired'],
  [/^Removed participant /, 'left'],
  [/^(?:Accepted contract|Contract) /, 'contract'],
  [/^Repair completed for /, 'repair', 'done'],
  [/^Repair blocked for /, 'repair', 'failed'],
  [/^Refit to .* completed\b/, 'refit', 'done'],
  [/^Refit to /, 'refit'],
  [/^(?:Allocated .* of salvage|Salvage allocation )/, 'salvage'],
  [/^Everyone earned .* experience/, 'experience'],
  [/^Jumped to /, 'travel'],
  [/ promoted\b/, 'promoted'],
  [/ recovered$/, 'healed'],
  [/ was killed in battle$/, 'killed'],
  [/ was wounded in battle \(/, 'wounded'],
  [/ destroyed$/, 'destroyed'],
];

/**
 * Standard words of the messages and the kind whose icon says them. Each stands
 * at a fixed place of its message, so a name or a reason never loses a word.
 */
const WORD_KINDS: readonly (readonly [RegExp, LogKind])[] = [
  [/^Spent (?=[\d,.]+ C-)/, 'moneyOut'],
  [/^Received (?=[\d,.]+ C-)/, 'moneyIn'],
  [/^Daily costs: /, 'date'],
  [/(?<=^(?:Daily|Monthly) )salaries(?= for )/, 'salary'],
  [/(?<=^Daily )maintenance(?= for )/, 'maintenance'],
  [/^Salvage allocation (?=.* corrected by the GM\.$)/, 'salvage'],
  [/^Travel fees: /, 'travel'],
  [/^Loan (?:re)?payment(?::? |$)/, 'loan'],
  [/^Sold /, 'sold'],
  [/^(?:Bought|Purchased) /, 'bought'],
  [/^Hired /, 'hired'],
  [/^Removed participant /, 'left'],
  [/^(?:Final payment for contract|Accepted contract|Contract) /, 'contract'],
  [/(?<=^Contract ".*") final payment:/, 'moneyIn'],
  [/(?<=^Contract ".*") expired$/, 'timeUp'],
  [/^Repair (?:completed|blocked) for /, 'repair'],
  [/^Refit to /, 'refit'],
  [/(?<=^Refit to .*) completed(?= \(|$)/, 'refit'],
  [/^Jumped to /, 'travel'],
  [/(?<=\()balance (?=-?[\d,.]+ C-)/, 'balance'],
  [/(?<=^Battle recorded: .*, )contract paid /, 'moneyIn'],
  [/ recovered$/, 'healed'],
  [/ was killed in battle$/, 'killed'],
  [/ was wounded in battle(?= \()/, 'wounded'],
  [/ destroyed$/, 'destroyed'],
];
const WORDS = new RegExp(
  WORD_KINDS.map(([words]) => `(${words.source})`).join('|'),
  'g',
);

function messageParts(message: string): ICampaignLogPart[] {
  const parts: ICampaignLogPart[] = [];
  let cursor = 0;
  for (const match of message.matchAll(WORDS)) {
    if (match.index > cursor)
      parts.push({ text: message.slice(cursor, match.index) });
    const which = match.slice(1).findIndex((words) => words !== undefined);
    parts.push({ text: match[0], kind: WORD_KINDS[which][1] });
    cursor = match.index + match[0].length;
  }
  if (cursor < message.length) parts.push({ text: message.slice(cursor) });
  return parts;
}

/** One campaign message as a log line: its icon, and what is left to say. */
export function campaignLogLine(
  category: ActivityLogCategory,
  message: string,
): ICampaignLogLine {
  const known = MESSAGE_KINDS.find(([words]) => words.test(message));
  return {
    kind: known?.[1] ?? CATEGORY_KIND[category],
    parts: messageParts(message),
    outcome: known?.[2],
  };
}
