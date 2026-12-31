import { beginTiming, listenToTiming, timed, type TimingPart } from '../timing';

describe('timing points', () => {
  const log: string[] = [];
  const listen = (part: TimingPart) => {
    log.push(`${part} begins`);
    return () => log.push(`${part} ends`);
  };
  beforeEach(() => {
    log.length = 0;
  });
  afterEach(() => listenToTiming(null));

  it('records nothing when off, and still does the work', () => {
    listenToTiming(listen);
    listenToTiming(null);

    expect(timed('rules', () => 7)).toBe(7);
    expect(beginTiming('pause')).toBeUndefined();
    expect(log).toEqual([]);
  });

  it('ends a part whose work throws, and passes the error on', () => {
    listenToTiming(listen);

    expect(() =>
      timed('rules', () => {
        throw new Error('refused');
      }),
    ).toThrow('refused');
    expect(log).toEqual(['rules begins', 'rules ends']);
  });
});
