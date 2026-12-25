// `npm start`: the built server, with its saves in the project folder.
//
// server.js works inside .next/standalone, so its default paths lie in a folder
// that every build deletes. Docker, the desktop app and the browser tests start
// server.js themselves and name their own paths.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { datedFolders, keepSavesOrExit } from './keep-saves.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);
const built = path.join(root, '.next', 'standalone');
const home = {
  DATABASE_PATH: path.join(root, 'data', 'mekstation.db'),
  MULTIPLAYER_DB_PATH: path.join(root, 'data', 'multiplayer-matches.db'),
  REPLAY_LIBRARY_ROOT: root,
};
const isSet = (name) => Boolean(process.env[name]);

function stop(message) {
  console.error(`[saves] ${message}`);
  process.exit(1);
}

/**
 * The variables the build's .env files set and the environment does not. Next
 * reads these files too, but only after server.js has started. This is its own
 * loader; everything it put into the environment is taken out again.
 */
function readEnvFiles() {
  // As server.js does; it decides which files count.
  process.env.NODE_ENV = 'production';
  const fromNext = createRequire(
    createRequire(import.meta.url).resolve('next/package.json'),
  );
  const { loadEnvConfig, resetEnv } = fromNext('@next/env');
  const { parsedEnv } = loadEnvConfig(built, false, {
    info() {},
    error: (message, cause) =>
      stop(
        `${message} in ${built}: ${cause.message}. It may say where your saved games are, so MekStation does not start without it.`,
      ),
  });
  resetEnv();
  return parsedEnv ?? {};
}

const fromFiles = readEnvFiles();
for (const name of Object.keys(home)) {
  if (!isSet(name) && fromFiles[name]) process.env[name] = fromFiles[name];
}

/** Where a set path lies inside the build folder; undefined when it does not. */
function placeInBuild(name) {
  if (!isSet(name)) return undefined;
  const relative = path.relative(built, path.resolve(built, process.env[name]));
  return relative.split(path.sep)[0] === '..' || path.isAbsolute(relative)
    ? undefined
    : relative;
}

/** A build moves the saves out of its folder. A path to the old place would then open an empty game. */
function stopIfMoved(name) {
  const place = placeInBuild(name);
  if (place === undefined || fs.existsSync(path.join(built, place))) return;
  const data = path.join(root, 'data');
  const moved = [
    path.join(root, place),
    ...datedFolders(data).map((dir) =>
      path.join(dir, path.relative('data', place)),
    ),
  ].filter((file) => fs.existsSync(file));
  if (moved.length === 0) return;
  stop(
    `${name} names ${path.join(built, place)}, but nothing is there: each build replaces that folder and moves the saved games out of it. MekStation does not start, because it would show an empty game. Set ${name} to the saved games you want:\n${moved.join('\n')}\nIt is set in your environment or in ${path.join(built, '.env')}, which each build copies from the .env in ${root}.`,
  );
}

// Somebody who names a path inside the build keeps working there, as before.
if (Object.keys(home).some((name) => placeInBuild(name) !== undefined)) {
  stopIfMoved('DATABASE_PATH');
  stopIfMoved('MULTIPLAYER_DB_PATH');
} else {
  keepSavesOrExit(root, {
    databases: !isSet('DATABASE_PATH') || !isSet('MULTIPLAYER_DB_PATH'),
    replays: !isSet('REPLAY_LIBRARY_ROOT'),
  });
  for (const [name, value] of Object.entries(home)) {
    if (!isSet(name)) process.env[name] = value;
  }
}

await import(pathToFileURL(path.join(built, 'server.js')).href);
