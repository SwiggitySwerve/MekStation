import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  auditDomainOwnership,
  IMPORT_BOUNDARY_RULES,
  RULES,
} from '../qc/check-domain-ownership';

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

describe('gameplay-view-model-boundary', () => {
  const view = 'src/components/gameplay/Board/BoardView.tsx';
  const boundaryHits = (files: Record<string, string>) =>
    auditDomainOwnership({ root: plant(files) }).filter(
      (v) => v.rule === 'gameplay-view-model-boundary',
    );

  it.each([
    [
      "import { GameEngine } from '@/engine/GameEngine';",
      'src/engine/GameEngine',
    ],
    [
      "import type { IWeapon } from '../../../simulation/ai/types';",
      'src/simulation/ai/types',
    ],
    [
      "import { isPhaseActivationEligible } from '@/utils/gameplay/gameSessionActivation';",
      'src/utils/gameplay/gameSessionActivation',
    ],
    [
      "type S = import('@/engine/InteractiveSession').InteractiveSession;",
      'src/engine/InteractiveSession',
    ],
    [
      "const { finalize } = await import('@/lib/combat/combatResolution');",
      'src/lib/combat/combatResolution',
    ],
    ["import { x } from '@/engine';", 'src/engine'],
  ])('rejects %s', (line, target) => {
    expect(boundaryHits({ [view]: `export {};\n${line}\n` })).toEqual([
      expect.objectContaining({
        file: view,
        line: 2,
        why: expect.stringContaining(`imports ${target}.`),
      }),
    ]);
  });

  it('reports a multi-line import on its from line', () => {
    const source = "import {\n  GameEngine,\n} from '@/engine/GameEngine';\n";
    expect(boundaryHits({ [view]: source })).toEqual([
      expect.objectContaining({ line: 3 }),
    ]);
  });

  it('accepts view-model, store, projection and package imports', () => {
    const source = [
      "import React from 'react';",
      "import type { IGameSession } from '@/types/gameplay';",
      "import { useGameplayStore } from '@/stores/useGameplayStore';",
      "import { projectX } from '@/utils/gameplay/tacticalMapProjection';",
      "import { hexDistance } from '@/utils/gameplay/hexMath';",
      "import { readDeltaExitReason } from '@/lib/combat/outcome/deltaExitReason';",
      "import { Sibling } from './Sibling';",
    ].join('\n');
    expect(boundaryHits({ [view]: source })).toEqual([]);
  });

  it('ignores comments, test files and files outside the gameplay views', () => {
    const line = "import { GameEngine } from '@/engine/GameEngine';";
    expect(
      boundaryHits({
        [view]: `// ${line}\nexport {};\n`,
        'src/components/gameplay/Board/BoardView.test.tsx': `${line}\n`,
        'src/components/gameplay/__tests__/helpers.ts': `${line}\n`,
        'src/components/multiplayer/Surface.tsx': `${line}\n`,
      }),
    ).toEqual([]);
  });

  it('allows a named exception only in its own file', () => {
    const [group] = IMPORT_BOUNDARY_RULES[0].exceptions;
    const [file, [target]] = Object.entries(group.imports)[0];
    const line = `import type { T } from '@/${target.slice('src/'.length)}';\n`;
    expect(boundaryHits({ [file]: line })).toEqual([]);
    expect(boundaryHits({ [view]: line })).toHaveLength(1);
  });

  it('exits 1 and names the rule and target on a planted tree', () => {
    const root = plant({
      [view]: "import { GameEngine } from '@/engine/GameEngine';\n",
    });
    const cli = runCli(['--root', root]);
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain(
      `${view}:1 [gameplay-view-model-boundary] imports src/engine/GameEngine.`,
    );
  });
});
