/**
 * The environment of the server without Next. Import this first: modules read
 * NODE_ENV and DATABASE_PATH while they load.
 *
 * NODE_ENV is always production, as in a built app, so nothing here can turn
 * on what production refuses (the `?seed=` dice seed). The `.env` files are the
 * ones Next loads in production, in its order: a variable that is already set
 * wins, then the first file that names it.
 *
 * Where the server listens is not read from them: the app settles that before
 * Next loads the files, so a file must not open this server to the network.
 */
import { existsSync } from 'node:fs';

const LISTENER_VARIABLES = ['HOSTNAME', 'PORT', 'MEKSTATION_CONTAINER_LISTEN'];

Object.assign(process.env, { NODE_ENV: 'production' });
const unsetListenerVariables = LISTENER_VARIABLES.filter(
  (name) => process.env[name] === undefined,
);

for (const file of [
  '.env.production.local',
  '.env.local',
  '.env.production',
  '.env',
]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

for (const name of unsetListenerVariables) delete process.env[name];
