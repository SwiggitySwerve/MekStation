/**
 * @jest-environment node
 */
import type { IDoorBuild } from '@/lib/multiplayer/homeDoorGame';

import { compareBuilds } from '../sameBuild';

const MINE: IDoorBuild = {
  appVersion: '1.4.0',
  rulesFingerprint: 'rules-a',
  catalogFingerprint: 'catalog-a',
};

describe('compareBuilds', () => {
  it('accepts builds whose fingerprints agree, whatever their version', () => {
    expect(compareBuilds({ ...MINE, appVersion: '1.3.0' }, MINE)).toBeNull();
  });

  it('accepts a fingerprint that either side lacks', () => {
    const bare = {
      appVersion: '0.0.0',
      rulesFingerprint: null,
      catalogFingerprint: null,
    };
    expect(compareBuilds(bare, MINE)).toBeNull();
    expect(compareBuilds(MINE, bare)).toBeNull();
  });

  it.each(['rulesFingerprint', 'catalogFingerprint'] as const)(
    'names both versions when %s differs',
    (key) => {
      const theirs = { ...MINE, appVersion: '1.3.0', [key]: 'other' };
      const sentence = compareBuilds(theirs, MINE);
      expect(sentence).toContain('1.3.0');
      expect(sentence).toContain('1.4.0');
      expect(sentence).toContain('same version of MekStation');
    },
  );
});
