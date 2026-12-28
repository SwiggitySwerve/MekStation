import type { ServerMatchHost } from '../ServerMatchHost';

/** Creates the host and waits until its opening events are stored. */
export async function createPersistedHost(
  create: () => ServerMatchHost,
): Promise<ServerMatchHost> {
  const host = create();
  await host.whenOpeningSaved();
  return host;
}
