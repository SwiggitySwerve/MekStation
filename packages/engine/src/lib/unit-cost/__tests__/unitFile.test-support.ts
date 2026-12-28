import { readFileSync } from 'node:fs';

/** A real unit file, parsed afresh; `path` is its stem under units/. */
export const unitFile = (path: string): object =>
  JSON.parse(readFileSync(`public/data/units/${path}.json`, 'utf8')) as object;
