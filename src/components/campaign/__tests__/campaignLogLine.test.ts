import { campaignLogLine, type ICampaignLogPart } from '../campaignLogLine';

/** An icon as <kind>, a word seen beside it as <kind word>, and punctuation
 * that is only read out as nothing. */
const written = ({ text, kind, shown }: ICampaignLogPart): string =>
  kind ? `<${kind}${shown ? ` ${shown}` : ''}>` : (shown ?? text);

describe('campaignLogLine', () => {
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
      'Ari Voss<wounded wounded> (2/6)',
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
      '<moneyOut daily costs>5,400 C-bills',
    ],
    [
      'finances',
      'Daily costs: 9 C-bills (salaries 3 C-bills, maintenance 2 C-bills, loans 3 C-bills, other bills 1 C-bills)',
      'moneyOut',
      '<moneyOut daily costs>9 C-bills (<salary>3 C-bills <maintenance>2 C-bills <loan>3 C-bills <finances other>1 C-bills)',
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
      '<loan>1.00 C-bills principal',
    ],
    [
      'finances',
      'Loan payment missed: 11,000 C-bills for the loan of 1,000,000 C-bills',
      'loan',
      '<loan>11,000 C-bills of loan 1,000,000 C-bills',
    ],
    [
      'finances',
      'Defaulted on a loan of 1,000 C-bills: handed over Stinger',
      'loan',
      '<loan defaulted:>1,000 C-bills: handed over Stinger',
    ],
    [
      'finances',
      'Contract "Garrison" final payment: 9 C-bills',
      'moneyIn',
      '<contract>"Garrison"<moneyIn final payment>9 C-bills',
    ],
    [
      'finances',
      'Final payment for contract Garrison (Success)',
      'moneyIn',
      '<moneyIn final payment><contract>Garrison<passed>',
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
      '<hired hired>Rook for 9 C-bills',
    ],
    [
      'medical',
      'Alex Mercer recovered',
      'healed',
      'Alex Mercer<healed recovered>',
    ],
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
      '<date Day><salary>5<person>',
    ],
    [
      'finances',
      'Monthly salaries for 5 personnel',
      'moneyOut',
      '<date Month><salary>5<person>',
    ],
    [
      'finances',
      'Daily maintenance for 3 units',
      'moneyOut',
      '<date Day><maintenance>3<unit>',
    ],
    [
      'technical',
      'Salvage allocation match-1 corrected by the GM.',
      'salvage',
      '<salvage>match-1<byHand corrected> by the GM',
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
    expect(line.parts.map(written).join('')).toBe(shown);
    // Nothing is lost for a screen reader or a search.
    expect(line.parts.map(({ text }) => text).join('')).toBe(message);
  });

  // One message for each further row of the table. The names hold standard
  // words, which stay text.
  it.each([
    [
      'Monthly payment 2 for contract Salvage Rent',
      'moneyIn',
      '<date Month>2<contract>Salvage Rent',
    ],
    [
      'Monthly overhead (5% of salary)',
      'overhead',
      '<date Month ·><overhead>5% of salary',
    ],
    ['Monthly food and housing costs', 'food', '<date Month><food>'],
    [
      'Contract market refreshed with 5 contracts',
      'contract',
      'Contract market refreshed with 5 contracts',
    ],
    ['Taxes (10% on profits)', 'tax', '<tax>10% on profits'],
    ['Monthly food costs: 9 C-bills', 'food', '<date Month><food>9 C-bills'],
    [
      'Monthly overhead (5% of salary): 9 C-bills',
      'overhead',
      '<date Month ·><overhead>5% of salary: 9 C-bills',
    ],
    [
      'Loan disbursement: 9 C-bills',
      'moneyIn',
      '<loan Loan received>9 C-bills',
    ],
    [
      'Acquisition successful: Rent Hired (2x)',
      'bought',
      '<bought>Rent Hired (2x)',
    ],
    [
      'Acquisition successful: Laser (2x), arrives 3025-04-01. Ann rolled 8, needed 5.',
      'bought',
      '<bought>Laser (2x)<travel>3025-04-01. Ann rolled 8, needed 5.',
    ],
    ['Searched for Salvage Arm (1x)', 'search', '<search>Salvage Arm (1x)'],
    ['Delivery arrived: Jumped (1x)', 'delivered', '<delivered>Jumped (1x)'],
    [
      'Maintenance check of Passed Out: rolled 5, needed 7 (tech +0). Failed; quality stays C.',
      'maintenance',
      '<maintenance>Passed Out<roll>5<target>7 (tech +0)<failed>quality stays C',
    ],
    [
      'Contract "Paid Rent" fulfilled (Partial Success)',
      'contract',
      '<contract>"Paid Rent"<objective><passed partial>',
    ],
    [
      'Contract "Closed" closed (Success); paid 9 C-bills',
      'contract',
      '<contract>"Closed"<passed><moneyIn>9 C-bills',
    ],
    [
      'Contract "Failed (Success)" closed (Failed); paid 9 C-bills',
      'contract',
      '<contract>"Failed (Success)"<failed><moneyIn>9 C-bills',
    ],
    [
      'Contract "Breach" closed (Breach); paid 9 C-bills',
      'contract',
      '<contract>"Breach"<failed breach><moneyIn>9 C-bills',
    ],
    [
      'Final payment for contract Closed (Failed) (Partial Success)',
      'moneyIn',
      '<moneyIn final payment><contract>Closed (Failed)<passed partial>',
    ],
    [
      'Contract "Completed" completed',
      'contract',
      '<contract>"Completed"<passed>',
    ],
    [
      'Contract "Morale": enemy morale Stalemate to Routed',
      'contract',
      '<contract>"Morale"<morale enemy morale>Stalemate to Routed',
    ],
    [
      'Standing with Rose Fell rose to 1.0 (Ally)',
      'standing',
      '<standing>Rose Fell rose to 1.0 (Ally)',
    ],
    [
      'Battle recorded: 2 pilots earned experience, contract paid 9 C-bills',
      'battle',
      '<battle>2 pilots<experience><moneyIn>9 C-bills',
    ],
    [
      'Battle recorded for "Hired Guns": 2 pilots, 1 unit',
      'battle',
      '<battle>"Hired Guns": 2 pilots, 1 unit',
    ],
    [
      'Battle recorded: victory, 4 pilots earned experience, contract paid 9 C-bills',
      'battle',
      '<battle><victory>4 pilots<experience><moneyIn>9 C-bills',
    ],
    [
      'Battle corrected and recorded again: draw, 1 pilot earned experience',
      'battle',
      '<battle corrected><draw>1 pilot<experience>',
    ],
    [
      'Battle recorded for "Victory, 2 pilots": defeat, 2 pilots, 1 unit',
      'battle',
      '<battle>"Victory, 2 pilots": <defeat>2 pilots, 1 unit',
    ],
    [
      'Battle recorded for "Hired Guns": victory, 2 pilots earned experience, contract paid 9 C-bills',
      'battle',
      '<battle>"Hired Guns": <victory>2 pilots<experience><moneyIn>9 C-bills',
    ],
    [
      'Battle corrected and recorded again for "Hired Guns": draw, 1 pilot earned experience',
      'battle',
      '<battle corrected>"Hired Guns": <draw>1 pilot<experience>',
    ],
    ['Launched mission Sold Out', 'mission', '<mission launched>Sold Out'],
    [
      'Salvage divided: 2 for the company, 1 for the employer',
      'salvage',
      '<salvage>2<company company>1<employer employer>',
    ],
    [
      'Rex Rent is tired and in need of a break.',
      'tired',
      'Rex Rent<tired tired>',
    ],
    ['Rex Rent has gone on leave.', 'left', 'Rex Rent<left on leave>'],
    [
      'Rex Rent has returned from leave.',
      'intact',
      'Rex Rent<intact back from leave>',
    ],
    ['Rex Rent is no longer fatigued.', 'healed', 'Rex Rent<healed rested>'],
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
    ['Cancelled 2 Rent', 'cancelled', '<cancelled cancelled>2 Rent'],
    ['Restocked 2 Rent', 'restocked', '<restocked>2 Rent'],
    [
      'Could not restock 2 Rent. No money.',
      'warning',
      '<warning not restocked:>2 Rent. No money.',
    ],
    [
      'Paid 9 C-bills to Rex Rent on leaving',
      'moneyOut',
      '<moneyOut>9 C-bills to Rex Rent on leaving',
    ],
    ['Retirement payout for Rex Rent', 'moneyOut', '<left retirement>Rex Rent'],
    ['Rex Retired has retired', 'left', 'Rex Retired<left retired>'],
    [
      'Rex Rent has deserted. Paid 9 C-bills on leaving.',
      'deserted',
      'Rex Rent<deserted deserted><moneyOut>9 C-bills on leaving',
    ],
    ['1 enemy pilot taken prisoner', 'captured', '1<captured enemy pilot>'],
    ['Ransom for 2 prisoners', 'moneyIn', '<captured>2 prisoners'],
    [
      'Ransom paid for 2 of your people',
      'moneyOut',
      '<captured>2 of your people',
    ],
    [
      'Rex Rent earned the Medal of Valor.',
      'award',
      'Rex Rent<award ·>Medal of Valor',
    ],
    [
      'Everyone earned 2 experience from the contract Sold.',
      'experience',
      'Everyone earned 2<experience XP> from the contract Sold.',
    ],
    [
      'Rex Rent is now a veteran and gained Sniper.',
      'promoted',
      'Rex Rent<promoted veteran ·>Sniper',
    ],
    ['Rent for 2 × Hospital Bed', 'rent', '<rent>2 × Hospital Bed'],
    [
      "First month's rent: 2 × Kitchen",
      'rent',
      '<rent first month ·>2 × Kitchen',
    ],
    [
      "First week's rent: 2 repair bays",
      'rent',
      '<rent first week ·>2 repair bays',
    ],
    [
      'The rental of 2 repair bays has ended.',
      'rent',
      'The rental of 2 repair bays has ended.',
    ],
    [
      'Profit shares (30%): Final payment for contract Sold',
      'company',
      '<company profit shares>30%: Final payment for contract Sold',
    ],
    ['Bonus on contract Sold', 'moneyIn', '<moneyIn bonus><contract>Sold'],
    [
      'Pay held back on contract Sold',
      'moneyOut',
      '<moneyOut held back><contract>Sold',
    ],
    [
      'Battle loss compensation for Sold Out',
      'moneyIn',
      '<battle loss of>Sold Out',
    ],
    [
      "The refit to Rent failed its technician's roll (4, needed 6) and starts over.",
      'refit',
      "<refit>Rent failed its technician's roll (4, needed 6) and starts over.",
    ],
    [
      'Gunnery 3 training for Rex Rent',
      'experience',
      'Gunnery 3<experience training ·>Rex Rent',
    ],
    [
      'Funds corrected by +2,500 C-bills.',
      'finances',
      '<finances><byHand>+2,500 C-bills',
    ],
    [
      'Campaign funds adjusted by 9 C-bills.',
      'finances',
      '<finances><byHand>9 C-bills',
    ],
    [
      'Campaign time corrected by 2 days, with a journey to Rent.',
      'date',
      '<date><byHand>2 days<travel>Rent',
    ],
    [
      'Campaign time advanced 1 day from 3025-01-01 to 3025-01-02. Campaign location changed from terra to sold.',
      'date',
      '<date>advanced 1 day from 3025-01-01 to 3025-01-02. <travel>from terra to sold.',
    ],
    [
      'Repair of Sold Out completed by the GM.',
      'repair',
      '<repair>Sold Out completed by the GM',
    ],
    [
      'Rex Rent set ready by the GM.',
      'passed',
      'Rex Rent <passed ready> by the GM',
    ],
    [
      'A unit was corrected by the GM.',
      'byHand',
      'A unit was<byHand corrected> by the GM',
    ],
    [
      'Repair of Rex Rent - Armor - Left Arm cancelled by the GM.',
      'repair',
      '<repair>Rex Rent - Armor - Left Arm<cancelled cancelled> by the GM',
    ],
    [
      'Repair of Rex Rent - Armor - Left Arm added by the GM.',
      'repair',
      '<repair>Rex Rent - Armor - Left Arm added by the GM',
    ],
    [
      'Rex Rent corrected by the GM: set ready; Head Armor 9 to 0.',
      'byHand',
      'Rex Rent<byHand corrected by the GM:><passed ready>; Head Armor 9 to 0.',
    ],
    ['GM reversal of: Sold Rent', 'undone', '<undone>Sold Rent'],
    // What the days of a Solo order bring.
    [
      'Maintenance raised the quality of Sold from C from C to B.',
      'maintenance',
      '<maintenance>Sold from C<better quality>C →B',
    ],
    [
      'Maintenance lowered the quality of Atlas AS7-D from D to E.',
      'maintenance',
      '<maintenance>Atlas AS7-D<worse quality>D →E',
    ],
    [
      'Maintenance check of Atlas: rolled 9, needed 7 (tech +0). Passed; quality rose from C to B.',
      'maintenance',
      '<maintenance>Atlas<roll>9<target>7 (tech +0)<passed>quality<better>C →B',
    ],
    [
      'No technician had time to maintain Atlas AS7-D.',
      'maintenance',
      '<maintenance>Atlas AS7-D<failed no technician time>',
    ],
    [
      'No technician had time to maintain Dr. No. Maintenance lowered the quality of Dr. No from D to E.',
      'maintenance',
      '<maintenance>Dr. No<failed no technician time><worse quality>D →E.',
    ],
    [
      'No technician had time to maintain Dr. No. Maintenance raised the quality of Dr. No from D to C.',
      'maintenance',
      '<maintenance>Dr. No<failed no technician time><better quality>D →C.',
    ],
    [
      'No technician had time to maintain Atlas. Maintenance lowered the quality of Atlas from D to E. A bad maintenance check damaged Atlas: 2 armor.',
      'maintenance',
      '<maintenance>Atlas<failed no technician time><worse quality>D →E.<damaged bad maintenance ·>2 armor.',
    ],
    [
      'A bad maintenance check damaged Atlas: 2 armor.',
      'damaged',
      '<damaged bad maintenance ·>Atlas: 2 armor.',
    ],
    [
      'Rex Rent returned to active duty.',
      'healed',
      'Rex Rent<healed back on duty>',
    ],
    ['Rex Rent healed 2 injuries.', 'healed', 'Rex Rent<healed>2 injuries.'],
    [
      'Rex Rent earned 5 XP treating the wounded.',
      'experience',
      'Rex Rent 5<experience XP as doctor>',
    ],
    [
      'Rex Rent treated the wounded.',
      'medical',
      'Rex Rent<medical treated the wounded>',
    ],
    [
      'Rex Rent has 5 days of rest left.',
      'wounded',
      'Rex Rent<wounded>5 days of rest left.',
    ],
    ['Rex Rent came home from captivity.', 'rescued', 'Rex Rent<rescued home>'],
    [
      'Rex Rent has retired. Paid 9 C-bills on leaving.',
      'left',
      'Rex Rent<left retired><moneyOut>9 C-bills on leaving',
    ],
    [
      'The checks during these days found nothing to report.',
      'passed',
      '<passed Nothing to report>',
    ],
    ['Rest for 11 days · 11 days', 'date', 'Rest · 11 days'],
    [
      'Repair blocked for Atlas AS7-D: 3 repairs wait for parts',
      'repair',
      '<repair>Atlas AS7-D: 3 repairs wait for parts',
    ],
    [
      'Repairs of Atlas AS7-D: 11 jobs joined into 4',
      'repair',
      '<repair>Atlas AS7-D: 11 jobs joined into 4',
    ],
  ] as const)('%s', (message, kind, shown) => {
    const line = campaignLogLine('technical', message);
    expect(line.kind).toBe(kind);
    expect(line.parts.map(written).join('')).toBe(shown);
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
