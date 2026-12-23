import assert from 'node:assert/strict';
import { test } from 'node:test';

import { paginate } from './github-api.mjs';

test('pagination retains every job/comment including later pages', async () => {
  const pages = [];
  const rows = await paginate(async (_method, route) => {
    pages.push(route);
    return route.endsWith('page=1')
      ? Array.from({ length: 100 }, (_, id) => ({ id }))
      : [{ id: 100 }];
  }, 'route?filter=all');
  assert.equal(rows.length, 101);
  assert.equal(pages.length, 2);
});
