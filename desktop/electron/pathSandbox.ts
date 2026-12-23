import * as fs from 'fs/promises';
import * as path from 'path';

export const PATH_OUTSIDE_SANDBOX_ERROR = 'Path outside sandbox root';

interface IResolveWithinSandboxOptions {
  readonly targetMustExist?: boolean;
}

export async function resolveWithinSandbox(
  filePath: string,
  allowedRoots: readonly string[],
  options: IResolveWithinSandboxOptions = {},
): Promise<string> {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Error(PATH_OUTSIDE_SANDBOX_ERROR);
  }

  const roots = await Promise.all(
    allowedRoots
      .filter((root) => root.trim().length > 0)
      .map((root) => resolveExistingOrAbsolute(root)),
  );
  if (roots.length === 0) {
    throw new Error(PATH_OUTSIDE_SANDBOX_ERROR);
  }

  const target = options.targetMustExist
    ? await fs.realpath(filePath)
    : await resolveWritableTarget(filePath);
  if (!roots.some((root) => isContainedByRoot(target, root))) {
    throw new Error(PATH_OUTSIDE_SANDBOX_ERROR);
  }
  return target;
}

async function resolveExistingOrAbsolute(value: string): Promise<string> {
  try {
    return await fs.realpath(value);
  } catch {
    return path.resolve(value);
  }
}

/**
 * Real location of a file that may not exist yet: its nearest existing parent
 * is resolved. A name that exists but cannot be resolved is refused, because
 * writing through a dangling symlink creates the file it points to.
 */
async function resolveWritableTarget(filePath: string): Promise<string> {
  const absolute = path.resolve(filePath);
  let current = absolute;
  while (true) {
    try {
      const realPath = await fs.realpath(current);
      return path.join(realPath, path.relative(current, absolute));
    } catch {
      if (await isPresent(current)) throw new Error(PATH_OUTSIDE_SANDBOX_ERROR);
      const parent = path.dirname(current);
      if (parent === current) return absolute;
      current = parent;
    }
  }
}

async function isPresent(filePath: string): Promise<boolean> {
  try {
    await fs.lstat(filePath);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

function isContainedByRoot(target: string, root: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  );
}
