import assert from 'node:assert/strict';
import { test } from 'node:test';

test('planted fault: Static Checks must turn the pull request red', () => {
  assert.equal('planted', 'removed');
});
