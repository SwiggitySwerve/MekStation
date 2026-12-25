import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { locateAll } from '../../../../../../scripts/lib/package-roots.cjs';
import { useCampaignE2eEnvironment } from './campaignE2eEnvironment';

const savedCampaign = process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY;
const savedMode = process.env.NEXT_PUBLIC_E2E_MODE;

afterAll(() => {
  if (savedCampaign === undefined) {
    delete process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY;
  } else {
    process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY = savedCampaign;
  }
  if (savedMode === undefined) {
    delete process.env.NEXT_PUBLIC_E2E_MODE;
  } else {
    process.env.NEXT_PUBLIC_E2E_MODE = savedMode;
  }
});

describe.each([undefined, '', 'enabled'])(
  'campaign env isolation with inherited %s',
  (value) => {
    beforeEach(() => {
      if (value === undefined) {
        delete process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY;
      } else {
        process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY = value;
      }
      process.env.NEXT_PUBLIC_E2E_MODE = 'true';
    });

    describe('inside the fixture', () => {
      useCampaignE2eEnvironment();

      afterEach(() => {
        // The fixture's earlier afterEach must put back absent, empty and armed values.
        expect(process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY).toBe(
          value,
        );
        expect(process.env.NEXT_PUBLIC_E2E_MODE).toBe('true');
      });

      it('disarms the same runtime arm as the blanket prefix deletion', () => {
        expect(
          process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY,
        ).toBeUndefined();
        expect(process.env.NEXT_PUBLIC_E2E_MODE).toBe('true');
        // Changes during a row must not escape into the next row either.
        process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY = 'row-mutation';
      });
    });
  },
);

// Never descend into __tests__: it holds no runtime source, and other suites
// create and delete temp directories there while this scan runs. A recursive
// readdirSync throws ENOENT when one vanishes mid-walk.
function runtimeSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') files.push(...runtimeSourceFiles(full));
    } else if (
      /\.[cm]?[jt]sx?$/.test(entry.name) &&
      !/\.(?:test|spec)\./.test(entry.name)
    ) {
      files.push(full);
    }
  }
  return files;
}

it('fails when runtime source introduces an E2E arm outside the fixture isolation set', () => {
  const names = new Set<string>();
  const files = locateAll(process.cwd(), 'src').flatMap((dir) =>
    runtimeSourceFiles(path.join(process.cwd(), dir)),
  );
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bMEKSTATION_E2E_[A-Z0-9_]+\b/g))
      names.add(match[0]);
  }
  expect(
    [...names].filter(
      (name) => name !== 'MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY',
    ),
  ).toEqual([]);
});
