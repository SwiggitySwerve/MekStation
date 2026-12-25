import { readFileSync, readdirSync } from 'fs';
import { join, relative } from 'path';
import ts from 'typescript';

import { locateAll } from '../../../../../../scripts/lib/package-roots.cjs';
import {
  CONTRACT_LIFECYCLE_RULES,
  CURRENT_LIFECYCLE_RULES_WRITER,
  getContractLifecyclePolicy,
  hasContractLifecycleRule,
  hasContractStarted,
} from '../ContractLifecycleRules';

describe('contract lifecycle version owner', () => {
  it('signs contracts under the staged rules and keeps them off legacy ones', () => {
    expect(CURRENT_LIFECYCLE_RULES_WRITER).toBe(3);
    for (const version of [2, 3])
      expect(getContractLifecyclePolicy(version)).toEqual({
        kind: 'staged',
        version,
      });
    // Appended to, never changed: a signed contract keeps what it was signed
    // under.
    const introduced = {
      stagedCompletion: 2,
      installments: 2,
      monthlyMorale: 2,
      startsOnArrival: 3,
    };
    expect(Object.keys(CONTRACT_LIFECYCLE_RULES)).toEqual(
      Object.keys(introduced),
    );
    for (const [rule, since] of Object.entries(introduced) as [
      keyof typeof CONTRACT_LIFECYCLE_RULES,
      number,
    ][])
      for (const version of [undefined, 1, 2, 3, 4])
        expect([
          rule,
          version,
          hasContractLifecycleRule({ lifecycleRulesVersion: version }, rule),
        ]).toEqual([rule, version, version !== 4 && (version ?? 1) >= since]);
  });

  it('lets only a contract signed under the arrival rule wait for its start', () => {
    const today = new Date('3025-03-10T00:00:00.000Z');
    const starting = (lifecycleRulesVersion?: number, startDate?: string) =>
      hasContractStarted({ lifecycleRulesVersion, startDate }, today);
    expect(starting(3, '3025-03-11T00:00:00.000Z')).toBe(false);
    expect(starting(3, '3025-03-10T00:00:00.000Z')).toBe(true);
    expect(starting(3)).toBe(true);
    for (const older of [undefined, 1, 2])
      expect(starting(older, '3025-07-01T00:00:00.000Z')).toBe(true);
  });

  it('forbids numeric lifecycle cutoffs outside the owner', () => {
    const root = process.cwd();
    const violations: string[] = [];
    function scan(dir: string): void {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__') continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          scan(path);
          continue;
        }
        if (
          !/\.tsx?$/.test(path) ||
          /\.(test|spec)\.tsx?$/.test(path) ||
          entry.name === 'ContractLifecycleRules.ts'
        )
          continue;
        const source = readFileSync(path, 'utf8');
        if (!source.includes('lifecycleRulesVersion')) continue;
        const file = ts.createSourceFile(
          path,
          source,
          ts.ScriptTarget.Latest,
          true,
        );
        function visit(node: ts.Node): void {
          if (
            ts.isBinaryExpression(node) &&
            /lifecycleRulesVersion/.test(node.getText(file)) &&
            ((ts.isNumericLiteral(node.left) &&
              node.right.getText(file).includes('lifecycleRulesVersion')) ||
              (ts.isNumericLiteral(node.right) &&
                node.left.getText(file).includes('lifecycleRulesVersion')))
          ) {
            violations.push(
              `${relative(root, path)}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`,
            );
          }
          ts.forEachChild(node, visit);
        }
        visit(file);
      }
    }
    for (const dir of locateAll(root, 'src')) scan(join(root, dir));
    expect(violations).toEqual([]);
  });
});
