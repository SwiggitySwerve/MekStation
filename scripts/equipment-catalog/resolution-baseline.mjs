// The file format of resolution-before.json, the recorded answer to "which item
// does this equipment name find?" for every lookup API.
//
//   apis:       the lookup APIs; groups refer to them by position.
//   unresolved: names no API finds that are probed anyway.
//   targets:    one line per item found: "<apis>=<name>;<name>~<apis>=<name>".
//               A target that is not a string is stored as "#<json>".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Read a recorded file into { apis, names, resolved }, where resolved maps
 * each name to { target: [API positions] } and names are the unresolved probes.
 */
export function readResolutionBaseline(file) {
  const { apis, unresolved, targets } = JSON.parse(readFileSync(file, 'utf8'));
  const resolved = {};
  for (const [target, line] of Object.entries(targets))
    for (const group of line.split('~')) {
      const [used, names] = group.split('=');
      const positions = used.split(',').map(Number);
      for (const name of names.split(';'))
        (resolved[name] ??= {})[target] = positions;
    }
  return { apis, names: unresolved, resolved };
}

/**
 * Render a capture as file text. Targets, groups and names are sorted; a name
 * holding one of the separators throws.
 */
export function formatResolutionBaseline({ apis, resolved }, unresolved) {
  const targets = {};
  for (const [name, row] of Object.entries(resolved)) {
    assert(!/[;=~]/.test(name), `Name holds a separator: ${name}`);
    for (const [target, used] of Object.entries(row))
      ((targets[target] ??= {})[used.join(',')] ??= []).push(name);
  }
  const lines = Object.keys(targets)
    .sort()
    .map((target) => [
      target,
      Object.keys(targets[target])
        .sort()
        .map((used) => `${used}=${targets[target][used].sort().join(';')}`)
        .join('~'),
    ]);
  return `${JSON.stringify({ apis, unresolved: [...unresolved].sort(), targets: Object.fromEntries(lines) }, null, 2)}\n`;
}
