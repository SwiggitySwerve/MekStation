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

/** Which messages are about what; the first match wins. The words
 * themselves are in `WORD_KINDS`. */
const MESSAGE_KINDS: readonly (readonly [
  RegExp,
  LogKind,
  ICampaignLogLine['outcome']?,
])[] = [
  // Money. The narrower "Monthly ..." messages stand before the general one.
  [/^Monthly payment \d+ for contract /, 'moneyIn'],
  [/^Monthly overhead \(/, 'overhead'],
  [/^Monthly food and housing costs/, 'food'],
  [/^Taxes \(/, 'tax'],
  [
    /^(?:Spent [\d,.]+ C-|Daily (?:costs|salaries|maintenance)|Travel fees|Loan (?:re)?payment|Monthly)/,
    'moneyOut',
  ],
  [
    /^(?:Received [\d,.]+ C-|Final payment for contract|Contract ".*" final payment|Loan disbursement: )/,
    'moneyIn',
  ],
  [/^(?:Paid [\d,.]+ C-|Retirement payout for |Ransom paid for )/, 'moneyOut'],
  [/^Ransom for /, 'moneyIn'],
  [/^Pay held back on contract /, 'moneyOut'],
  [/^(?:Bonus on contract |Battle loss compensation for )/, 'moneyIn'],
  [/^(?:Rent for|First month's rent:) /, 'rent'],
  [/^Profit shares \(/, 'company'],
  // Game master corrections.
  [/^(?:Campaign funds|Funds) (?:corrected|adjusted) by /, 'finances'],
  [/^Campaign time (?:corrected by|advanced) \d/, 'date'],
  [/^Repair of .+ completed by the GM\.$/, 'repair'],
  [/ set ready by the GM\.$/, 'passed'],
  [
    /^(?:A repair|A unit|An entry of the stores|The salvage of a battle) was corrected by the GM\.$/,
    'byHand',
  ],
  [/^GM reversal of: /, 'undone'],
  // Units, stores and parts.
  [/^Kept the wreck of /, 'salvage'],
  [/ was lost in battle\./, 'destroyed'],
  [/^Sold /, 'sold'],
  [/^(?:Bought|Purchased) /, 'bought'],
  [/^Acquisition successful: .+ \(\d+x\)/, 'bought', 'done'],
  [/^Acquisition failed: .+ \(\d+x\)/, 'bought', 'failed'],
  [/^Searched for .+ \(\d+x\)/, 'search'],
  [/^(?:Delivery arrived|Delivered): /, 'delivered'],
  [/^Swindled: /, 'warning'],
  [/^Ordered /, 'ordered'],
  [/^Cancelled /, 'cancelled'],
  [/^Restocked /, 'restocked'],
  [/^Could not restock /, 'warning'],
  [/^Repair completed for /, 'repair', 'done'],
  [/^Repair blocked for /, 'repair', 'failed'],
  [/^Maintenance check of [^:]+: rolled \d/, 'maintenance'],
  [/^Refit to .* completed\b/, 'refit', 'done'],
  [/^Refit to /, 'refit'],
  [/^The refit to .+ failed its technician's roll /, 'refit'],
  [/^(?:Allocated .* of salvage|Salvage (?:allocation|divided:) )/, 'salvage'],
  // Contracts and battles.
  [/^(?:Accepted contract|Contract) /, 'contract'],
  [/^Standing with .+ (?:rose|fell) to /, 'standing'],
  [/^(?:Battle recorded|Battle corrected and recorded again)\b/, 'battle'],
  [
    /^(?:Scenario generated for |Battle ready to launch: |Launched mission )/,
    'mission',
  ],
  [/^Jumped to /, 'travel'],
  // People.
  [/^Hired /, 'hired'],
  [/^Removed participant /, 'left'],
  [/^Everyone earned .* experience/, 'experience'],
  [/^(?:Gunnery|Piloting) \d+ training for /, 'experience'],
  [/ earned the .+\.$/, 'award'],
  [/(?: promoted\b| is now a veteran and gained )/, 'promoted'],
  [/ has retired(?=$|\.)/, 'left'],
  [/ has deserted(?=$|\.)/, 'deserted'],
  [/^\d+ enemy pilots? taken prisoner$/, 'captured'],
  [
    / is (?:tired and in need of a break|badly fatigued and in need of rest|exhausted and in desperate need of rest|critically fatigued and should be immediately removed from active duty)\.$/,
    'tired',
  ],
  [/ has gone on leave\.$/, 'left'],
  [/ has returned from leave\.$/, 'intact'],
  [/(?: recovered| is no longer fatigued\.)$/, 'healed'],
  [/ was killed in battle$/, 'killed'],
  [/ was wounded in battle \(/, 'wounded'],
  [/ destroyed$/, 'destroyed'],
];

/**
 * Standard words of the messages and the kind whose icon says them. Each stands
 * at a fixed place of its message, so a name or a reason never loses a word.
 * No pattern may have a capture group: `WORDS` counts one for each row.
 */
const WORD_KINDS: readonly (readonly [RegExp, LogKind])[] = [
  // Money.
  [/^Spent (?=[\d,.]+ C-)/, 'moneyOut'],
  [/^Received (?=[\d,.]+ C-)/, 'moneyIn'],
  [/(?<=\()balance (?=-?[\d,.]+ C-)/, 'balance'],
  [/^Daily costs: /, 'date'],
  [/^Daily (?=(?:salaries|maintenance) for )/, 'date'],
  [/(?<=^(?:Daily|Monthly) )salaries(?= for )/, 'salary'],
  [/(?<=^(?:Daily|Monthly) salaries for \d+) personnel$/, 'person'],
  [/(?<=^Daily )maintenance(?= for )/, 'maintenance'],
  [/(?<=^Daily maintenance for \d+) units?$/, 'unit'],
  [/^Monthly payment (?=\d+ for contract )/, 'moneyIn'],
  [/^Monthly overhead (?=\()/, 'overhead'],
  // "Monthly" stays, so the row of this message is not left without text.
  [/(?<=^Monthly )food and housing costs/, 'food'],
  [/^Taxes (?=\()/, 'tax'],
  [/^Travel fees: /, 'travel'],
  [/^Loan (?:re)?payment(?::? |$)/, 'loan'],
  [/^Loan disbursement: /, 'moneyIn'],
  [/^Paid (?=[\d,.]+ C-bills to .+ on leaving$)/, 'moneyOut'],
  [/(?<=\. )Paid (?=[\d,.]+ C-bills on leaving\.$)/, 'moneyOut'],
  [/^Retirement payout for /, 'moneyOut'],
  [/^Ransom for /, 'moneyIn'],
  [/^Ransom paid for /, 'moneyOut'],
  [/^Bonus on (?=contract )/, 'moneyIn'],
  [/^Pay held back on (?=contract )/, 'moneyOut'],
  [/^Battle loss compensation for /, 'moneyIn'],
  [/^(?:Rent for|First month's rent:) /, 'rent'],
  [/^Profit shares (?=\()/, 'company'],
  // Game master corrections.
  [/^(?:Campaign funds|Funds) (?=(?:corrected|adjusted) by )/, 'finances'],
  [/(?<=^Funds )corrected (?=by )/, 'byHand'],
  [/(?<=^Campaign funds )adjusted (?=by )/, 'byHand'],
  [/^Campaign time (?=(?:corrected by|advanced) \d)/, 'date'],
  [/(?<=^Campaign time )corrected (?=by \d)/, 'byHand'],
  [/(?<=^Campaign time corrected by \d+ days?), with a journey to /, 'travel'],
  [/(?<=^Campaign time .*\. )Campaign location changed (?=from )/, 'travel'],
  [/^Repair of (?=.+ completed by the GM\.$)/, 'repair'],
  [/(?<= )set ready(?= by the GM\.$)/, 'passed'],
  [
    /(?<=^(?:Salvage allocation .*|(?:A repair|A unit|An entry of the stores|The salvage of a battle) was)) corrected(?= by the GM\.$)/,
    'byHand',
  ],
  [/^GM reversal of: /, 'undone'],
  // Units, stores and parts.
  [/^Sold /, 'sold'],
  [/^(?:Bought|Purchased) /, 'bought'],
  [/(?<=^Bought .*), arrives (?=\d)/, 'travel'],
  [/^Acquisition (?:successful|failed): (?=.+ \(\d+x\))/, 'bought'],
  [/^Searched for (?=.+ \(\d+x\))/, 'search'],
  [/^(?:Delivery arrived|Delivered): /, 'delivered'],
  [/^Swindled: /, 'warning'],
  [/^Ordered /, 'ordered'],
  [/^Cancelled /, 'cancelled'],
  [/^Restocked /, 'restocked'],
  [/^Could not restock /, 'warning'],
  [/^Repair (?:completed|blocked) for /, 'repair'],
  [/^Maintenance check of (?=[^:]+: rolled \d)/, 'maintenance'],
  [/(?<=^Maintenance check of [^:]+: )rolled (?=\d)/, 'roll'],
  [/(?<=^Maintenance check of [^:]+: rolled \d+, )needed (?=\d)/, 'target'],
  [/(?<=^Maintenance check of .*\)\. )Failed(?=; quality )/, 'failed'],
  [/(?<=^Maintenance check of .*\)\. )Passed(?=; quality )/, 'passed'],
  [/^Refit to /, 'refit'],
  [/(?<=^Refit to .*) completed(?= \(|$)/, 'refit'],
  [/^The refit to (?=.+ failed its technician's roll )/, 'refit'],
  [/^Salvage allocation (?=.* corrected by the GM\.$)/, 'salvage'],
  [/^Salvage divided: /, 'salvage'],
  [/(?<=^Salvage divided: \d+) for the company(?=, )/, 'company'],
  [/(?<=^Salvage divided: .*, \d+) for the employer$/, 'employer'],
  // Contracts and battles.
  [
    /^(?:Final payment for contract|Accepted contract|Contract(?! market)) /,
    'contract',
  ],
  [/(?<=^Contract ".*") final payment:/, 'moneyIn'],
  [/(?<=^Contract ".*") expired$/, 'timeUp'],
  [
    /(?<=^Contract ".*") fulfilled(?= \((?:Success|Partial Success|Failed|Breach)\)$)/,
    'objective',
  ],
  [/(?<=^Contract ".*" closed \([A-Za-z ]+\); )paid (?=[\d,.]+ C-)/, 'moneyIn'],
  [/(?<=^Contract ".*") completed$/, 'passed'],
  [/(?<=^Contract ".*": )enemy morale (?=.+ to )/, 'morale'],
  [/^Standing with (?=.+ (?:rose|fell) to )/, 'standing'],
  [
    /^Battle recorded(?:: | for (?="))|^Battle corrected and recorded again: /,
    'battle',
  ],
  [/(?<=^Battle [a-z ]+: \d+ pilots?) earned experience(?=,|$)/, 'experience'],
  [/(?<=^Battle recorded: .*, )contract paid /, 'moneyIn'],
  [
    /^(?:Scenario generated for |Battle ready to launch: |Launched mission )/,
    'mission',
  ],
  [/^Jumped to /, 'travel'],
  // People.
  [/^Hired /, 'hired'],
  [/^Removed participant /, 'left'],
  [/(?<=^Everyone earned \d+) experience(?= from the contract )/, 'experience'],
  [/(?<=^(?:Gunnery|Piloting) \d+) training for /, 'experience'],
  [/ earned the (?=.+\.$)/, 'award'],
  [/ is now a veteran and gained /, 'promoted'],
  [/ has retired(?=$|\.)/, 'left'],
  [/ has deserted(?=$|\.)/, 'deserted'],
  [/(?<=^\d+) enemy pilots? taken prisoner$/, 'captured'],
  [
    / is (?:tired and in need of a break|badly fatigued and in need of rest|exhausted and in desperate need of rest|critically fatigued and should be immediately removed from active duty)\.$/,
    'tired',
  ],
  [/ has gone on leave\.$/, 'left'],
  [/ has returned from leave\.$/, 'intact'],
  [/(?: recovered| is no longer fatigued\.)$/, 'healed'],
  [/ was killed in battle$/, 'killed'],
  [/ was wounded in battle(?= \()/, 'wounded'],
  [/ was lost in battle(?=\.)/, 'destroyed'],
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
