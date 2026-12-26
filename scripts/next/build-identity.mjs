import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * What a command prints, or undefined when it fails or prints nothing.
 * @param {string} command
 * @returns {string | undefined}
 */
export function runCommand(command) {
  try {
    const output = execSync(command, { stdio: ['ignore', 'pipe', 'ignore'] });
    return output.toString().trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The number after the `+` in a build's version: the one the environment
 * names, else the commits up to this one, else 0.
 * @returns {string}
 */
export function buildNumberOf() {
  return (
    process.env.BUILD_NUMBER?.trim() ||
    process.env.GITHUB_RUN_NUMBER?.trim() ||
    runCommand('git rev-list --count HEAD') ||
    '0'
  );
}

/**
 * One digest over the names and contents of the files under `dir`, the same
 * on every operating system: .gitattributes keeps line endings, and names are
 * sorted with forward slashes. Undefined where the folder does not exist.
 * @param {string} dir
 * @param {RegExp} included tested against the name relative to `dir`
 * @param {RegExp} [excluded]
 * @returns {string | undefined}
 */
export function fingerprintFiles(dir, included, excluded) {
  if (!fs.existsSync(dir)) return undefined;
  const names = fs
    .readdirSync(dir, { recursive: true })
    .map((name) => String(name).replaceAll(path.sep, '/'))
    .filter((name) => included.test(name) && !excluded?.test(name))
    .sort();
  const all = createHash('sha256');
  for (const name of names) {
    const content = createHash('sha256')
      .update(fs.readFileSync(path.join(dir, name)))
      .digest('hex');
    all.update(`${name}\n${content}\n`);
  }
  return all.digest('hex');
}

/**
 * An environment variable, set from `read` when it is missing. Assigning
 * undefined to one would store the word "undefined".
 * @param {string} name
 * @param {() => string | undefined} read
 * @returns {string | undefined}
 */
function fromEnvironment(name, read) {
  const value = process.env[name] || read();
  if (value !== undefined) process.env[name] = value;
  return value;
}

/**
 * Digest of the rules engine's sources, or the one the environment names. A
 * script that joins a match by hand names it, as the browser does.
 * @param {string} root the repository
 * @returns {string | undefined}
 */
export function rulesFingerprintOf(root) {
  return fromEnvironment('NEXT_PUBLIC_RULES_FINGERPRINT', () =>
    fingerprintFiles(
      path.join(root, 'packages/engine/src'),
      /\.(ts|tsx|json)$/,
      /(^|\/)__[a-z]+__\/|\.test[.-]/,
    ),
  );
}

/**
 * What this build plays by, as environment variables: the rules engine's
 * sources and the unit and equipment catalog. The browser gets only the
 * first, to say it when it joins a match. Values already set are kept, so the
 * worker processes of one build do not read the files again.
 * @param {string} root the repository
 * @returns {Record<string, string | undefined>}
 */
export function buildIdentity(root) {
  return {
    NEXT_PUBLIC_RULES_FINGERPRINT: rulesFingerprintOf(root),
    CATALOG_FINGERPRINT: fromEnvironment('CATALOG_FINGERPRINT', () =>
      fingerprintFiles(path.join(root, 'public/data'), /\.json$/),
    ),
  };
}
