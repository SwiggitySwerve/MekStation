import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import * as path from 'node:path';
const repoRoot = path.resolve(__dirname, '../..');
const runner = path.join(repoRoot, 'scripts/qc/run-gm-two-player-campaign.mjs');
const core = require('../qc/gm-two-player-campaign-core.cjs');
const groups =
  'fixture-smoke,membership-smoke,evidence-smoke,fault-smoke,smoke,authority-pack1,exactly-once-pack,token-pack,restart-pack,resilience-pack,authority-order,authority-recovery,privacy-pack,proposal-pack,three-context-pack,two-device-pack,authority,visibility,combat-pack1,rewind-pack,combat,campaign,failure,performance,cleanup-ownership,backpressure,lifecycle-pack,conflict-pack,liveness-pack,all,traceability,quality,manual-setup,scope'.split(
    ',',
  );
/** The server command a non-respawning implemented group is planned with. */
const plainServerCommand = (
  core: {
    buildRunPlan: (input: unknown) => { environment: Record<string, string> };
  },
  repoRoot: string,
): string =>
  core.buildRunPlan({
    group: 'token-pack',
    runId: 'task-21-token-pack-server',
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
    // No journal key: campaign genesis is live through the production flag.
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
    // Every other group keeps the plain server - the wrapper is the
    // exception, never the default.
    expect(plainServerCommand(core, repoRoot)).toBe('node server.js');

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
    // One run of the whole file, E2E-19 and E2E-25 included.
    expect(privacyPlan.args).toEqual([
      path.join(repoRoot, 'scripts/playwright/run-playwright.mjs'),
      'test',
      '--project=chromium',
      'e2e/gm-two-player-privacy.pack.spec.ts',
      '--workers=1',
    ]);
    expect(privacyPlan.environment).toMatchObject({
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
      plainServerCommand(core, repoRoot),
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
      plainServerCommand(core, repoRoot),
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
      plainServerCommand(core, repoRoot),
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
      plainServerCommand(core, repoRoot),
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
      '--workers=1',
    ]);
    // restart-pack, resilience-pack, authority-recovery, campaign, and
    // the `authority` union are members, so the composite must use the
    // relaunching wrapper. `authority`'s eight specs already appear
    // earlier as leaf packs; the Set de-dup keeps each path once. A
    // future member that respawns stays covered by the "any member"
    // rule in the core.
    expect(allPlan.environment.MEKSTATION_E2E_SERVER_COMMAND).toBe(
      'node scripts/e2e/relaunching-server.mjs',
    );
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

  // `visibility` is a reserved name, so an option that were accepted would end
  // in NOT_IMPLEMENTED and start no browser.
  it('rejects an option value by its whole text, past a second "="', () => {
    const runId = run('--group=visibility', '--run-id=abc=def');
    expect([runId.status, runId.stderr.trim()]).toEqual([
      2,
      '[qc:gm-two-player-campaign] INVALID_RUN_ID runId=abc=def',
    ]);
    const group = run('--group=visibility=x', '--run-id=abc');
    expect([group.status, group.stderr.trim()]).toEqual([
      2,
      '[qc:gm-two-player-campaign] UNKNOWN_GROUP group=visibility=x',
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
