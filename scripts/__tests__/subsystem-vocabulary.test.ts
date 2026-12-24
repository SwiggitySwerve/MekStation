/** @jest-environment-options {"customExportConditions":["node","node-addons"]} */
/**
 * The closed set of subsystem tags lives in `FLOW_SUBSYSTEMS`
 * (`e2e/flows/manifest.ts`). The tags of each scenario pack's parity spec
 * repeat it and must not drift.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { FLOW_SUBSYSTEMS } from '../../e2e/flows/manifest';
import { SCENARIO_PACK_MANIFEST } from '../../e2e/scenario-packs/manifest';

const repoRoot = process.cwd();

describe('subsystem tag vocabulary', () => {
  it('pack parity spec tags mirror the manifest', () => {
    // W6 task 7.1: every W4 pack's parity spec must carry exactly the
    // native `@subsystem:<tag>` literals its manifest entry declares —
    // a tag/manifest mismatch fails naming the pack.
    const mismatches: string[] = [];
    for (const entry of SCENARIO_PACK_MANIFEST) {
      const specPath = path.join(
        repoRoot,
        'e2e/scenario-packs',
        `${entry.id}.parity.spec.ts`,
      );
      const spec = fs.readFileSync(specPath, 'utf8');
      for (const tag of entry.subsystems) {
        if (!spec.includes(`'@subsystem:${tag}'`)) {
          mismatches.push(`pack ${entry.id}: missing @subsystem:${tag}`);
        }
      }
      for (const tag of FLOW_SUBSYSTEMS) {
        if (
          !entry.subsystems.includes(tag) &&
          spec.includes(`'@subsystem:${tag}'`)
        ) {
          mismatches.push(`pack ${entry.id}: undeclared @subsystem:${tag}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});
