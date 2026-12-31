import { divide } from '../actionParts';
import { readBrowserReports } from '../browserReports';

/** Hands over each report once, as a browser does. */
function browserWith(reports: Readonly<Record<string, readonly object[]>>) {
  return class {
    static readonly supportedEntryTypes = Object.keys(reports);
    private waiting: readonly object[] = [];
    observe({ type }: { readonly type: string }) {
      this.waiting = reports[type];
    }
    takeRecords() {
      const { waiting } = this;
      this.waiting = [];
      return waiting;
    }
  };
}

describe('the reports of a page that froze from 52 to 350 ms', () => {
  const { PerformanceObserver } = globalThis;
  const freeze = { startTime: 52, duration: 298 };
  beforeEach(() => {
    Object.assign(globalThis, {
      PerformanceObserver: browserWith({
        longtask: [freeze],
        'long-animation-frame': [
          { ...freeze, styleAndLayoutStart: 300, scripts: [freeze] },
        ],
      }),
    });
  });
  afterEach(() => {
    Object.assign(globalThis, { PerformanceObserver });
  });

  // The press began first, yet the update that came during it ended first.
  it.each([
    ['an update that came during the press', 50, 351],
    ['an action that ended with the freeze', 0, 350],
  ])('go to the press as well as to %s', (_name, start, end) => {
    const reports = readBrowserReports(0);
    expect(reports.take(start, end).blocks).toEqual([298]);

    const press = reports.take(20, 500);
    expect(press.blocks).toEqual([298]);
    const parts = divide(20, 500, [
      { part: 'press', start: 20, end: 351 },
      ...press.spans,
    ]);
    expect(parts).toMatchObject({ press: 33, draw: 50 });
  });

  it('do not go to a press after the freeze', () => {
    const reports = readBrowserReports(0);
    reports.take(0, 351);
    const { blocks, spans } = reports.take(400, 500);
    expect(blocks).toEqual([]);
    expect(divide(400, 500, spans)).toMatchObject({ draw: 0, screen: 100 });
  });
});
