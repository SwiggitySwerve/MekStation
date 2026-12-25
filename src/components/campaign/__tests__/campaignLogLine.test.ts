import { campaignLogLine } from '../campaignLogLine';

describe('campaignLogLine', () => {
  // Each word an icon says is written as <kind>.
  it.each([
    [
      'personnel',
      'Ari Voss was killed in battle',
      'killed',
      'Ari Voss<killed>',
    ],
    [
      'personnel',
      'Ari Voss was wounded in battle (2/6)',
      'wounded',
      'Ari Voss<wounded> (2/6)',
    ],
    [
      'finances',
      'Spent 4,000 C-bills — fuel (balance 9 C-bills)',
      'moneyOut',
      '<moneyOut>4,000 C-bills — fuel (<balance>9 C-bills)',
    ],
    [
      'finances',
      'Received 10 C-bills — advance',
      'moneyIn',
      '<moneyIn>10 C-bills — advance',
    ],
    [
      'finances',
      'Daily costs: 5,400 C-bills',
      'moneyOut',
      '<date>5,400 C-bills',
    ],
    [
      'finances',
      'Travel fees: 5.00 C-bills',
      'moneyOut',
      '<travel>5.00 C-bills',
    ],
    [
      'finances',
      'Loan payment (1.00 C-bills principal)',
      'moneyOut',
      '<loan>(1.00 C-bills principal)',
    ],
    [
      'finances',
      'Contract "Garrison" final payment: 9 C-bills',
      'moneyIn',
      '<contract>"Garrison"<moneyIn> 9 C-bills',
    ],
    [
      'finances',
      'Final payment for contract Garrison (success)',
      'moneyIn',
      '<contract>Garrison (success)',
    ],
    [
      'finances',
      'Contract "Garrison" expired',
      'contract',
      '<contract>"Garrison"<timeUp>',
    ],
    [
      'technical',
      'Refit to Atlas AS7-K completed (Class C)',
      'refit',
      '<refit>Atlas AS7-K<refit> (Class C)',
    ],
    [
      'personnel',
      'Hired Rook for 9 C-bills',
      'hired',
      '<hired>Rook for 9 C-bills',
    ],
    ['medical', 'Alex Mercer recovered', 'healed', 'Alex Mercer<healed>'],
    [
      'battle',
      'Locust LCT-1V destroyed',
      'destroyed',
      'Locust LCT-1V<destroyed>',
    ],
    ['acquisitions', 'Sold Stinger', 'sold', '<sold>Stinger'],
    [
      'acquisitions',
      'Received 604,960 C-bills for the wreck of Stinger',
      'moneyIn',
      '<moneyIn>604,960 C-bills for the wreck of Stinger',
    ],
    [
      'acquisitions',
      'Kept the wreck of Stinger instead of 604,960 C-bills',
      'salvage',
      'Kept the wreck of Stinger instead of 604,960 C-bills',
    ],
    [
      'battle',
      'Stinger was lost in battle. The employer offers 604,960 C-bills for the wreck, 40% of its price.',
      'destroyed',
      'Stinger<destroyed>. The employer offers 604,960 C-bills for the wreck, 40% of its price.',
    ],
    [
      'personnel',
      'Rook was promoted to Sergeant',
      'promoted',
      'Rook was promoted to Sergeant',
    ],
    [
      'finances',
      'Daily salaries for 5 personnel',
      'moneyOut',
      '<date><salary> for 5<person>',
    ],
    [
      'finances',
      'Monthly salaries for 5 personnel',
      'moneyOut',
      'Monthly <salary> for 5<person>',
    ],
    [
      'finances',
      'Daily maintenance for 3 units',
      'moneyOut',
      '<date><maintenance> for 3<unit>',
    ],
    [
      'technical',
      'Salvage allocation match-1 corrected by the GM.',
      'salvage',
      '<salvage>match-1<byHand> by the GM.',
    ],
    // The same words inside a name or a reason stay text.
    [
      'battle',
      'Spent the night under fire',
      'battle',
      'Spent the night under fire',
    ],
    [
      'finances',
      'Spent 5 C-bills — refund, loan expired',
      'moneyOut',
      '<moneyOut>5 C-bills — refund, loan expired',
    ],
  ] as const)('%s: %s', (category, message, kind, shown) => {
    const line = campaignLogLine(category, message);
    expect(line.kind).toBe(kind);
    expect(
      line.parts
        .map((part) => (part.kind ? `<${part.kind}>` : part.text))
        .join(''),
    ).toBe(shown);
    // Nothing is lost for a screen reader or a search.
    expect(line.parts.map(({ text }) => text).join('')).toBe(message);
  });

  // One message for each further row of the table. The names hold standard
  // words, which stay text.
  it.each([
    [
      'Monthly payment 2 for contract Salvage Rent',
      'moneyIn',
      '<moneyIn>2 for contract Salvage Rent',
    ],
    ['Monthly overhead (5% of salary)', 'overhead', '<overhead>(5% of salary)'],
    ['Monthly food and housing costs', 'food', 'Monthly <food>'],
    [
      'Contract market refreshed with 5 contracts',
      'contract',
      'Contract market refreshed with 5 contracts',
    ],
    ['Taxes (10% on profits)', 'tax', '<tax>(10% on profits)'],
    ['Loan disbursement: 9 C-bills', 'moneyIn', '<moneyIn>9 C-bills'],
    [
      'Acquisition successful: Rent Hired (2x)',
      'bought',
      '<bought>Rent Hired (2x)',
    ],
    ['Searched for Salvage Arm (1x)', 'search', '<search>Salvage Arm (1x)'],
    ['Delivery arrived: Jumped (1x)', 'delivered', '<delivered>Jumped (1x)'],
    [
      'Maintenance check of Passed Out: rolled 5, needed 7 (tech +0). Failed; quality stays C.',
      'maintenance',
      '<maintenance>Passed Out: <roll>5, <target>7 (tech +0). <failed>; quality stays C.',
    ],
    [
      'Contract "Paid Rent" fulfilled (Partial Success)',
      'contract',
      '<contract>"Paid Rent"<objective> (Partial Success)',
    ],
    [
      'Contract "Closed" closed (Success); paid 9 C-bills',
      'contract',
      '<contract>"Closed" closed (Success); <moneyIn>9 C-bills',
    ],
    [
      'Contract "Completed" completed',
      'contract',
      '<contract>"Completed"<passed>',
    ],
    [
      'Contract "Morale": enemy morale Stalemate to Routed',
      'contract',
      '<contract>"Morale": <morale>Stalemate to Routed',
    ],
    [
      'Standing with Rose Fell rose to 1.0 (Ally)',
      'standing',
      '<standing>Rose Fell rose to 1.0 (Ally)',
    ],
    [
      'Battle recorded: 2 pilots earned experience, contract paid 9 C-bills',
      'battle',
      '<battle>2 pilots<experience>, <moneyIn>9 C-bills',
    ],
    [
      'Battle recorded for "Hired Guns": 2 pilots, 1 unit',
      'battle',
      '<battle>"Hired Guns": 2 pilots, 1 unit',
    ],
    ['Launched mission Sold Out', 'mission', '<mission>Sold Out'],
    [
      'Salvage divided: 2 for the company, 1 for the employer',
      'salvage',
      '<salvage>2<company>, 1<employer>',
    ],
    ['Rex Rent is tired and in need of a break.', 'tired', 'Rex Rent<tired>'],
    ['Rex Rent has gone on leave.', 'left', 'Rex Rent<left>'],
    ['Rex Rent has returned from leave.', 'intact', 'Rex Rent<intact>'],
    ['Rex Rent is no longer fatigued.', 'healed', 'Rex Rent<healed>'],
    ['Delivered: Sold Out', 'delivered', '<delivered>Sold Out'],
    [
      'Bought Atlas, arrives 3025-02-03',
      'bought',
      '<bought>Atlas<travel>3025-02-03',
    ],
    [
      'Swindled: Atlas, no unit delivered',
      'warning',
      '<warning>Atlas, no unit delivered',
    ],
    ['Ordered 2 Rent', 'ordered', '<ordered>2 Rent'],
    ['Cancelled 2 Rent', 'cancelled', '<cancelled>2 Rent'],
    ['Restocked 2 Rent', 'restocked', '<restocked>2 Rent'],
    [
      'Could not restock 2 Rent. No money.',
      'warning',
      '<warning>2 Rent. No money.',
    ],
    [
      'Paid 9 C-bills to Rex Rent on leaving',
      'moneyOut',
      '<moneyOut>9 C-bills to Rex Rent on leaving',
    ],
    ['Retirement payout for Rex Rent', 'moneyOut', '<moneyOut>Rex Rent'],
    ['Rex Retired has retired', 'left', 'Rex Retired<left>'],
    [
      'Rex Rent has deserted. Paid 9 C-bills on leaving.',
      'deserted',
      'Rex Rent<deserted>. <moneyOut>9 C-bills on leaving.',
    ],
    ['1 enemy pilot taken prisoner', 'captured', '1<captured>'],
    ['Ransom for 2 prisoners', 'moneyIn', '<moneyIn>2 prisoners'],
    [
      'Ransom paid for 2 of your people',
      'moneyOut',
      '<moneyOut>2 of your people',
    ],
    [
      'Rex Rent earned the Medal of Valor.',
      'award',
      'Rex Rent<award>Medal of Valor.',
    ],
    [
      'Everyone earned 2 experience from the contract Sold.',
      'experience',
      'Everyone earned 2<experience> from the contract Sold.',
    ],
    [
      'Rex Rent is now a veteran and gained Sniper.',
      'promoted',
      'Rex Rent<promoted>Sniper.',
    ],
    ['Rent for 2 × Hospital Bed', 'rent', '<rent>2 × Hospital Bed'],
    ["First month's rent: 2 × Kitchen", 'rent', '<rent>2 × Kitchen'],
    [
      'Profit shares (30%): Final payment for contract Sold',
      'company',
      '<company>(30%): Final payment for contract Sold',
    ],
    ['Bonus on contract Sold', 'moneyIn', '<moneyIn>contract Sold'],
    ['Pay held back on contract Sold', 'moneyOut', '<moneyOut>contract Sold'],
    ['Battle loss compensation for Sold Out', 'moneyIn', '<moneyIn>Sold Out'],
    [
      "The refit to Rent failed its technician's roll (4, needed 6) and starts over.",
      'refit',
      "<refit>Rent failed its technician's roll (4, needed 6) and starts over.",
    ],
    [
      'Gunnery 3 training for Rex Rent',
      'experience',
      'Gunnery 3<experience>Rex Rent',
    ],
    [
      'Funds corrected by +2,500 C-bills.',
      'finances',
      '<finances><byHand>by +2,500 C-bills.',
    ],
    [
      'Campaign funds adjusted by 9 C-bills.',
      'finances',
      '<finances><byHand>by 9 C-bills.',
    ],
    [
      'Campaign time corrected by 2 days, with a journey to Rent.',
      'date',
      '<date><byHand>by 2 days<travel>Rent.',
    ],
    [
      'Campaign time advanced 1 day from 3025-01-01 to 3025-01-02. Campaign location changed from terra to sold.',
      'date',
      '<date>advanced 1 day from 3025-01-01 to 3025-01-02. <travel>from terra to sold.',
    ],
    [
      'Repair of Sold Out completed by the GM.',
      'repair',
      '<repair>Sold Out completed by the GM.',
    ],
    ['Rex Rent set ready by the GM.', 'passed', 'Rex Rent <passed> by the GM.'],
    [
      'A unit was corrected by the GM.',
      'byHand',
      'A unit was<byHand> by the GM.',
    ],
    ['GM reversal of: Sold Rent', 'undone', '<undone>Sold Rent'],
  ] as const)('%s', (message, kind, shown) => {
    const line = campaignLogLine('technical', message);
    expect(line.kind).toBe(kind);
    expect(
      line.parts
        .map((part) => (part.kind ? `<${part.kind}>` : part.text))
        .join(''),
    ).toBe(shown);
    expect(line.parts.map(({ text }) => text).join('')).toBe(message);
  });

  it('says how work on a unit went', () => {
    expect(
      campaignLogLine('technical', 'Repair completed for Atlas').outcome,
    ).toBe('done');
    expect(
      campaignLogLine('technical', 'Repair blocked for Atlas: missing parts')
        .outcome,
    ).toBe('failed');
    expect(
      campaignLogLine('technical', 'Refit to Atlas AS7-K completed (Class C)')
        .outcome,
    ).toBe('done');
  });
});
