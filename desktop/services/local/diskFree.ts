import { statfs } from 'node:fs/promises';

/** Bytes available to the current account on the destination volume. */
export async function diskFree(folder: string): Promise<number> {
  const { bavail, bsize } = await statfs(folder);
  return bavail * bsize;
}
