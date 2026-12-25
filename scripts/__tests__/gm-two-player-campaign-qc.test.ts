import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import * as path from 'node:path';
const repoRoot = path.resolve(__dirname, '../..');
const runner = path.join(repoRoot, 'scripts/qc/run-gm-two-player-campaign.mjs');
const core = require('../qc/gm-two-player-campaign-core.cjs');
const groups =
  'fixture-smoke,membership-smoke,evidence-smoke,fault-smoke,smoke,authority-pack1,exactly-once-pack,fault-pack,token-pack,restart-pack,resilience-pack,authority-order,authority-recovery,privacy-pack,proposal-pack,three-context-pack,two-device-pack,authority,visibility,combat-pack1,rewind-pack,combat,campaign,failure,performance,cleanup-ownership,backpressure,lifecycle-pack,conflict-pack,liveness-pack,all,traceability,quality,manual-setup,scope'.split(
    ',',
  );
/** The server command a non-respawning implemented group is planned with. */
const faultSmokeServerCommand = (
  core: {
    buildRunPlan: (input: unknown) => { environment: Record<string, string> };
  },
  repoRoot: string,
): string =>
  core.buildRunPlan({
    group: 'fault-pack',
    runId: 'task-21-fault-pack-server',
    repoRoot,
  }).environment.MEKSTATION_E2E_SERVER_COMMAND;
const run = (...args: string[]) =>
  spawnSync(process.execPath, [runner, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
describe('GM and two-player campaign QC runner', () => {
  it('registers the approved catalog and deterministic implemented plans', () => {
    expect(Object.keys(core.REGISTERED_GROUPS)).toEqual(groups);
    const plan = core.buildRunPlan({
      group: groups[0],
      runId: 'task-26-fixture-smoke',
      repoRoot,
    });
    expect(plan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-fixture.smoke.spec.ts',
      '--workers=1',
    ]);
    expect(plan.environment.MEKSTATION_E2E_REUSE_EXISTING_SERVER).toBe('false');

    const membershipPlan = core.buildRunPlan({
      group: 'membership-smoke',
      runId: 'task-26-membership-smoke',
      repoRoot,
    });
    expect(membershipPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-membership.smoke.spec.ts',
      '--workers=1',
    ]);
    expect(membershipPlan.environment).toEqual({
      ...plan.environment,
      PLAYWRIGHT_E2E_RUN_ID: 'task-26-membership-smoke',
      MEKSTATION_E2E_PORT: String(
        core.deriveFixturePort('task-26-membership-smoke'),
      ),
      PORT: String(core.deriveFixturePort('task-26-membership-smoke')),
    });

    // The evolving smoke subset is BOTH landed specs in one plan.
    // Falsification: drop either spec from the smoke list and this reds.
    const smokePlan = core.buildRunPlan({
      group: 'smoke',
      runId: 'task-26-smoke',
      repoRoot,
    });
    expect(smokePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-fixture.smoke.spec.ts',
      'e2e/gm-two-player-membership.smoke.spec.ts',
      '--workers=1',
    ]);

    const authorityPackPlan = core.buildRunPlan({
      group: 'authority-pack1',
      runId: 'task-21-authority-pack1',
      repoRoot,
    });
    expect(authorityPackPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-authority.pack1.spec.ts',
      '--workers=1',
    ]);

    const restartPlan = core.buildRunPlan({
      group: 'restart-pack',
      runId: 'task-21-restart-pack',
      repoRoot,
    });
    expect(restartPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-restart.pack.spec.ts',
      '--workers=1',
    ]);
    // The restart pack runs behind the relaunching wrapper - the scenarios
    // kill the server and the readiness gate waits it back.
    expect(restartPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node scripts/e2e/relaunching-server.mjs',
    );

    const resiliencePlan = core.buildRunPlan({
      group: 'resilience-pack',
      runId: 'task-21-resilience-pack',
      repoRoot,
    });
    expect(resiliencePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-resilience.pack.spec.ts',
      '--workers=1',
    ]);
    // E2E-15 kills the server too, so this group also needs the wrapper. A
    // group that respawns without it hangs on the readiness gate instead of
    // failing loudly, which is why the wiring is pinned per group rather
    // than left to the spec.
    expect(resiliencePlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node scripts/e2e/relaunching-server.mjs',
    );

    // Predicted red of this pin today, before the catalog grew the
    // group: Object.keys(REGISTERED_GROUPS) lacked `authority-order`,
    // so the first expect(toEqual(groups)) printed
    // `-   "authority-order",` under `resilience-pack` (Expected 28 /
    // Received 27). The group is pinned here so that absence stays a
    // red, not a silent skip.
    const authorityOrderPlan = core.buildRunPlan({
      group: 'authority-order',
      runId: 'task-21-authority-order',
      repoRoot,
    });
    expect(authorityOrderPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-authority-order.pack.spec.ts',
      '--workers=1',
    ]);
    // Neither E2E-04 nor E2E-07 kills the process. A future respawning
    // row has to join RESPAWNING_GROUPS and change this line.
    expect(authorityOrderPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node server.js',
    );

    // Predicted red of this pin today, before the catalog grew the
    // group: Object.keys(REGISTERED_GROUPS) lacked `authority-recovery`,
    // so the first expect(toEqual(groups)) printed
    // `-   "authority-recovery",` after `authority-order`. The group is
    // pinned here so that absence stays a red, not a silent skip.
    const authorityRecoveryPlan = core.buildRunPlan({
      group: 'authority-recovery',
      runId: 'task-21-authority-recovery',
      repoRoot,
    });
    expect(authorityRecoveryPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-authority-recovery.pack.spec.ts',
      '--workers=1',
    ]);
    // E2E-01/02 kill the process, so this group needs the wrapper.
    expect(
      authorityRecoveryPlan.environment.MEKSTATION_E2E_SERVER_COMMAND,
    ).toBe('node scripts/e2e/relaunching-server.mjs');
    // The main run is UNARMED (production combat commit path), as the
    // nightly runs E2E-01/02. No campaign key: U35d deleted the campaign
    // fixture arm; campaign genesis is live through the production flag.
    expect(authorityRecoveryPlan.environment).toEqual({
      PLAYWRIGHT_E2E_RUN_ID: 'task-21-authority-recovery',
      MEKSTATION_E2E_PORT: String(
        core.deriveFixturePort('task-21-authority-recovery'),
      ),
      MEKSTATION_E2E_REUSE_EXISTING_SERVER: 'false',
      PORT: String(core.deriveFixturePort('task-21-authority-recovery')),
      MEKSTATION_E2E_SERVER_COMMAND: 'node scripts/e2e/relaunching-server.mjs',
      HOSTNAME: '127.0.0.1',
    });
    // No armed follow-up: under the journal arm the host death never fires
    // (no process-exit-after-commit seam on commitJournalAuthorityCommand),
    // so an armed E2E-01/02 run would not restart the server. OPEN, C4.
    expect(authorityRecoveryPlan.followUp).toBeUndefined();
    // Every other group keeps the plain server - the wrapper is the
    // exception, never the default.
    expect(faultSmokeServerCommand(core, repoRoot)).toBe('node server.js');

    const faultPlan = core.buildRunPlan({
      group: 'fault-pack',
      runId: 'task-21-fault-pack',
      repoRoot,
    });
    expect(faultPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-fault.pack.spec.ts',
      '--workers=1',
    ]);

    const exactlyOncePlan = core.buildRunPlan({
      group: 'exactly-once-pack',
      runId: 'task-21-exactly-once-pack',
      repoRoot,
    });
    expect(exactlyOncePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-exactly-once.pack.spec.ts',
      '--workers=1',
    ]);

    const tokenPlan = core.buildRunPlan({
      group: 'token-pack',
      runId: 'task-21-token-pack',
      repoRoot,
    });
    expect(tokenPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-token.pack.spec.ts',
      '--workers=1',
    ]);

    // The privacy pack is the tactical-channel subset of E2E-19..30.
    // Falsification: point the group at another spec and this reds.
    const privacyPlan = core.buildRunPlan({
      group: 'privacy-pack',
      runId: 'task-30-privacy-pack',
      repoRoot,
    });
    // Split as the nightly runs it: the main run excludes E2E-19/25 and is
    // UNARMED (a real match runs these rows with journal authority off);
    // the follow-up runs only E2E-19/25 under the fixture arm.
    expect(privacyPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-privacy.pack.spec.ts',
      '--grep-invert',
      '@E2E-19|@E2E-25',
      '--workers=1',
    ]);
    expect(privacyPlan.environment).toMatchObject({
      MEKSTATION_E2E_SERVER_COMMAND: 'node server.js',
    });
    expect(
      privacyPlan.environment.MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE,
    ).toBeUndefined();
    expect(privacyPlan.followUp.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-privacy.pack.spec.ts',
      '--grep',
      '@E2E-19|@E2E-25',
      '--workers=1',
    ]);
    expect(privacyPlan.followUp.environment).toMatchObject({
      MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE: 'enabled',
      MEKSTATION_E2E_SERVER_COMMAND: 'node server.js',
      PLAYWRIGHT_E2E_RUN_ID: 'task-30-privacy-pack',
    });

    // The failure pack is the E2E-61..70 subset (umbrella 22.2). It runs
    // on the PLAIN server, deliberately: none of its rows kills the
    // process, and the relaunching wrapper is the exception, never the
    // default. The server-command assertion below is the pin - a future
    // row that needs a respawn must add the group to RESPAWNING_GROUPS
    // and change this line, rather than acquiring a wrapper by accident.
    const failurePlan = core.buildRunPlan({
      group: 'failure',
      runId: 'task-32-failure',
      repoRoot,
    });
    expect(failurePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-failure.pack.spec.ts',
      '--workers=1',
    ]);
    expect(failurePlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node server.js',
    );
    // The performance selector (umbrella 22.4) is registered with the
    // SAME strict plan every other pack gets - one worker, no reused
    // server, the real spec. Falsification: point it at a lighter spec,
    // or hand it a second worker, and this reds.
    const performancePlan = core.buildRunPlan({
      group: 'performance',
      runId: 'task-23-performance',
      repoRoot,
    });
    expect(performancePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-performance.pack.spec.ts',
      '--workers=1',
    ]);
    expect(performancePlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node server.js',
    );

    // E2E-79 (umbrella 22.3). Predicted red of this pin before the
    // catalog grew the group: Object.keys(REGISTERED_GROUPS) lacked
    // `cleanup-ownership`, so the first expect(toEqual(groups)) printed
    // it after `performance`. Absence from SPEC_BY_GROUP also left the
    // group in the NOT_IMPLEMENTED loop. The plan pin plus implemented
    // membership keep a silent skip from looking like a pass.
    const cleanupOwnershipPlan = core.buildRunPlan({
      group: 'cleanup-ownership',
      runId: 'task-22-cleanup-ownership',
      repoRoot,
    });
    expect(cleanupOwnershipPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-cleanup-ownership.spec.ts',
      '--workers=1',
    ]);
    expect(cleanupOwnershipPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node server.js',
    );

    // `combat-pack1` is the E2E-31/32/34 subset (umbrella 21.3). The
    // bare `combat` name stays reserved, same as privacy-pack versus
    // visibility. Predicted red of this pin before the catalog grew
    // the group: Object.keys(REGISTERED_GROUPS) lacked `combat-pack1`
    // before `combat`. Absence from SPEC_BY_GROUP also left the group
    // in the NOT_IMPLEMENTED loop.
    const combatPack1Plan = core.buildRunPlan({
      group: 'combat-pack1',
      runId: 'task-21-combat-pack1',
      repoRoot,
    });
    expect(combatPack1Plan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-combat.pack1.spec.ts',
      '--workers=1',
    ]);
    expect(combatPack1Plan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node server.js',
    );

    // `rewind-pack` is the six E2E-40/41/42/43/44/76 rows. The bare
    // `rewind` name stays free. Predicted red of this pin before the
    // catalog grew the group: Object.keys(REGISTERED_GROUPS) lacked
    // `rewind-pack` before `combat`. Absence from SPEC_BY_GROUP also
    // left the group in the NOT_IMPLEMENTED loop.
    const rewindPackPlan = core.buildRunPlan({
      group: 'rewind-pack',
      runId: 'task-21-rewind-pack',
      repoRoot,
    });
    expect(rewindPackPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-rewind.pack.spec.ts',
      '--workers=1',
    ]);
    expect(rewindPackPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node server.js',
    );

    // `backpressure` is E2E-74 (umbrella 22.3). Predicted red of this
    // pin before the catalog grew the group: Object.keys(
    // REGISTERED_GROUPS) lacked `backpressure`, so the first
    // expect(toEqual(groups)) printed the missing name and
    // buildRunPlan threw NOT_IMPLEMENTED, which left the group in the
    // NOT_IMPLEMENTED loop below. The plan pin plus the implemented
    // whitelist are what keep a silent skip from looking like a pass.
    const backpressurePlan = core.buildRunPlan({
      group: 'backpressure',
      runId: 'task-22-backpressure',
      repoRoot,
    });
    expect(backpressurePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-backpressure.pack.spec.ts',
      '--workers=1',
    ]);
    // The row swallows acks; it never kills the server, so it must NOT
    // pick up the relaunching wrapper.
    expect(backpressurePlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node server.js',
    );

    // `authority` is the E2E-01..18 union (umbrella 21.4). Predicted
    // red of this pin today, before `authority` had a SPEC_BY_GROUP
    // entry: the group was already in GROUP_CATALOG (owner 29) and
    // missing from the implemented set, so
    // `types unknown and future groups` expected
    // `[3, '[qc:gm-two-player-campaign] NOT_IMPLEMENTED group=authority owner=29']`
    // and `buildRunPlan({ group: 'authority' })` threw the same
    // NOT_IMPLEMENTED. The plan pin plus implemented membership keep a
    // silent skip from looking like a pass.
    const authorityPlan = core.buildRunPlan({
      group: 'authority',
      runId: 'task-29-authority',
      repoRoot,
    });
    expect(authorityPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-authority.pack1.spec.ts',
      'e2e/gm-two-player-exactly-once.pack.spec.ts',
      'e2e/gm-two-player-fault.pack.spec.ts',
      'e2e/gm-two-player-token.pack.spec.ts',
      'e2e/gm-two-player-restart.pack.spec.ts',
      'e2e/gm-two-player-resilience.pack.spec.ts',
      'e2e/gm-two-player-authority-order.pack.spec.ts',
      'e2e/gm-two-player-authority-recovery.pack.spec.ts',
      '--workers=1',
    ]);
    // restart-pack, resilience-pack, and authority-recovery kill the
    // server, so the union uses the relaunching wrapper. Finding #102
    // (the union of respawning packs poisons later packs) applies here
    // as much as to `all`.
    expect(authorityPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node scripts/e2e/relaunching-server.mjs',
    );
    // The union runs unarmed, E2E-01/02 included, with no armed follow-up.
    expect(
      authorityPlan.environment.MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE,
    ).toBeUndefined();
    expect(authorityPlan.followUp).toBeUndefined();

    // `evidence-smoke` (E2E-78) runs the strict complete-bundle row and
    // nothing else. Predicted red of this pin before the SPEC_BY_GROUP
    // entry: buildRunPlan threw NOT_IMPLEMENTED group=evidence-smoke
    // owner=27, which is the state `node scripts/qc/
    // run-gm-two-player-campaign.mjs --group=evidence-smoke` was in on
    // main. Not a respawning group: the row closes its own contexts.
    const evidencePlan = core.buildRunPlan({
      group: 'evidence-smoke',
      runId: 'task-27-evidence-smoke',
      repoRoot,
    });
    expect(evidencePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-evidence.pack.spec.ts',
      '--workers=1',
    ]);
    expect(evidencePlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      faultSmokeServerCommand(core, repoRoot),
    );

    // `lifecycle-pack` (E2E-75). Predicted red before the catalog entry:
    // the name was in NEITHER GROUP_CATALOG nor SPEC_BY_GROUP, so
    // buildRunPlan threw UNKNOWN_GROUP - exit 2 on main, not the exit 3
    // a reserved-but-unimplemented name gives. Not respawning.
    const lifecyclePlan = core.buildRunPlan({
      group: 'lifecycle-pack',
      runId: 'task-22-lifecycle-pack',
      repoRoot,
    });
    expect(lifecyclePlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-lifecycle.pack.spec.ts',
      '--workers=1',
    ]);
    expect(lifecyclePlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      faultSmokeServerCommand(core, repoRoot),
    );

    // `conflict-pack` (E2E-77). Predicted red before the catalog entry:
    // the name was in NEITHER GROUP_CATALOG nor SPEC_BY_GROUP, so
    // buildRunPlan threw UNKNOWN_GROUP - exit 2 on main, not the exit 3
    // a reserved-but-unimplemented name gives. Not respawning.
    const conflictPlan = core.buildRunPlan({
      group: 'conflict-pack',
      runId: 'task-22-conflict-pack',
      repoRoot,
    });
    expect(conflictPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-conflict.pack.spec.ts',
      '--workers=1',
    ]);
    expect(conflictPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      faultSmokeServerCommand(core, repoRoot),
    );

    // `liveness-pack` (E2E-35/65). Not respawning.
    const livenessPlan = core.buildRunPlan({
      group: 'liveness-pack',
      runId: 'task-22-liveness-pack',
      repoRoot,
    });
    expect(livenessPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-liveness.pack.spec.ts',
      '--workers=1',
    ]);
    expect(livenessPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      faultSmokeServerCommand(core, repoRoot),
    );

    // `campaign` (E2E-38/54) kills the server, so it needs the wrapper.
    const campaignPlan = core.buildRunPlan({
      group: 'campaign',
      runId: 'task-32-campaign',
      repoRoot,
    });
    expect(campaignPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-campaign.pack.spec.ts',
      '--workers=1',
    ]);
    expect(campaignPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node scripts/e2e/relaunching-server.mjs',
    );

    // `all` is the union of every registered SPEC_BY_GROUP entry.
    // Predicted red of this pin today, before `all` had a SPEC_BY_GROUP
    // entry: the group was already in GROUP_CATALOG (owner 34) and
    // missing from the implemented set, so
    // `types unknown and future groups` expected
    // `[3, '[qc:gm-two-player-campaign] NOT_IMPLEMENTED group=all owner=34']`
    // and `buildRunPlan({ group: 'all' })` threw the same
    // NOT_IMPLEMENTED. The plan pin plus implemented membership keep a
    // silent skip from looking like a pass.
    const allPlan = core.buildRunPlan({
      group: 'all',
      runId: 'task-34-all',
      repoRoot,
    });
    expect(allPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-fixture.smoke.spec.ts',
      'e2e/gm-two-player-membership.smoke.spec.ts',
      'e2e/gm-two-player-authority.pack1.spec.ts',
      'e2e/gm-two-player-exactly-once.pack.spec.ts',
      'e2e/gm-two-player-fault.pack.spec.ts',
      'e2e/gm-two-player-token.pack.spec.ts',
      'e2e/gm-two-player-restart.pack.spec.ts',
      'e2e/gm-two-player-resilience.pack.spec.ts',
      'e2e/gm-two-player-authority-order.pack.spec.ts',
      'e2e/gm-two-player-authority-recovery.pack.spec.ts',
      'e2e/gm-two-player-privacy.pack.spec.ts',
      'e2e/gm-two-player-proposals.pack.spec.ts',
      'e2e/gm-two-player-performance.pack.spec.ts',
      'e2e/authority-privacy-three-context.spec.ts',
      'e2e/campaign-two-device-drive.spec.ts',
      'e2e/gm-two-player-failure.pack.spec.ts',
      'e2e/gm-two-player-cleanup-ownership.spec.ts',
      'e2e/gm-two-player-combat.pack1.spec.ts',
      'e2e/gm-two-player-rewind.pack.spec.ts',
      'e2e/gm-two-player-backpressure.pack.spec.ts',
      'e2e/gm-two-player-evidence.pack.spec.ts',
      'e2e/gm-two-player-lifecycle.pack.spec.ts',
      'e2e/gm-two-player-conflict.pack.spec.ts',
      'e2e/gm-two-player-liveness.pack.spec.ts',
      'e2e/gm-two-player-campaign.pack.spec.ts',
      '--grep-invert',
      '@E2E-19|@E2E-25',
      '--workers=1',
    ]);
    // privacy-pack is a member: its E2E-19/25 move to the armed
    // follow-up. authority-recovery is a member too, but runs unarmed only.
    expect(allPlan.followUp.args.slice(3)).toEqual([
      'e2e/gm-two-player-privacy.pack.spec.ts',
      '--grep',
      '@E2E-19|@E2E-25',
      '--workers=1',
    ]);
    expect(
      allPlan.followUp.environment.MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE,
    ).toBe('enabled');
    // restart-pack, resilience-pack, authority-recovery, campaign, and
    // the `authority` union are members, so the composite must use the
    // relaunching wrapper. `authority`'s eight specs already appear
    // earlier as leaf packs; the Set de-dup keeps each path once. A
    // future member that respawns stays covered by the "any member"
    // rule in the core.
    expect(allPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node scripts/e2e/relaunching-server.mjs',
    );
    // The main run is unarmed: the six privacy rows and E2E-01/02 run in
    // the production mode in `all` too.
    expect(
      allPlan.environment.MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE,
    ).toBeUndefined();
  });

  it('pins the armed/unarmed split to the nightly workflow, so the two cannot drift', () => {
    // Nightly Validation's e2e-full-shard matrix (3 shards) is the reference:
    // step A runs the suite unarmed through `run-ci-e2e.mjs --suite-set
    // nightly`, whose census excludes NIGHTLY_GREP_INVERT; step B (shard 1
    // only) runs the privacy spec with `--grep "<rows>"` under
    // MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE. A change to either side
    // without the other reds here.
    // A text read, not a YAML parse: under jest the `yaml` package resolves
    // to its browser ESM build. Each step block runs from its `- name:` line
    // to the next one.
    const workflowText = readFileSync(
      path.join(repoRoot, '.github/workflows/nightly-validation.yml'),
      'utf8',
    );
    const stepBlock = (name: string): string => {
      const at = workflowText.indexOf(`- name: ${name}`);
      expect(at).toBeGreaterThan(-1);
      const next = workflowText.indexOf('- name:', at + 1);
      return workflowText.slice(at, next === -1 ? undefined : next);
    };
    const stepA = stepBlock('Run full Playwright e2e suite');
    const stepB = stepBlock('Run journal-armed privacy rows (E2E-19, E2E-25)');
    // Step A runs a shard of the Nightly suite set, whose census exclusion
    // is NIGHTLY_GREP_INVERT in ci-e2e-plan.mjs (read as text, like the YAML).
    expect(stepA).toContain('run-ci-e2e.mjs --suite-set nightly');
    const invert = /export const NIGHTLY_GREP_INVERT = '([^']+)';/.exec(
      readFileSync(
        path.join(repoRoot, 'scripts/playwright/ci-e2e-plan.mjs'),
        'utf8',
      ),
    )?.[1];
    const armed = /--grep "([^"]+)"/.exec(stepB)?.[1];
    expect(invert).toBe(core.JOURNAL_ARMED_ROWS);
    expect(armed).toBe(core.JOURNAL_ARMED_ROWS);
    expect(stepB).toContain(core.PRIVACY_PACK_SPEC);
    // E2E-01/02 stay out of the armed step on both sides until the
    // journal-authority commit path has a process-exit-after-commit seam
    // (OPEN, C4): armed, their host death never fires.
    expect(stepB).not.toContain(core.AUTHORITY_RECOVERY_SPEC);
    expect(stepB).toMatch(
      /MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE: '?enabled'?/,
    );
    expect(stepA).not.toContain('MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE');
    const plan = core.buildRunPlan({
      group: 'privacy-pack',
      runId: 'nightly-pin-privacy',
      repoRoot,
    });
    expect(plan.args.slice(-3)).toEqual([
      '--grep-invert',
      core.JOURNAL_ARMED_ROWS,
      '--workers=1',
    ]);
    const all = core.buildRunPlan({
      group: 'all',
      runId: 'nightly-pin-all',
      repoRoot,
    });
    expect(all.followUp.args).toEqual(
      expect.arrayContaining([
        core.PRIVACY_PACK_SPEC,
        '--grep',
        core.JOURNAL_ARMED_ROWS,
      ]),
    );
    expect(all.followUp.args).not.toContain(core.AUTHORITY_RECOVERY_SPEC);
  });

  it('arms no main run in any group or union', () => {
    // Every implemented group's MAIN run is unarmed, unions included, as
    // the nightly's step A is: privacy-pack arms only its E2E-19/25
    // follow-up, and authority-recovery runs unarmed because under the
    // journal arm its host death never fires (no process-exit-after-commit
    // seam on the journal commit path; the same holds for E2E-06/15). A
    // union that re-arms a member (as `authority` and `all` once did) is
    // red here, as is a mutant that arms on `needsRespawn` or on any
    // authority-shaped name.
    const checked: string[] = [];
    for (const group of groups) {
      let plan: { environment: Record<string, string> };
      try {
        plan = core.buildRunPlan({
          group,
          runId: `u15b-non-arming-${group}`,
          repoRoot,
        });
      } catch (error) {
        if ((error as { code?: string }).code === 'NOT_IMPLEMENTED') continue;
        throw error;
      }
      checked.push(group);
      expect([
        group,
        plan.environment.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY,
        plan.environment.MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE,
      ]).toEqual([group, undefined, undefined]);
    }
    // The unions and every server-killing pack are among the checked.
    expect(checked).toEqual(
      expect.arrayContaining([
        'authority',
        'all',
        'authority-recovery',
        'restart-pack',
        'resilience-pack',
        'privacy-pack',
      ]),
    );
  });

  it('forwards the combat journal key from the Playwright webServer env', () => {
    // playwright.config.ts cannot be imported under jest cheaply: it is
    // an ESM TypeScript config that pulls in @playwright/test and
    // derives a per-run port and runtime directory at module load. This
    // is therefore a TEXT pin over the config source, and it is honest
    // about its limit - it proves the key name is forwarded under a
    // presence guard, not that Playwright actually spawned a server
    // with it. Only a real ladder run proves the latter, and this suite
    // runs none.
    const configSource = readFileSync(
      path.join(repoRoot, 'playwright.config.ts'),
      'utf8',
    );
    // The key name must appear; a forward that is dropped is red here.
    expect(configSource).toContain(
      'MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE',
    );
    // The guarded shape: `...(process.env.<KEY> ? { <KEY>:
    // process.env.<KEY> } : {})`. Whitespace-tolerant so the formatter
    // may rewrap, but an UNCONDITIONAL forward has no
    // `process.env.<KEY>` before the `?` and fails here.
    const guardedForward = (key: string) =>
      new RegExp(
        String.raw`\.\.\.\(\s*process\.env\.${key}\s*\?\s*\{\s*${key}\s*:\s*process\.env\.${key}\s*,?\s*\}\s*:\s*\{\s*\}\s*\)`,
      );
    expect(configSource).toMatch(
      guardedForward('MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE'),
    );
  });

  it('forwards and sets no campaign journal key from the config or the runner', () => {
    // U35d deleted the campaign journal fixture arm: the production flag
    // is on and no server code reads this key. The row lists every line of
    // the Playwright config and the two QC runner files that names the
    // key (comments included), and every implemented group whose planned
    // environment carries it. Both lists must be empty; one assertion
    // over both, so a failure prints every offending file:line and group.
    const campaignKey = 'MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY';
    const linesNamingTheKey = [
      'playwright.config.ts',
      'scripts/qc/gm-two-player-campaign-core.cjs',
      'scripts/qc/run-gm-two-player-campaign.mjs',
    ].flatMap((file) =>
      readFileSync(path.join(repoRoot, file), 'utf8')
        .split(/\r?\n/)
        .flatMap((line, index) =>
          line.includes(campaignKey)
            ? [`${file}:${index + 1}: ${line.trim()}`]
            : [],
        ),
    );
    const groupsSettingTheKey = Object.keys(core.REGISTERED_GROUPS).filter(
      (group) => {
        let plan: { environment: Record<string, string> };
        try {
          plan = core.buildRunPlan({
            group,
            runId: `u35h-no-campaign-key-${group}`,
            repoRoot,
          });
        } catch (error) {
          // A registered group with no plan yet has no environment to read.
          if ((error as { code?: string }).code === 'NOT_IMPLEMENTED') {
            return false;
          }
          throw error;
        }
        return campaignKey in plan.environment;
      },
    );
    expect({ linesNamingTheKey, groupsSettingTheKey }).toEqual({
      linesNamingTheKey: [],
      groupsSettingTheKey: [],
    });
  });

  it('archives the performance report inside the run-owned evidence root', () => {
    // Task 23.4 says the latency and memory JSON is archived WITH the
    // run. The evidence bundle writes under `test-results/gm-two-player/
    // <run-id>/`, and the same run-owned guard the databases use refuses
    // anything outside it - so a report written to a shared path, where
    // the next run would overwrite it, cannot pass.
    const root = path.join(repoRoot, 'test-results/gm-two-player');
    const owned = path.join(
      root,
      'task-23-performance',
      'controlled.latency.performance.json',
    );
    expect(core.assertRunOwnedPath(owned, 'task-23-performance', root)).toBe(
      path.resolve(owned),
    );
    expect(() =>
      core.assertRunOwnedPath(
        path.join(root, 'controlled.latency.performance.json'),
        'task-23-performance',
        root,
      ),
    ).toThrow(/FOREIGN_PATH/);
  });

  it('types unknown and future groups before browser startup', () => {
    const unknown = run(
      '--group=not-a-group',
      '--run-id=task-26-fixture-smoke',
    );
    expect([unknown.status, unknown.stderr.trim()]).toEqual([
      2,
      '[qc:gm-two-player-campaign] UNKNOWN_GROUP group=not-a-group',
    ]);
    const implemented = [
      'fixture-smoke',
      'membership-smoke',
      'smoke',
      'authority-pack1',
      'exactly-once-pack',
      'fault-pack',
      'token-pack',
      'restart-pack',
      'resilience-pack',
      'authority-order',
      'authority-recovery',
      'privacy-pack',
      'proposal-pack',
      'three-context-pack',
      'two-device-pack',
      // 21.4's E2E-01..18 union, 22.2's E2E-61..70 subset, 23.x's
      // performance pack, and the 22.4 `all` composite.
      'authority',
      'failure',
      'performance',
      'cleanup-ownership',
      'combat-pack1',
      'rewind-pack',
      'backpressure',
      // 22.3's E2E-78 complete-bundle row. `evidence-smoke` sat in
      // GROUP_CATALOG as owner 27 from the start and answered
      // NOT_IMPLEMENTED for the whole program; it leaves this loop only
      // now that a spec exists for it.
      'evidence-smoke',
      // 22.3's E2E-75 row. Never a reserved name, so before this change
      // it answered UNKNOWN_GROUP (exit 2), not NOT_IMPLEMENTED (exit 3).
      'lifecycle-pack',
      // 22.3's E2E-77 row. Same UNKNOWN_GROUP-before-registration shape.
      'conflict-pack',
      // E2E-35/65's rows.
      'liveness-pack',
      // E2E-38/54's ten missions.
      'campaign',
      'all',
    ];
    for (const group of groups.filter(
      (group) => !implemented.includes(group),
    )) {
      const result = run(`--group=${group}`, '--run-id=task-26-fixture-smoke');
      expect([result.status, result.stderr.trim()]).toEqual([
        3,
        `[qc:gm-two-player-campaign] NOT_IMPLEMENTED group=${group} owner=${core.REGISTERED_GROUPS[group]}`,
      ]);
    }
  });

  it.each(['../foreign', 'nested/run', 'contains spaces'])(
    'rejects unsafe run ID %j',
    (runId) => {
      const result = run('--group=fixture-smoke', `--run-id=${runId}`);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('INVALID_RUN_ID');
    },
  );

  it('pins the lifecycle-pack spec at two rows', () => {
    // `lifecycle-pack` maps to ONE spec file, so the plan pin above cannot
    // tell one row from two. Row B (pending and blocked, roadmap unit U1e)
    // joined row A inside that file, which is the whole shape of the split:
    // one group, one file, one `capturePosture`, two rows. A row deleted,
    // renamed, or drifted off the group tag would leave the plan pin green
    // and this one red, which is exactly the failure that pin cannot see.
    const specArg = core
      .buildRunPlan({
        group: 'lifecycle-pack',
        runId: 'task-22-lifecycle-pack-rows',
        repoRoot,
      })
      .args.find((arg: string) => arg.endsWith('.spec.ts'));
    expect(specArg).toBe('e2e/gm-two-player-lifecycle.pack.spec.ts');
    const specPath = path.join(repoRoot, String(specArg));
    const titles = Array.from(
      readFileSync(specPath, 'utf8').matchAll(/^test\('([^']+)'/gm),
      (match) => match[1],
    );
    expect(titles).toEqual([
      'E2E-75 lifecycle postures are distinct, announced and correctly gated @lifecycle-pack @E2E-75',
      'E2E-75 lifecycle postures pending and blocked are distinct, announced and correctly gated @lifecycle-pack @E2E-75',
    ]);
  });

  it('pins the conflict-pack spec at two rows', () => {
    const specArg = core
      .buildRunPlan({
        group: 'conflict-pack',
        runId: 'task-22-conflict-pack-rows',
        repoRoot,
      })
      .args.find((arg: string) => arg.endsWith('.spec.ts'));
    expect(specArg).toBe('e2e/gm-two-player-conflict.pack.spec.ts');
    const specPath = path.join(repoRoot, String(specArg));
    const titles = Array.from(
      readFileSync(specPath, 'utf8').matchAll(/^test\('([^']+)'/gm),
      (match) => match[1],
    );
    expect(titles).toEqual([
      'E2E-77 reachable conflict messages are actionable and leak-safe @conflict-pack @E2E-77',
      'E2E-77 seated non-host rewind commit is refused and leak-safe @conflict-pack @E2E-77',
    ]);
  });

  it('relays a non-zero Playwright status instead of reporting success', () => {
    // Any CI gate on this runner gates on the launcher's exit code, so a
    // launcher that normalised a failing Playwright run to 0 would make
    // every pack unfalsifiable. `--project` with no such project is the
    // cheapest non-zero Playwright status there is: it is refused during
    // project filtering, before the web server starts, so this row costs
    // seconds and boots nothing.
    const result = spawnSync(
      process.execPath,
      [
        path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
        'test',
        '--project=no-such-project-exists',
      ],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(result.stderr).toContain('no-such-project-exists');
    expect(result.status).not.toBe(0);
    expect(result.signal).toBeNull();
  });

  it('refuses foreign database paths', () => {
    const root = path.join(repoRoot, '.sisyphus/e2e-runtime');
    const owned = path.join(root, 'task-26-fixture-smoke', 'mekstation.db');
    expect(core.assertRunOwnedPath(owned, 'task-26-fixture-smoke', root)).toBe(
      path.resolve(owned),
    );
    expect(() =>
      core.assertRunOwnedPath(
        path.join(root, 'foreign', 'mekstation.db'),
        'task-26-fixture-smoke',
        root,
      ),
    ).toThrow(/FOREIGN_PATH/);
  });
  it('derives fixture ports outside the OS ephemeral port range', () => {
    // CI flake (43692 EADDRINUSE, PRs #1720/#1741): the fixed 37000-46999
    // band sits inside Linux's default ephemeral range (32768-60999), so
    // the kernel can transiently claim the "reserved" port out from under
    // this test's own bind. Every derived port must stay clear of that
    // range for the runIds this file actually pins, plus a couple of
    // synthetic ones to keep the contract from narrowing to a stale list.
    const runIds = [
      'task-26-membership-smoke',
      'task-21-authority-recovery',
      'task-26-foreign-listener',
      'task-26-fixture-smoke',
      'synthetic-port-range-check-a',
    ];
    for (const runId of runIds) {
      expect(core.deriveFixturePort(runId)).toBeLessThan(32768);
    }
  });
  it('refuses and preserves a ready foreign server on the fixture port', async () => {
    const runId = 'task-26-foreign-listener';
    const port = core.deriveFixturePort(runId);
    const server = net.createServer();
    await new Promise<void>((resolve, reject) =>
      server.once('error', reject).listen(port, resolve),
    );
    try {
      const result = run('--group=fixture-smoke', `--run-id=${runId}`);
      expect([result.status, server.listening]).toEqual([4, true]);
      expect(result.stderr).toContain(`PORT_IN_USE port=${port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it('plans HOSTNAME=127.0.0.1 for every implemented group whatever the shell exports', () => {
    // server.js:73-77 exits on any HOSTNAME but localhost/127.0.0.1, and
    // Playwright's webServer inherits the runner env, so a shell that
    // exports its machine name used to kill every group's server.
    const inherited = process.env.HOSTNAME;
    process.env.HOSTNAME = 'some-machine';
    try {
      const planned = Object.keys(core.REGISTERED_GROUPS).flatMap((group) => {
        try {
          const { environment } = core.buildRunPlan({
            group,
            runId: `u40-hostname-${group}`,
            repoRoot,
          });
          return [[group, { ...process.env, ...environment }.HOSTNAME]];
        } catch (error) {
          if ((error as { code?: string }).code === 'NOT_IMPLEMENTED')
            return [];
          throw error;
        }
      });
      expect(planned.length).toBeGreaterThan(20);
      expect(
        planned.filter(([, hostname]) => hostname !== '127.0.0.1'),
      ).toEqual([]);
    } finally {
      if (inherited === undefined) delete process.env.HOSTNAME;
      else process.env.HOSTNAME = inherited;
    }
  });
});

describe('runPlan server announcement', () => {
  // The port owner is a real listener in its own process, so the PID the
  // runner prints can be told apart from the runner's own.
  let owner: ChildProcess | undefined;
  let port = 0;
  beforeEach(async () => {
    owner = spawn(
      process.execPath,
      [
        '-e',
        "require('node:http').createServer().listen(0, '127.0.0.1', function () { process.stdout.write(this.address().port + '\\n'); });",
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    port = await new Promise<number>((resolve, reject) => {
      owner?.once('error', reject);
      owner?.stdout?.once('data', (chunk) => resolve(Number(String(chunk))));
    });
  });
  afterEach(() => {
    owner?.kill();
    owner = undefined;
  });

  // The real smoke plan with the Playwright command swapped for a child
  // that reports the HOSTNAME it received, pointed at the owner's port.
  const harness = `
const core = require('./scripts/qc/gm-two-player-campaign-core.cjs');
const plan = core.buildRunPlan({ group: 'smoke', runId: 'u40-announce', repoRoot: process.cwd() });
plan.command = process.execPath;
plan.args = ['-e', "console.log('CHILD_HOSTNAME=' + process.env.HOSTNAME); setTimeout(() => {}, 1000);"];
plan.environment.MEKSTATION_E2E_PORT = process.argv[1];
core.runPlan(plan, process.cwd()).then(
  (code) => console.log('RUN_PLAN_EXIT ' + code + ' RUNNER_PID ' + process.pid),
  (error) => console.log('RUN_PLAN_ERROR ' + JSON.stringify({ name: error.name, code: error.code, cause: error.cause && error.cause.code }) + ' RUNNER_PID ' + process.pid),
);`;
  const runHarness = (env: Partial<NodeJS.ProcessEnv>) =>
    spawnSync(process.execPath, ['-e', harness, String(port)], {
      cwd: repoRoot,
      encoding: 'utf8',
      // The child gets exactly this environment, NODE_ENV or not.
      env: env as NodeJS.ProcessEnv,
      timeout: 60_000,
    });
  const announcements = (stdout: string) =>
    [...stdout.matchAll(/^GM2P_SERVER port=(\d+) pid=(\d+)$/gm)].map(
      (match) => ({ port: Number(match[1]), pid: Number(match[2]) }),
    );

  it('prints one GM2P_SERVER line with the owned port and the PID that owns it', () => {
    const result = runHarness({ ...process.env, HOSTNAME: 'some-machine' });
    const runnerPid = Number(/RUNNER_PID (\d+)/.exec(result.stdout)?.[1]);
    expect({
      exit: /RUN_PLAN_EXIT (\d+)/.exec(result.stdout)?.[1],
      announcements: announcements(result.stdout),
      childHostname: /CHILD_HOSTNAME=(\S+)/.exec(result.stdout)?.[1],
      stderr: result.stderr,
    }).toEqual({
      exit: '0',
      announcements: [{ port, pid: owner?.pid }],
      childHostname: '127.0.0.1',
      stderr: '',
    });
    expect(runnerPid).not.toBe(owner?.pid);
  }, 60_000);

  it('throws MachineSnapshotError when the process enumeration tool is missing', () => {
    // An empty PATH hides powershell.exe (lsof off Windows) from the
    // resolver; the plan's own child is spawned by absolute path.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => key.toUpperCase() !== 'PATH',
      ),
    );
    const result = runHarness({ ...env, PATH: '' });
    expect({
      announcements: announcements(result.stdout),
      error: /RUN_PLAN_ERROR (\{.*\})/.exec(result.stdout)?.[1],
    }).toEqual({
      announcements: [],
      error: JSON.stringify({
        name: 'MachineSnapshotError',
        code: 'SNAPSHOT_UNAVAILABLE',
        cause: 'ENOENT',
      }),
    });
  }, 60_000);
});
