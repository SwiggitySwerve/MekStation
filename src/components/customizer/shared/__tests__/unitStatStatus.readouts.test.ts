import {
  describeHeat,
  getBattleValueReadout,
  getBudgetFill,
  getEquipmentDataUnavailableDetail,
  getEquipmentDataUnavailableReason,
  getHeatReadout,
  getWeightStatus,
} from '../unitStatStatus';

// Literal strings on purpose: the UI tests compare against these helpers, so
// only this file catches a change to the words themselves.

describe('getEquipmentDataUnavailableReason', () => {
  it('names a failed load and a not-yet-loaded catalog differently', () => {
    expect(getEquipmentDataUnavailableReason('index.json: 500')).toBe(
      "Can't load equipment data",
    );
    expect(getEquipmentDataUnavailableReason(undefined)).toBe(
      'Equipment data unavailable',
    );
  });
});

describe('getEquipmentDataUnavailableDetail', () => {
  it('is the load error itself, else the not-loaded reason', () => {
    expect(getEquipmentDataUnavailableDetail('index.json: 500')).toBe(
      'index.json: 500',
    );
    expect(getEquipmentDataUnavailableDetail(undefined)).toBe(
      'Equipment data unavailable',
    );
    expect(getEquipmentDataUnavailableDetail('')).toBe(
      'Equipment data unavailable',
    );
  });
});

describe('describeHeat when heat is unavailable', () => {
  it('explains with the same detail as the BV readout', () => {
    expect(describeHeat(undefined, 10)).toBe(
      'Heat unavailable: Equipment data unavailable',
    );
    expect(describeHeat(undefined, 10, undefined, 'boom')).toBe(
      'Heat unavailable: boom',
    );
  });
});

describe('getBattleValueReadout', () => {
  it('formats a known BV with a thousands separator', () => {
    expect(getBattleValueReadout(1234, false)).toEqual({
      text: '1,234',
      status: 'normal',
    });
  });

  it('shows a dash when BV is missing but equipment data is not', () => {
    expect(getBattleValueReadout(undefined, false)).toEqual({
      text: '-',
      status: 'normal',
    });
  });

  it('shows Unavailable with the failed-load reason', () => {
    expect(getBattleValueReadout(undefined, true, 'boom')).toEqual({
      text: 'Unavailable',
      status: 'warning',
      unavailableReason: "Can't load equipment data",
      detail: 'boom',
    });
  });

  it('shows Unavailable with the not-loaded reason', () => {
    expect(getBattleValueReadout(undefined, true)).toEqual({
      text: 'Unavailable',
      status: 'warning',
      unavailableReason: 'Equipment data unavailable',
      detail: 'Equipment data unavailable',
    });
  });
});

describe('getHeatReadout', () => {
  it('shows known heat as a number, normal within dissipation', () => {
    expect(getHeatReadout(12, 20)).toEqual({ text: '12', status: 'normal' });
  });

  it('warns when known heat exceeds dissipation', () => {
    expect(getHeatReadout(25, 20)).toEqual({ text: '25', status: 'warning' });
  });

  it('shows Unavailable with the failed-load reason', () => {
    expect(getHeatReadout(undefined, 20, 'boom')).toEqual({
      text: 'Unavailable',
      status: 'warning',
      unavailableReason: "Can't load equipment data",
      detail: 'boom',
    });
  });

  it('shows Unavailable with the not-loaded reason', () => {
    expect(getHeatReadout(undefined, 20)).toEqual({
      text: 'Unavailable',
      status: 'warning',
      unavailableReason: 'Equipment data unavailable',
      detail: 'Equipment data unavailable',
    });
  });
});

// Local contract: past two decimal places in tons must not surface as problems.
describe('getWeightStatus', () => {
  it.each<[number, number, 'normal' | 'error']>([
    [0, 50, 'normal'],
    [-0, 50, 'normal'],
    [50, 50, 'normal'],
    [50.004, 50, 'normal'],
    [49.996, 50, 'normal'],
    [49.99, 50, 'normal'],
    [0.1 + 0.2, 0.3, 'normal'],
    [50.005, 50, 'error'],
    [100.005, 100, 'error'],
    [50.01, 50, 'error'],
    [50.25, 50, 'error'],
    [-5, 50, 'error'],
    [-0.001, 50, 'error'],
    [-10, -5, 'error'],
    [0, 0, 'error'],
    [0, -5, 'error'],
    [10, 0, 'error'],
    [Number.NaN, 50, 'error'],
    [50, Number.NaN, 'error'],
    [Number.POSITIVE_INFINITY, 50, 'error'],
    [Number.NEGATIVE_INFINITY, 50, 'error'],
    [50, Number.POSITIVE_INFINITY, 'error'],
    [50, Number.NEGATIVE_INFINITY, 'error'],
  ])('classifies %s / %s t as %s', (used, max, expected) => {
    expect(getWeightStatus(used, max)).toBe(expected);
  });
});

describe('getBudgetFill', () => {
  it('returns 0 instead of NaN for non-finite inputs', () => {
    expect(getBudgetFill(Number.NaN, 50)).toBe(0);
    expect(getBudgetFill(25, Number.NaN)).toBe(0);
    expect(getBudgetFill(Number.POSITIVE_INFINITY, 50)).toBe(0);
    expect(getBudgetFill(25, 50)).toBe(0.5);
  });
});
