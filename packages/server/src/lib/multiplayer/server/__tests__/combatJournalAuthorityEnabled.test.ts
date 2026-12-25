/**
 * The combat journal-authority mode: production records every new hosted
 * battle in the journal ('enabled'), a test override wins over the constant,
 * and a host created without an explicit request follows the runtime mode.
 */

import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { resolveBootstrapJournalAuthority } from '@/lib/multiplayer/server/ServerMatchHost';

describe('combat journal-authority mode', () => {
  afterEach(() => {
    // The override is process-wide, so no later test may inherit it.
    _setCombatJournalAuthorityModeForTests(null);
  });

  it('derives the host bootstrap default from the runtime mode', () => {
    expect(resolveBootstrapJournalAuthority(undefined)).toBe(true);

    _setCombatJournalAuthorityModeForTests('shadow');
    expect(resolveBootstrapJournalAuthority(undefined)).toBe(false);

    _setCombatJournalAuthorityModeForTests('off');
    expect(resolveBootstrapJournalAuthority(undefined)).toBe(false);

    _setCombatJournalAuthorityModeForTests('enabled');
    expect(resolveBootstrapJournalAuthority(undefined)).toBe(true);
  });

  it('lets an explicit bootstrap request win over the mode in both directions', () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    expect(resolveBootstrapJournalAuthority(false)).toBe(false);

    _setCombatJournalAuthorityModeForTests('off');
    expect(resolveBootstrapJournalAuthority(true)).toBe(true);
  });
});
