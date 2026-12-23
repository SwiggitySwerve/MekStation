import { parseRequestUrl } from '../multiplayerHttpServer';

describe('parseRequestUrl', () => {
  it.each([
    [undefined, '/', '', {}],
    ['/api/units', '/api/units', '', {}],
    ['/api/units/?limit=1', '/api/units/', '?limit=1', { limit: '1' }],
    [
      '/a?x=1&x=2&y=a%20b+c',
      '/a',
      '?x=1&x=2&y=a%20b+c',
      { x: ['1', '2'], y: 'a b c' },
    ],
    ['/a?next=/b?c=1', '/a', '?next=/b?c=1', { next: '/b?c=1' }],
    ['/a?x=1#part', '/a', '?x=1', { x: '1' }],
    ['http://localhost:3600/a?x=1', '/a', '?x=1', { x: '1' }],
    // Never read as a host name.
    ['//example.test/a', '//example.test/a', '', {}],
  ])('reads %s', (target, pathname, search, query) => {
    const parsed = parseRequestUrl(target);
    expect(parsed).toEqual({ pathname, search, query: expect.anything() });
    expect({ ...parsed.query }).toEqual(query);
  });
});
