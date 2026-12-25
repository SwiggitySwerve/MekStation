// `npm start`: the built server, with its saves in the project folder.
//
// server.js works inside .next/standalone, so its default paths lie in a folder
// that every build deletes. Docker, the desktop app and the browser tests start
// server.js themselves and name their own paths.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { keepSavesOrExit } from './keep-saves.mjs';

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

// Somebody who names a path inside the build keeps working there, as before.
const worksInBuild = Object.keys(home).some((name) => {
  if (!isSet(name)) return false;
  const relative = path.relative(built, path.resolve(built, process.env[name]));
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
});
if (!worksInBuild) {
  keepSavesOrExit(root, {
    databases: !isSet('DATABASE_PATH') || !isSet('MULTIPLAYER_DB_PATH'),
    replays: !isSet('REPLAY_LIBRARY_ROOT'),
  });
  for (const [name, value] of Object.entries(home)) {
    if (!isSet(name)) process.env[name] = value;
  }
}

await import(pathToFileURL(path.join(built, 'server.js')).href);
