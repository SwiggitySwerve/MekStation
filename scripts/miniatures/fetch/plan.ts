/**
 * Which bundles a request needs, and whether the pack index agrees with the
 * manifests for them. Pure: no files or network.
 */
import {
  expectedBundles,
  galleryBundleName,
  mountBases,
  mountsBundleName,
  THUMBNAILS_BUNDLE,
  WEAPONS_BUNDLE,
} from './manifests';
import {
  PackCheckError,
  type IExpectedBundle,
  type IFetchPlan,
  type IFetchRequest,
  type IIndexBundle,
  type IPackIndex,
  type IPackManifests,
  type IPackMember,
} from './types';

export function planFetch(
  manifests: IPackManifests,
  request: IFetchRequest,
): IFetchPlan {
  const all = expectedBundles(manifests);
  const everything = request.bodies === null && !request.thumbnails;
  if (everything) return { everything, bundles: all };
  const wanted = new Set<string>();
  if (request.thumbnails) wanted.add(THUMBNAILS_BUNDLE);
  const bases = mountBases(manifests);
  for (const referenceId of request.bodies ?? []) {
    const body = manifests.bodies.find((b) => b.referenceId === referenceId);
    if (!body)
      throw new PackCheckError(
        `--bodies names "${referenceId}", which is not a gallery body referenceId`,
      );
    wanted.add(galleryBundleName(referenceId));
    const models = new Set(body.models.map((m) => m.id));
    for (const baseId of bases)
      if (models.has(baseId)) wanted.add(mountsBundleName(baseId));
    if (manifests.weapons.bodies.some((id) => models.has(id)))
      wanted.add(WEAPONS_BUNDLE);
  }
  return { everything, bundles: all.filter((b) => wanted.has(b.name)) };
}

const sameFile = (a: IPackMember, b: IPackMember): boolean =>
  a.path === b.path && a.bytes === b.bytes && a.sha256 === b.sha256;

function bundleErrors(
  bundle: IIndexBundle,
  expected: IExpectedBundle | undefined,
  manifestPaths: ReadonlyMap<string, IPackMember>,
): string[] {
  if (!expected)
    return [
      `index.json names ${bundle.name}, which the manifests do not define`,
    ];
  const errors: string[] = [];
  const count = Math.max(bundle.files.length, expected.files.length);
  for (let i = 0; i < count; i++) {
    const got = bundle.files[i];
    const want = expected.files[i];
    if (got && want && sameFile(got, want)) continue;
    if (!got) {
      errors.push(
        `${bundle.name} lacks ${want.path}, so no bundle supplies it`,
      );
      continue;
    }
    const known = manifestPaths.get(got.path);
    if (!known)
      errors.push(`${bundle.name}: ${got.path} is not a manifest file`);
    else if (!sameFile(got, known))
      errors.push(
        `${bundle.name}: ${got.path} does not match the manifest ` +
          `(${got.bytes} bytes ${got.sha256}, manifest ${known.bytes} bytes ${known.sha256})`,
      );
    else
      errors.push(
        `${bundle.name}: ${got.path} is out of place; expected ${want?.path ?? 'no more files'}`,
      );
  }
  const total = bundle.files.reduce((n, f) => n + f.bytes, 0);
  if (total !== bundle.rawBytes)
    errors.push(
      `${bundle.name} records ${bundle.rawBytes} raw bytes, but its members add up to ${total}`,
    );
  return errors;
}

/**
 * Check the index against the manifests. Every bundle in the index must be a
 * manifest bundle with exactly the manifest's members in order; every planned
 * bundle must be present. Returns the index entry for each planned bundle.
 */
export function checkIndex(
  index: IPackIndex,
  manifests: IPackManifests,
  plan: IFetchPlan,
): Map<string, IIndexBundle> {
  const expected = new Map(expectedBundles(manifests).map((b) => [b.name, b]));
  const manifestPaths = new Map(
    [...expected.values()].flatMap((b) =>
      b.files.map((f) => [f.path, f] as const),
    ),
  );
  const errors = index.bundles.flatMap((bundle) =>
    bundleErrors(bundle, expected.get(bundle.name), manifestPaths),
  );
  const entries = new Map(index.bundles.map((b) => [b.name, b]));
  for (const bundle of plan.bundles)
    if (!entries.has(bundle.name)) {
      const [first, ...rest] = bundle.files;
      errors.push(
        `No bundle supplies ${first?.path ?? 'its files'}` +
          (rest.length ? ` and ${rest.length} more` : '') +
          `: index.json lacks ${bundle.name}`,
      );
    }
  if (errors.length) throw new PackCheckError(errors.join('\n'));
  return new Map(plan.bundles.map((b) => [b.name, entries.get(b.name)!]));
}
