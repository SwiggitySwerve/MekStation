import {
  describeHeat,
  getBattleValueReadout,
  getEquipmentDataUnavailableDetail,
  getEquipmentDataUnavailableReason,
  getHeatReadout,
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
