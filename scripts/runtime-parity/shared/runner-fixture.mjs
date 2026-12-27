// Fixtures shared by the load and reopen runner tests: a three-field mech join and a muted console.
import fs from 'node:fs';
import path from 'node:path';

export const hex = (c, n = 64) => c.repeat(n);
export const unitRow = (id, mtf) => ({
  path: mtf,
  sha256: hex('a'),
  unit: { id, chassis: id, model: '1' },
});
export const join = (id, mtf, extra = {}) => ({
  catalogFile: `public/data/units/battlemechs/x/${id}.json`,
  catalogBlob: hex('1', 40),
  path: mtf,
  sha256: hex('a'),
  family: 'battlemechs',
  evaluation: 'committed-unit',
  alias: false,
  ...extra,
});
export const emitterOutput = (ids) => ({
  rows: ids.map((id) => unitRow(id, `meks/${id}.mtf`)),
  manifest: {
    committedCatalog: {
      joined: ids.length,
      errors: [],
      joins: ids.map((id) => join(id, `meks/${id}.mtf`)),
    },
  },
});
export const writeJoin = (dir, { rows, manifest }) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'sources.ndjson'),
    rows.map((r) => JSON.stringify(r) + '\n').join(''),
  );
  fs.writeFileSync(
    path.join(dir, 'sources.ndjson.manifest.json'),
    JSON.stringify(manifest),
  );
};
export const quietly = async (fn) => {
  const { log, error } = console;
  console.log = console.error = () => {};
  try {
    return await fn();
  } finally {
    Object.assign(console, { log, error });
  }
};
