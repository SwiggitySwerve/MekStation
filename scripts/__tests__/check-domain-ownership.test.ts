import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { auditDomainOwnership, RULES } from '../qc/check-domain-ownership';

const repoRoot = path.resolve(__dirname, '../..');
const checkerPath = path.join(repoRoot, 'scripts/qc/check-domain-ownership.ts');
/** Runs the checker the way the npm script does (tsx). */
const runCli = (args: string[], cwd?: string) =>
  spawnSync(process.execPath, ['--import', 'tsx', checkerPath, ...args], {
    cwd,
    encoding: 'utf8',
  });

/** One planted line per rule, at a path outside that rule's allowlist. */
const PLANTED: Record<string, { file: string; line: string }> = {
  'seat-writes-through-cas': {
    file: 'src/lib/multiplayer/server/ServerMatchHostLobbyIntents.ts',
    line: 'await ctx.store.updateMatchMetaIf(id, { expectedRevision: 1 }, patch);',
  },
  'auto-release-rule-callers': {
    file: 'src/lib/multiplayer/server/ServerMatchHost.ts',
    line: 'if (isAutoReleasableSpectatorSeat(seat, meta)) release(seat);',
  },
  'match-store-singleton': {
    file: 'src/pages/api/matches/index.ts',
    line: 'const store = new DurableMatchStore();',
  },
  'campaign-persistence-named-actions': {
    file: 'src/stores/campaign/useCampaignStore.actions.ts',
    line: "useCampaignPersistenceStore.setState({ saveState: 'saved' });",
  },
  'retired-mtf-importer': {
    file: 'src/services/conversion/index.ts',
    line: "export { MTFImportService } from './MTFImportService';",
  },
  'pause-frames-transport-only': {
    file: 'src/lib/events/replay/CombatVehicleBaselineSchemaPack.ts',
    line: "const kinds = ['MatchPaused'];",
  },
  'default-roller-seam': {
    file: 'src/engine/InteractiveSession.commands.ts',
    line: 'const roll = defaultD6Roller();',
  },
  'small-support-vehicle-threshold': {
    file: 'src/utils/construction/vehicle/supportWeight.ts',
    line: 'const small = unit.tonnage < 5;',
  },
  'vehicle-crew-formula': {
    file: 'src/stores/vehicleCrewDerivation.ts',
    line: 'const crew = Math.ceil(state.tonnage / 15);',
  },
};

function plant(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'domain-ownership-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

describe('check-domain-ownership', () => {
  it('has a planted violation for every rule', () => {
    expect(Object.keys(PLANTED).sort()).toEqual(RULES.map((r) => r.id).sort());
  });

  it.each(Object.entries(PLANTED))(
    '%s fires on a planted violation',
    (id, p) => {
      const root = plant({ [p.file]: `export {};\n${p.line}\n` });
      const hits = auditDomainOwnership({ root });
      expect(hits).toEqual([
        expect.objectContaining({ rule: id, file: p.file, line: 2 }),
      ]);
    },
  );

  it.each(Object.entries(PLANTED))(
    '%s ignores comments and test files',
    (_id, p) => {
      const testFile = p.file.replace(/\.ts$/, '.test.ts');
      const root = plant({
        [p.file]: `// ${p.line}\n/*\n${p.line}\n*/\nexport const note = 1;\n`,
        [testFile]: `${p.line}\n`,
      });
      expect(auditDomainOwnership({ root })).toEqual([]);
    },
  );

  it.each(
    RULES.filter((r) => r.allow.length > 0).map((r) => [r.id, r.allow[0]]),
  )('%s accepts its owner file', (id, owner) => {
    const root = plant({ [owner]: `${PLANTED[id].line}\n` });
    expect(auditDomainOwnership({ root })).toEqual([]);
  });

  it('reports zero violations on the repository and exits 0', () => {
    expect(auditDomainOwnership({ root: repoRoot })).toEqual([]);
    const cli = runCli([], repoRoot);
    expect(cli.status).toBe(0);
  });

  it('exits 1 and names the rule on a planted tree', () => {
    const p = PLANTED['match-store-singleton'];
    const root = plant({ [p.file]: `${p.line}\n` });
    const cli = runCli(['--root', root]);
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain('[match-store-singleton]');
  });
});
