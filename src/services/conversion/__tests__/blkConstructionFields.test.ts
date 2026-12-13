import {
  parseBlkMovementMode,
  readBlkInteger,
  readBlkFieldLines,
} from '../blkConstructionFields';

// MegaMek 48fcb2f64, EntityMovementMode.java:50–74,256–305 and
// BuildingBlock.java:99–121,148,184,245–291.
describe('BLK construction inputs', () => {
  it.each([
    ['Tracked', 'TRACKED'],
    ['inf_leg', 'INF_LEG'],
    ['Glider', 'WIGE'],
    ['Motorized SCUBA', 'INF_UMU'],
    ['microlite', 'VTOL'],
    ['satellite', 'STATION_KEEPING'],
    ['building', 'NONE'],
    ['none', 'NONE'],
    ['Foot', 'NONE'],
    ['constructor', 'NONE'],
    [undefined, 'NONE'],
  ] as const)('decodes %s as %s', (source, expected) => {
    expect(parseBlkMovementMode(source)).toBe(expected);
  });

  it('reads names case insensitively and retains source line order', () => {
    expect(
      readBlkFieldLines({ 'MiXeD tag': [' A ', 'B'] }, 'mixed TAG'),
    ).toEqual(['A', 'B']);
    expect(readBlkFieldLines({ x: '1\r2\r\n3' }, 'X')).toEqual(['1', '2', '3']);
    expect(readBlkFieldLines({}, 'toString')).toEqual([]);
  });

  it.each([
    ['+2', 2],
    ['1,000', 1000],
    ['-10', -10],
    ['０５', 5],
    ['-0', 0],
    ['2abc', undefined],
    ['0.1', undefined],
    ['2147483648', undefined],
    ['', undefined],
  ] as const)(
    'reads a strict source integer %s over a permissive parser fallback',
    (source, expected) => {
      expect(
        readBlkInteger({ 'Trooper COUNT': source }, 'trooper count', 4),
      ).toEqual({
        present: true,
        value: expected,
      });
    },
  );

  it('keeps absence, explicit zero and invalid values separate', () => {
    expect(readBlkInteger({}, 'year')).toEqual({ present: false });
    expect(readBlkInteger({}, 'year', 0)).toEqual({ present: true, value: 0 });
    expect(readBlkInteger({}, 'year', Infinity)).toEqual({
      present: true,
      value: undefined,
    });
  });
});
