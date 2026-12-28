// The warnings a release puts above its generated notes, and the release step
// that writes them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

const SCRIPT = 'scripts/ci/release-notes-warnings.mjs';
const script = path.resolve(SCRIPT);

/** A temporary checkout holding `files`, keyed by relative path. */
function checkout(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-notes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

const run = (cwd, tag) =>
  spawnSync(process.execPath, [script, tag], { cwd, encoding: 'utf8' });

const marked = (text) =>
  `<!-- release-notes:start -->\n${text}\n<!-- release-notes:end -->`;

test('prints the marked text of every file for the tag, and nothing else', (t) => {
  const root = checkout(t, {
    'docs/releases/v3.0.0.md': `Internal.\n${marked('First warning.')}\nHidden.\n${marked('Second warning.')}\n`,
    'docs/releases/v3.0.0-topology.md': marked('Third warning.'),
    'docs/releases/v3.0.0-rc.1.md': marked('Candidate only.'),
    'docs/releases/v3.0.01.md': marked('Another tag.'),
  });
  const result = run(root, 'v3.0.0');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.stdout,
    '## Read before installing\n\nThird warning.\n\nFirst warning.\n\nSecond warning.\n\n',
  );
});

test('prints nothing for a tag without a file', (t) => {
  for (const root of [
    checkout(t, { 'docs/releases/v3.0.0.md': marked('Warning.') }),
    checkout(t, {}),
  ]) {
    const result = run(root, 'v3.1.0');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
  }
});

test('fails when the file for the tag marks no text or leaves a mark open', (t) => {
  for (const text of [
    'A warning nobody marked.',
    '<!-- release-notes:start -->\nNever closed.',
    `${marked('Closed.')}\n<!-- release-notes:start -->\nNever closed.`,
  ]) {
    const result = run(
      checkout(t, { 'docs/releases/v3.0.0.md': text }),
      'v3.0.0',
    );
    assert.equal(result.status, 1, text);
    assert.match(result.stderr, /v3\.0\.0\.md/);
  }
});

test('the v2.2.0 notes cover home access, background downloads and the port, without internal text', () => {
  const result = run('.', 'v2.2.0');
  assert.equal(result.status, 0, result.stderr);
  for (const warning of [
    'Hosted matches may stop before the battle ends.',
    'same trusted network',
    'hosted battle or co-op campaign',
    'Home Network',
    'Settings → Appearance',
    'The desktop builds are unsigned.',
    'The desktop app starts downloading previews',
    'portable Windows app',
    'Awesome and Banshee',
    'Continue a battle from version 2.1.3.',
    'Do not expose the port through a reverse proxy or tunnel.',
    'copy your multiplayer matches before you replace MekStation',
    'node --input-type=module - < scripts/docker/keep-replays.mjs',
  ])
    assert.ok(result.stdout.includes(warning), warning);
  assert.doesNotMatch(
    result.stdout,
    /Release-note text for|acceptance playtest|Release publication|git tag|Fog of war is unavailable|server enforces loopback binding/,
  );
});

for (const [name, files, first] of [
  [
    'puts the warnings of the tag above the generated notes',
    {
      [SCRIPT]: null,
      'docs/releases/v3.0.0.md': marked('Do not expose the port.'),
    },
    '## Read before installing\n\nDo not expose the port.\n\nGENERATED',
  ],
  ['still writes the notes of a tag older than the script', {}, 'GENERATED'],
]) {
  test(
    `the release step ${name}`,
    { skip: process.platform === 'win32' },
    (t) => {
      const workflow = parse(
        fs.readFileSync('.github/workflows/release.yml', 'utf8'),
      );
      const step = workflow.jobs.release.steps.find(
        (candidate) => candidate.name === 'Generate release notes',
      );
      const root = checkout(t, {
        ...Object.fromEntries(
          Object.entries(files).map(([file, text]) => [
            file,
            text ?? fs.readFileSync(file, 'utf8'),
          ]),
        ),
        'commits.md': '- a commit\n',
        'bin/gh': '#!/bin/sh\necho \'{"body":"GENERATED"}\'\n',
      });
      fs.chmodSync(path.join(root, 'bin/gh'), 0o755);
      const result = spawnSync(
        'bash',
        ['-c', step.run.replaceAll('${{ github.repository }}', 'owner/repo')],
        {
          cwd: root,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`,
            CURRENT_TAG: 'v3.0.0',
            PREV_TAG: '',
            GITHUB_OUTPUT: path.join(root, 'output'),
          },
        },
      );
      assert.equal(result.status, 0, result.stderr);
      const notes = fs.readFileSync(
        path.join(root, 'release-notes.md'),
        'utf8',
      );
      assert.ok(notes.startsWith(first), notes);
    },
  );
}
