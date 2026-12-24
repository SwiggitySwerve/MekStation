import { RecentCache } from '../recentCache';

describe('RecentCache', () => {
  it('drops the value that was read longest ago once it is full', () => {
    const cache = new RecentCache<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);

    cache.set('c', 3);

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.size).toBe(2);
  });

  it('replaces a value without dropping another', () => {
    const cache = new RecentCache<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('b', 3);

    expect(cache.get('a')).toBe(1);
    expect(cache.get('b')).toBe(3);
  });
});
