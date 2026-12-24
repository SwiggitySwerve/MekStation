import { financeLedgerCsv } from '@/lib/campaign/finances/financeCsv';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

const entry = (
  type: TransactionType,
  amount: number,
  day: string,
  description: string,
) => ({
  id: `${day}-${description}`,
  type,
  amount: new Money(amount),
  date: new Date(`${day}T00:00:00.000Z`),
  description,
});

describe('financeLedgerCsv', () => {
  it('lists oldest first with signed amounts and the balance after each', () => {
    // As the page passes them: newest day first, a day's entries as recorded.
    const csv = financeLedgerCsv(new Money(1200), [
      entry(TransactionType.Income, 500, '3025-02-02', 'Contract'),
      entry(TransactionType.Salary, 200.4, '3025-02-01', 'Pay'),
      entry(TransactionType.Repair, 100, '3025-02-01', 'Armor'),
    ]);

    expect(csv.split('\r\n')).toEqual([
      '"Date","Type","Description","Amount","Balance After"',
      '"3025-02-01","Salary","Pay",-200,800',
      '"3025-02-01","Repair","Armor",-100,700',
      '"3025-02-02","Income","Contract",500,1200',
      '',
    ]);
  });

  it('keeps commas, quotes and line breaks inside their cell', () => {
    const csv = financeLedgerCsv(new Money(0), [
      entry(
        TransactionType.Income,
        1,
        '3025-02-01',
        'Sold "Atlas", used\nparts',
      ),
    ]);

    expect(csv).toContain(',"Sold ""Atlas"", used\nparts",1,0\r\n');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1'])(
    'keeps a spreadsheet from running the description %j',
    (description) => {
      const csv = financeLedgerCsv(new Money(0), [
        entry(TransactionType.Income, 1, '3025-02-01', description),
      ]);

      expect(csv).toContain(`,"'${description}",1,0\r\n`);
    },
  );
});
