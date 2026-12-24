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
      'Stinger was lost in battle. The employer offers 604,960 C-bills for the wreck, 40% of its price.',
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
      'Daily <salary> for 5 personnel',
    ],
    [
      'finances',
      'Monthly salaries for 5 personnel',
      'moneyOut',
      'Monthly <salary> for 5 personnel',
    ],
    [
      'finances',
      'Daily maintenance for 3 units',
      'moneyOut',
      'Daily <maintenance> for 3 units',
    ],
    [
      'technical',
      'Salvage allocation match-1 corrected by the GM.',
      'salvage',
      '<salvage>match-1 corrected by the GM.',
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
