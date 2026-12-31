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
  /** The words as stored. Read out, and seen unless `kind` or `shown` is set. */
  readonly text: string;
  readonly kind?: LogKind;
  /** Seen in place of `text`, after the icon when there is one. */
  readonly shown?: string;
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
  [/^Monthly (?:food and housing|food|housing) costs/, 'food'],
  [/^Taxes \(/, 'tax'],
  [/^Loan payment missed: /, 'loan', 'failed'],
  [/^Defaulted on a loan of /, 'loan', 'failed'],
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
  [
    /^(?:Rent for |First (?:month|week)'s rent: |The rental of \d+ repair bays? has ended)/,
    'rent',
  ],
  [/^Profit shares \(/, 'company'],
  // Game master corrections.
  [/^(?:Campaign funds|Funds) (?:corrected|adjusted) by /, 'finances'],
  [/^Campaign time (?:corrected by|advanced) \d/, 'date'],
  [
    /^Repair of .+ (?:completed|added|changed|cancelled) by the GM\.$/,
    'repair',
  ],
  [/ corrected by the GM: /, 'byHand'],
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
  [/^Repairs of .+: \d+ jobs joined into \d+$/, 'repair'],
  [/^Maintenance check of [^:]+: rolled \d/, 'maintenance'],
  [/^Maintenance (?:raised|lowered) the quality of /, 'maintenance'],
  [/^No technician had time to maintain /, 'maintenance'],
  [/^A bad maintenance check damaged /, 'damaged'],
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
  [/ (?:returned to active duty|healed \d+ injur(?:y|ies))\.?$/, 'healed'],
  [/ earned \d+ XP treating the wounded\.$/, 'experience'],
  [/ treated the wounded\.$/, 'medical'],
  [/ has \d+ days? of rest left\.$/, 'wounded'],
  [/ used a point of Edge while treating /, 'medical'],
  [/ has a medical complication\.$/, 'wounded'],
  [/ healed badly and is permanent\./, 'wounded'],
  [/ died of medical complications\.$/, 'killed'],
  [/ came home from captivity\.$/, 'rescued'],
  [/^(?:A ransom of|The enemy asks) [\d,.]+ C-/, 'captured'],
  // Days on the Solo desk.
  [/^Rest for (?:one day|\d+ days)/, 'date'],
  [/^The checks during these days found nothing to report\.$/, 'passed'],
  [
    /^(?:New Year's Day|Commander's Day|Freedom Day|Winter Holiday|Gray Monday[^:]*): /,
    'news',
  ],
  [/ was killed in battle$/, 'killed'],
  [/ was wounded in battle \(/, 'wounded'],
  [/ destroyed$/, 'destroyed'],
];

/** How a contract ended: `words` as stored at the end of its message. */
const verdict = (words: string): RegExp =>
  new RegExp(
    `(?<=^(?:Contract ".*"(?: fulfilled)?|Final payment for contract .+))(?: closed)? \\(${words}\\)(?=$|; paid [\\d,.]+ C-)`,
  );

/** How a battle ended for the company, first in what its message tells. */
const battleResult = (word: string): RegExp =>
  new RegExp(
    `(?<=^Battle (?:recorded|corrected and recorded again)(?: for ".*")?: )${word}, (?=\\d+ pilots?\\b)`,
  );

/**
 * Standard words of the messages, the kind whose icon says them, and a short
 * word to see beside it where the icon alone does not tell what happened.
 * Without a kind it is punctuation the icons around it do not need. Each
 * stands at a fixed place of its message, so a name or a reason never loses a
 * word. No pattern may have a capture group: `WORDS` counts one for each row.
 */
const WORD_KINDS: readonly (readonly [RegExp, LogKind | undefined, string?])[] =
  [
    // Money.
    [/^Spent (?=[\d,.]+ C-)/, 'moneyOut'],
    [/^Received (?=[\d,.]+ C-)/, 'moneyIn'],
    [/(?<=\()balance (?=-?[\d,.]+ C-)/, 'balance'],
    // "Day 3,025" would be read as a date.
    [/^Daily costs: /, 'moneyOut', 'daily costs'],
    [/^Daily (?=(?:salaries|maintenance) for \d)/, 'date', 'Day'],
    [
      /^Monthly (?=(?:salaries for \d|(?:food and housing|food|housing) costs))/,
      'date',
      'Month',
    ],
    [/(?<=^(?:Daily|Monthly) )salaries for (?=\d)/, 'salary'],
    [/(?<=^Daily )maintenance for (?=\d)/, 'maintenance'],
    [
      /(?<=^(?:(?:Daily|Monthly) salaries for |Daily costs: .*\()\d+) personnel(?=$|, )/,
      'person',
    ],
    [
      /(?<=^(?:Daily maintenance for |Daily costs: .*, )\d+) units?(?=\)?$)/,
      'unit',
    ],
    [/(?<=^Daily costs: .* personnel), /, undefined, ''],
    [/(?<=^Daily costs: .*[(,] ?)salaries (?=\d)/, 'salary'],
    [/(?<=^Daily costs: .*[(,] ?)maintenance (?=\d)/, 'maintenance'],
    [/(?<=^Daily costs: .*[(,] ?)loans (?=\d)/, 'loan'],
    [/(?<=^Daily costs: .*[(,] ?)other bills (?=\d)/, 'finances', 'other'],
    [
      /(?<=^Daily costs: .* C-bills), (?=(?:maintenance|loans|other bills) \d)/,
      undefined,
      ' ',
    ],
    [/^Monthly payment (?=\d+ for contract )/, 'date', 'Month'],
    [/(?<=^Monthly payment \d+) for contract /, 'contract'],
    [/^Monthly (?=overhead \()/, 'date', 'Month ·'],
    [/(?<=^Monthly )overhead (?=\()/, 'overhead'],
    [/(?<=^Monthly )(?:food and housing|food|housing) costs(?:: )?/, 'food'],
    [/^Taxes (?=\()/, 'tax'],
    [/^Travel fees: /, 'travel'],
    [/^Loan payment missed: /, 'loan'],
    [/^Defaulted on a loan of (?=\d)/, 'loan', 'defaulted:'],
    [/(?<=^Loan payment missed: .+) for the loan of /, undefined, ' of loan '],
    [/^Loan (?:re)?payment(?::? |$)/, 'loan'],
    [/^Loan disbursement: /, 'loan', 'Loan received'],
    [/^Paid (?=[\d,.]+ C-bills to .+ on leaving$)/, 'moneyOut'],
    [
      /(?<= has (?:deserted|retired))\. Paid (?=[\d,.]+ C-bills on leaving\.$)/,
      'moneyOut',
    ],
    [
      /(?<= has (?:deserted|retired)\. Paid [\d,.]+ C-bills on leaving)\.$/,
      undefined,
      '',
    ],
    [/^Retirement payout for /, 'left', 'retirement'],
    [/^Ransom (?:paid )?for /, 'captured'],
    [/^Bonus on (?=contract )/, 'moneyIn', 'bonus'],
    [/^Pay held back on (?=contract )/, 'moneyOut', 'held back'],
    [/^Final payment for (?=contract )/, 'moneyIn', 'final payment'],
    [
      /(?<=^(?:Bonus on|Pay held back on|Final payment for) )contract /,
      'contract',
    ],
    [/^Battle loss compensation for /, 'battle', 'loss of'],
    [/^First month's rent: /, 'rent', 'first month ·'],
    [/^First week's rent: /, 'rent', 'first week ·'],
    [/^Rent for /, 'rent'],
    [/^Profit shares (?=\()/, 'company', 'profit shares'],
    // Game master corrections.
    [/^(?:Campaign funds|Funds) (?=(?:corrected|adjusted) by )/, 'finances'],
    [/(?<=^(?:Campaign funds|Funds) )(?:corrected|adjusted) by /, 'byHand'],
    [/^Campaign time (?=(?:corrected by|advanced) \d)/, 'date'],
    [/(?<=^Campaign time )corrected by (?=\d)/, 'byHand'],
    [
      /(?<=^Campaign time corrected by \d+ days?), with a journey to /,
      'travel',
    ],
    [
      /(?<=^(?:(?:Campaign funds|Funds) (?:corrected|adjusted) by [-+\d,.]+ C-bills|Campaign time corrected by \d+ days?.*))\.$/,
      undefined,
      '',
    ],
    [/(?<=^Campaign time .*\. )Campaign location changed (?=from )/, 'travel'],
    [
      /^Repair of (?=.+ (?:completed|added|changed|cancelled) by the GM\.$)/,
      'repair',
    ],
    [/(?<=^Repair of .+) cancelled(?= by the GM\.$)/, 'cancelled', 'cancelled'],
    [/ corrected by the GM: /, 'byHand', 'corrected by the GM:'],
    [
      /(?<= corrected by the GM: (?:.*; )?)set ready(?=[;.])/,
      'passed',
      'ready',
    ],
    [/(?<= )set ready(?= by the GM\.$)/, 'passed', 'ready'],
    [
      /(?<=^(?:Salvage allocation .*|(?:A repair|A unit|An entry of the stores|The salvage of a battle) was)) corrected(?= by the GM\.$)/,
      'byHand',
      'corrected',
    ],
    [
      /(?<=(?:completed|added|changed|cancelled|set ready|corrected) by the GM)\.$/,
      undefined,
      '',
    ],
    [/^GM reversal of: /, 'undone'],
    // Units, stores and parts.
    [/^Sold /, 'sold'],
    [/^(?:Bought|Purchased) /, 'bought'],
    [
      /(?<=^(?:Bought .*|Acquisition successful: .+ \(\d+x\))), arrives (?=\d)/,
      'travel',
    ],
    [/^Acquisition (?:successful|failed): (?=.+ \(\d+x\))/, 'bought'],
    [/^Searched for (?=.+ \(\d+x\))/, 'search'],
    [/^(?:Delivery arrived|Delivered): /, 'delivered'],
    [/^Swindled: /, 'warning'],
    [/^Ordered /, 'ordered'],
    [/^Cancelled /, 'cancelled', 'cancelled'],
    [/^Restocked /, 'restocked'],
    [/^Could not restock /, 'warning', 'not restocked:'],
    [/^Repair (?:completed|blocked) for /, 'repair'],
    [/^Repairs of (?=.+: \d+ jobs joined into \d+$)/, 'repair'],
    [/^Maintenance check of (?=[^:]+: rolled \d)/, 'maintenance'],
    [/(?<=^Maintenance check of [^:]+): rolled (?=\d)/, 'roll'],
    [/(?<=^Maintenance check of [^:]+: rolled \d+), needed (?=\d)/, 'target'],
    [/(?<=^Maintenance check of .*\))\. Failed; (?=quality )/, 'failed'],
    [/(?<=^Maintenance check of .*\))\. Passed; (?=quality )/, 'passed'],
    [
      /(?<=^Maintenance check of .*\)\. (?:Failed|Passed); quality .*)\.$/,
      undefined,
      '',
    ],
    [
      /(?<=^Maintenance check of .*; quality) rose from (?=[A-F] to )/,
      'better',
    ],
    [/(?<=^Maintenance check of .*; quality) fell from (?=[A-F] to )/, 'worse'],
    [/^Maintenance (?:raised|lowered) the quality of /, 'maintenance'],
    [
      /(?<=^Maintenance raised the quality of .+) from (?=[A-F] to [A-F]\.$)/,
      'better',
      'quality',
    ],
    [
      /(?<=^Maintenance lowered the quality of .+) from (?=[A-F] to [A-F]\.$)/,
      'worse',
      'quality',
    ],
    [
      /(?<=^Maintenance (?:check of .*; quality (?:rose|fell)|(?:raised|lowered) the quality of .+) from [A-F]|^No technician had time to maintain .+\. Maintenance (?:raised|lowered) the quality of .+ from [A-F]) to (?=[A-F]\.)/,
      undefined,
      ' →',
    ],
    [
      /(?<=^Maintenance (?:raised|lowered) the quality of .+ to [A-F])\.$/,
      undefined,
      '',
    ],
    [/^No technician had time to maintain /, 'maintenance'],
    [
      // What came of it can follow in the same line; a name can hold a period.
      /(?<=^No technician had time to maintain (?:(?!\. (?:Maintenance (?:raised|lowered)|A bad maintenance check) ).)+)\.(?=$| (?:Maintenance (?:raised|lowered)|A bad maintenance check) )/,
      'failed',
      'no technician time',
    ],
    [
      /(?<=^No technician had time to maintain .+\.) Maintenance raised the quality of .+ from (?=[A-F] to [A-F]\.)/,
      'better',
      'quality',
    ],
    [
      /(?<=^No technician had time to maintain .+\.) Maintenance lowered the quality of .+ from (?=[A-F] to [A-F]\.)/,
      'worse',
      'quality',
    ],
    [
      /(?<=^No technician had time to maintain .+\.) A bad maintenance check damaged .+: /,
      'damaged',
      'bad maintenance ·',
    ],
    [/^A bad maintenance check damaged /, 'damaged', 'bad maintenance ·'],
    [/^Refit to /, 'refit'],
    [/(?<=^Refit to .*) completed(?= \(|$)/, 'refit'],
    [/^The refit to (?=.+ failed its technician's roll )/, 'refit'],
    [/^Salvage allocation (?=.* corrected by the GM\.$)/, 'salvage'],
    [/^Salvage divided: /, 'salvage'],
    [/(?<=^Salvage divided: \d+) for the company, /, 'company', 'company'],
    [
      /(?<=^Salvage divided: .*, \d+) for the employer$/,
      'employer',
      'employer',
    ],
    // Contracts and battles.
    [/^Accepted contract /, 'contract', 'accepted'],
    [/^Contract (?!market)/, 'contract'],
    [/(?<=^Contract ".*") final payment: /, 'moneyIn', 'final payment'],
    [/(?<=^Contract ".*") expired$/, 'timeUp'],
    [
      /(?<=^Contract ".*") fulfilled(?= \((?:Success|Partial Success|Failed|Breach)\)$)/,
      'objective',
    ],
    [verdict('Success'), 'passed'],
    [verdict('Partial Success'), 'passed', 'partial'],
    [verdict('Failed'), 'failed'],
    [verdict('Breach'), 'failed', 'breach'],
    [
      /(?<=^Contract ".*" closed \([A-Za-z ]+\)); paid (?=[\d,.]+ C-)/,
      'moneyIn',
    ],
    [/(?<=^Contract ".*") completed$/, 'passed'],
    [/(?<=^Contract ".*"): enemy morale (?=.+ to )/, 'morale', 'enemy morale'],
    [/^Standing with (?=.+ (?:rose|fell) to )/, 'standing'],
    [/^Battle recorded(?:: | for (?="))/, 'battle'],
    [
      /^Battle corrected and recorded again(?:: | for (?="))/,
      'battle',
      'corrected',
    ],
    [battleResult('victory'), 'victory'],
    [battleResult('defeat'), 'defeat'],
    [battleResult('draw'), 'draw'],
    [
      /(?<=^Battle [a-z ]+(?:".*")?: (?:[a-z]+, )?\d+ pilots?) earned experience(?=,|$)/,
      'experience',
    ],
    [
      /(?<=^Battle [a-z ]+(?:".*")?: .* earned experience), contract paid /,
      'moneyIn',
    ],
    [/^Scenario generated for /, 'mission', 'new scenario:'],
    [/^Battle ready to launch: /, 'mission', 'ready to launch:'],
    [/^Launched mission /, 'mission', 'launched'],
    [/^Jumped to /, 'travel'],
    // People.
    [/^Hired /, 'hired', 'hired'],
    [/^Removed participant /, 'left', 'removed'],
    [
      /(?<=^Everyone earned \d+) experience(?= from the contract )/,
      'experience',
      'XP',
    ],
    [
      /(?<=^(?:Gunnery|Piloting) \d+) training for /,
      'experience',
      'training ·',
    ],
    [/ earned the (?=.+\.$)/, 'award', '·'],
    [/(?<= earned the .+)\.$/, undefined, ''],
    [/ is now a veteran and gained /, 'promoted', 'veteran ·'],
    [/(?<= is now a veteran and gained .+)\.$/, undefined, ''],
    [/ has retired(?=$|\.)/, 'left', 'retired'],
    [/ has deserted(?=$|\.)/, 'deserted', 'deserted'],
    [/(?<=^\d+) enemy pilot taken prisoner$/, 'captured', 'enemy pilot'],
    [/(?<=^\d+) enemy pilots taken prisoner$/, 'captured', 'enemy pilots'],
    [/ is tired and in need of a break\.$/, 'tired', 'tired'],
    [/ is badly fatigued and in need of rest\.$/, 'tired', 'badly fatigued'],
    [/ is exhausted and in desperate need of rest\.$/, 'tired', 'exhausted'],
    [
      / is critically fatigued and should be immediately removed from active duty\.$/,
      'tired',
      'critically fatigued',
    ],
    [/ has gone on leave\.$/, 'left', 'on leave'],
    [/ has returned from leave\.$/, 'intact', 'back from leave'],
    [/ recovered$/, 'healed', 'recovered'],
    [/ is no longer fatigued\.$/, 'healed', 'rested'],
    [/ returned to active duty\.?$/, 'healed', 'back on duty'],
    [/ healed (?=\d+ injur(?:y|ies)\.?$)/, 'healed'],
    [
      /(?<= earned \d+) XP treating the wounded\.$/,
      'experience',
      'XP as doctor',
    ],
    [/ earned (?=\d+ XP treating the wounded\.$)/, undefined, ' '],
    [/ treated the wounded\.$/, 'medical', 'treated the wounded'],
    [/ has (?=\d+ days? of rest left\.$)/, 'wounded'],
    [/ came home from captivity\.$/, 'rescued', 'home'],
    // The number of days follows the order.
    [/(?<=^Rest) for (?:one day|\d+ days)(?=$| · \d)/, undefined, ''],
    [
      /^The checks during these days found nothing to report\.$/,
      'passed',
      'Nothing to report',
    ],
    [/ was killed in battle$/, 'killed'],
    [/ was wounded in battle(?= \()/, 'wounded', 'wounded'],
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
    const [, kind, shown] = WORD_KINDS[which];
    parts.push({ text: match[0], kind, shown });
    cursor = match.index + match[0].length;
  }
  if (cursor < message.length) parts.push({ text: message.slice(cursor) });
  return withoutOpeningBrackets(parts);
}

/** Brackets need words before them; after an icon only what is in them shows. */
function withoutOpeningBrackets(parts: ICampaignLogPart[]): ICampaignLogPart[] {
  const at = parts.findIndex(({ kind }) => !kind);
  const inside = at > 0 && /^\(([^()]*)\)(.*)$/.exec(parts[at].text);
  if (!inside) return parts;
  return [
    ...parts.slice(0, at),
    { text: '(', shown: '' },
    { text: inside[1] },
    { text: ')', shown: '' },
    ...(inside[2] ? [{ text: inside[2] }] : []),
    ...parts.slice(at + 1),
  ];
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
