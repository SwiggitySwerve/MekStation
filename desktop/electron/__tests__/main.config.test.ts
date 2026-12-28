import { createDesktopAppConfig } from '../main.config';

describe('update check interval', () => {
  const name = 'MEKSTATION_UPDATE_INTERVAL_MINUTES';
  const before = process.env[name];

  afterEach(() => {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  });

  const HOUR = 60 * 60 * 1000;

  // Node runs a timer set past 2147483647 ms every millisecond.
  it.each([
    ['30', HOUR / 2],
    ['35791', 35791 * 60 * 1000],
    ['35792', HOUR],
    ['43200', HOUR],
  ])('reads %s minutes as %i ms', (minutes, expected) => {
    process.env[name] = minutes;
    expect(createDesktopAppConfig().updateCheckIntervalMs).toBe(expected);
  });
});
