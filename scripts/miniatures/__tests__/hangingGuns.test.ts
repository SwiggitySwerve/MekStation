/**
 * The list of the stock guns whose back stands in the air: it is written the
 * worst first, and the guns of a run may only be better than it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  formatHangingList,
  hangingReport,
  readHangingList,
  type IHangingGun,
  type IListedHang,
} from '../hangingGuns';
import committed from '../mounts/hangingGuns.json';

const listed = (gap: number, more: Partial<IListedHang> = {}): IListedHang => ({
  body: 'probe',
  seat: 'lt-front',
  gun: 'Medium Laser',
  gap,
  open: false,
  ...more,
});
const hang = (gap: number, gun = 'a', open = false): IHangingGun => ({
  gun,
  seat: 'lt-front',
  gap,
  open,
});
const row = (
  studio: readonly IHangingGun[],
  board: readonly IHangingGun[] = [],
  stockId = 'probe-1',
) => ({
  stockId,
  table: { chassisId: 'probe' },
  loadout: [
    { instanceId: 'a', name: 'Medium Laser' },
    { instanceId: 'b', name: 'Large Laser' },
  ],
  hanging: { studio, board },
});

describe('the list of hanging guns', () => {
  it('is written the worst first and read back the same', () => {
    const guns = [
      listed(0.6),
      listed(12.345, { gun: 'LRM 20 (Clan), Improved', open: true }),
      listed(0.6, { body: 'alpha' }),
      listed(2),
    ];
    const lines = JSON.parse(formatHangingList(guns)) as string[];
    expect(lines).toEqual([
      '12.35 open: probe lt-front, LRM 20 (Clan), Improved',
      '2.00: probe lt-front, Medium Laser',
      '0.60: alpha lt-front, Medium Laser',
      '0.60: probe lt-front, Medium Laser',
    ]);
    expect(readHangingList(lines)).toEqual([
      { ...guns[1], gap: 12.35 },
      guns[3],
      guns[2],
      guns[0],
    ]);
    expect(formatHangingList(guns.slice().reverse())).toBe(
      formatHangingList(guns),
    );
  });

  it('is committed as the tool writes it, one line per gun and seat', () => {
    const guns = readHangingList(committed);
    expect(JSON.parse(formatHangingList(guns))).toEqual(committed);
    const keys = guns.map(({ body, seat, gun }) => [body, seat, gun].join('|'));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('the guns of a run against the list', () => {
  const failures = (
    rows: Parameters<typeof hangingReport>[0],
    list: IListedHang[],
  ) => hangingReport(rows, list).failures;

  it('fails for a gun which is not listed, at either level', () => {
    const text =
      'probe probe-1: Medium Laser on lt-front hangs 0.80 and is not listed';
    expect(failures([row([hang(0.8)])], [])).toEqual([text]);
    expect(failures([row([], [hang(0.8)])], [])).toEqual([text]);
    // Another gun, seat or body on the list is no leave for this one.
    for (const other of [
      { gun: 'Large Laser' },
      { seat: 'rt-front' },
      { body: 'other' },
    ])
      expect(failures([row([hang(0.8)])], [listed(3, other)])).toEqual([text]);
  });

  it('fails for a listed gun which hangs farther than recorded', () => {
    expect(failures([row([hang(0.93)])], [listed(0.9)])).toEqual([
      'probe probe-1: Medium Laser on lt-front hangs 0.93, farther than the listed 0.90',
    ]);
    // Rounding, and the noise between two runs.
    expect(failures([row([hang(0.915)])], [listed(0.9)])).toEqual([]);
  });

  it('fails for a listed gun which has lost the armor behind it', () => {
    const lost = [row([hang(0.3, 'a', true)])];
    expect(failures(lost, [listed(0.9)])).toEqual([
      'probe probe-1: Medium Laser on lt-front hangs 0.30 with no armor behind it, which its line does not say',
    ]);
    expect(failures(lost, [listed(0.9, { open: true })])).toEqual([]);
    // The distance is named first where it is worse too.
    expect(failures([row([hang(2, 'a', true)])], [listed(0.9)])).toEqual([
      'probe probe-1: Medium Laser on lt-front hangs 2.00, farther than the listed 0.90',
    ]);
  });

  it('names the variant which has lost the armor behind it', () => {
    const rows = [row([hang(0.7)]), row([], [hang(0.3, 'a', true)], 'probe-2')];
    // With its own distance, not with the greater one of a backed gun.
    expect(failures(rows, [listed(0.9)])).toEqual([
      'probe probe-2: Medium Laser on lt-front hangs 0.30 with no armor behind it, which its line does not say',
    ]);
    rows.push(row([hang(0.5, 'a', true)], [], 'probe-3'));
    rows.push(row([hang(0.4, 'a', true)], [], 'probe-4'));
    expect(failures(rows, [listed(0.9)])[0]).toContain('probe-3: Medium');
    expect(failures(rows, [listed(0.9)])[0]).toContain('hangs 0.50 with no');
  });

  it('passes a gun which hangs less, or no longer', () => {
    expect(failures([row([hang(0.6)])], [listed(0.9)])).toEqual([]);
    expect(failures([row([])], [listed(0.9)])).toEqual([]);
  });

  it('names a gun which the unit data no longer has', () => {
    expect(failures([row([hang(0.6, 'gone')])], [listed(0.9)])).toEqual([
      'probe probe-1: hanging gone is no stock gun',
    ]);
  });

  it('names a gun without a measured distance', () => {
    for (const gap of [NaN, Infinity, null as unknown as number])
      expect(failures([row([hang(gap)])], [listed(0.9)])).toEqual([
        'probe probe-1: Medium Laser on lt-front has no distance',
      ]);
  });

  it('skips a body whose backs were never measured', () => {
    const { hanging: _, ...released } = row([hang(0.8)]);
    expect(hangingReport([released], [])).toEqual({ failures: [], found: [] });
  });

  it('finds each gun once, at the worst of its variants and levels', () => {
    const rows = [
      row([hang(0.7)], [hang(0.9)]),
      row([hang(0.6, 'a', true), hang(1.1, 'b')], [], 'probe-2'),
    ];
    const { found, failures: wrong } = hangingReport(rows, []);
    expect(found).toEqual([
      listed(0.9, { open: true }),
      listed(1.1, { gun: 'Large Laser' }),
    ]);
    // The variant with the greatest gap is named.
    expect(wrong[0]).toContain('probe-1');
    expect(hangingReport(rows, found).failures).toEqual([]);
  });
});
