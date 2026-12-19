import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export function readModel(moduleUrl, name) {
  return readFileSync(
    new URL('./models/' + name + '.tla.ts.txt', moduleUrl),
    'utf8',
  ).replaceAll('\r\n', '\n');
}

export function replaceOnce(source, before, after) {
  assert.equal(
    source.split(before).length,
    2,
    'Expected one occurrence of ' + before,
  );
  return source.replace(before, after);
}
