import { campaignLogLine } from '../campaignLogLine';

describe('campaignLogLine', () => {
  it.each([
    ['finances', 'Spent 4,000 C-bills — fuel', 'moneyOut', 'Spent '],
    ['finances', 'Received 10 C-bills — advance', 'moneyIn', 'Received '],
    ['finances', 'Daily costs: 5,400 C-bills', 'moneyOut', ''],
    ['finances', 'Contract "Garrison" final payment: 9 C-bills', 'moneyIn', ''],
    ['finances', 'Contract "Garrison" expired', 'contract', 'Contract '],
    ['personnel', 'Hired Rook for 9 C-bills', 'hired', 'Hired '],
    ['medical', 'Alex Mercer recovered', 'healed', ' recovered'],
    ['battle', 'Locust LCT-1V destroyed', 'destroyed', ' destroyed'],
    ['acquisitions', 'Sold Stinger', 'moneyIn', 'Sold '],
    ['personnel', 'Rook was promoted', 'person', ''],
    ['battle', 'Spent the night under fire', 'battle', ''],
  ] as const)('%s: %s', (category, message, kind, said) => {
    const line = campaignLogLine(category, message);
    expect(line).toMatchObject({ kind, said });
    // Nothing is lost for a screen reader or a search.
    expect(line.before + line.said + line.after).toBe(message);
  });

  it('says how a repair went', () => {
    expect(
      campaignLogLine('technical', 'Repair completed for Atlas'),
    ).toMatchObject({ kind: 'repair', after: 'Atlas', outcome: 'done' });
    expect(
      campaignLogLine('technical', 'Repair blocked for Atlas: missing parts'),
    ).toMatchObject({ after: 'Atlas: missing parts', outcome: 'failed' });
  });
});
