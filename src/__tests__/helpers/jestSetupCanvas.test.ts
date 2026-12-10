// jest.setup.js stubs HTMLCanvasElement.prototype.getContext for jsdom. A jest.fn
// there records every canvas it is called on (mock.contexts) until the next
// clear, so a long single test that renders many sheets keeps every unmounted
// tree reachable (PARITY-PLAN §187). The stub is a plain function instead.

describe('jest.setup canvas getContext stub', () => {
  it('is not a mock, so it records no canvas', () => {
    expect(jest.isMockFunction(HTMLCanvasElement.prototype.getContext)).toBe(
      false,
    );
  });

  it('returns a fresh 2d context stub on every call', () => {
    const canvas = document.createElement('canvas');
    const first = canvas.getContext('2d')!;
    const second = canvas.getContext('2d')!;
    expect(first).not.toBe(second);
    expect(first.measureText('Atlas').width).toBe(0);
  });

  it('keeps working after every mock is reset', () => {
    jest.resetAllMocks();
    jest.restoreAllMocks();
    const context = document.createElement('canvas').getContext('2d');
    expect(context?.measureText('Atlas').width).toBe(0);
  });
});
