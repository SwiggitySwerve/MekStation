import { build } from 'esbuild';
import fs from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';

import { SOURCE_ROOTS } from '../lib/package-roots.cjs';

function packageName(request) {
  const name = request.startsWith('@')
    ? request.split('/').slice(0, 2).join('/')
    : request.split('/')[0];
  if (!/^(?:@[\w-]+\/)?[\w-][\w.-]*$/.test(name)) {
    throw new Error(`Invalid runtime package request: ${request}`);
  }
  return name;
}

export function isOutside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return (
    path.isAbsolute(relative) ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`)
  );
}

/** Validate copied package trees once, rejecting escapes and directory cycles. */
export function createPackageSourcePreflight(root) {
  const checkout = fs.realpathSync.native(root);
  const validated = new Set();
  const active = new Set();
  function visit(source) {
    const real = fs.realpathSync.native(source);
    if (isOutside(checkout, real)) {
      throw new Error(`Runtime package source escapes checkout: ${source}`);
    }
    if (active.has(real)) {
      throw new Error(`Cyclic runtime package source: ${source}`);
    }
    if (validated.has(real)) return;
    if (fs.statSync(source).isDirectory()) {
      active.add(real);
      try {
        for (const entry of fs.readdirSync(source)) {
          visit(path.join(source, entry));
        }
      } finally {
        active.delete(real);
      }
    }
    validated.add(real);
  }
  return visit;
}

function findPackage(root, name, importer, preflightSource, optional = false) {
  // Resolve the installed directory, not package.json through exports: some
  // packages hide that subpath or expose only conditional/subpath entries.
  const resolver = createRequire(importer);
  for (const directory of resolver.resolve.paths(`${name}/package.json`) ??
    []) {
    // Ancestor and global folders are not part of the image.
    if (isOutside(root, directory)) break;
    const candidate = path.join(directory, name);
    if (!fs.existsSync(path.join(candidate, 'package.json'))) continue;
    if (
      fs.lstatSync(candidate).isSymbolicLink() ||
      isOutside(fs.realpathSync.native(root), fs.realpathSync.native(candidate))
    ) {
      throw new Error(
        `Linked runtime package ${name} is not supported: ${candidate}`,
      );
    }
    preflightSource(candidate);
    return candidate;
  }
  if (optional) return null;
  throw new Error(`Missing runtime package ${name} required by ${importer}`);
}

/** Whether every way to import a package reaches the same one file. */
function isPlainEntry(exports) {
  return !exports || typeof (exports['.'] ?? exports) === 'string';
}

/** Next preserves absolute checkout links and relative standalone links. */
export function collectTurbopackExternals(
  root,
  aliasRoot,
  standaloneDir,
  preflightSource = createPackageSourcePreflight(root),
) {
  if (!fs.existsSync(aliasRoot)) return [];
  const checkout = fs.realpathSync.native(root);
  const standalone = fs.realpathSync.native(standaloneDir);
  const packages = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        const linkedSource = fs.realpathSync.native(target);
        // On Linux, Next preserves ../../node_modules/<package>, which now
        // resolves into the traced image. Copy from its installed counterpart,
        // never from the traced copy or an arbitrary directory in the checkout.
        const inStandalone = !isOutside(standalone, linkedSource);
        const source = inStandalone
          ? path.join(root, path.relative(standalone, linkedSource))
          : linkedSource;
        if (
          isOutside(checkout, linkedSource) ||
          isOutside(path.join(root, 'node_modules'), source)
        ) {
          throw new Error(
            `Turbopack external source is outside installed packages: ${target}`,
          );
        }
        preflightSource(source);
        const manifestPath = path.join(source, 'package.json');
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        const name = packageName(manifest.name);
        if (
          fs.realpathSync.native(
            findPackage(root, name, manifestPath, preflightSource),
          ) !== fs.realpathSync.native(source)
        ) {
          throw new Error(
            `Turbopack external source does not match installed package ${name}: ${target}`,
          );
        }
        if (inStandalone) {
          preflightSource(linkedSource);
          const tracedManifest = JSON.parse(
            fs.readFileSync(path.join(linkedSource, 'package.json'), 'utf8'),
          );
          if (
            tracedManifest.name !== manifest.name ||
            typeof manifest.version !== 'string' ||
            tracedManifest.version !== manifest.version
          ) {
            throw new Error(
              `Turbopack external package identity mismatch: ${target}`,
            );
          }
        }
        packages.push({
          source,
          target,
          canForwardNativeEntry:
            fs.existsSync(path.join(source, 'binding.gyp')) &&
            manifest.type !== 'module' &&
            isPlainEntry(manifest.exports) &&
            path.extname(manifest.main ?? 'index.js') !== '.mjs',
        });
      } else if (entry.isDirectory()) {
        visit(target);
      }
    }
  }
  visit(aliasRoot);
  return packages.sort((a, b) => a.target.localeCompare(b.target));
}

// Packages server.js loads directly in an image.
export const runtimeLoaders = ['ws'];

// server.js loads the TypeScript sources through tsx in a checkout only; an
// image carries them prebuilt, so tsx and its compiler stay out of it.
const CHECKOUT_LOADER = 'tsx';

/** Bare package requests of server.js and the raw-TS graph it loads, plus the
 * loaders. Executes nothing and needs no physical install of the packages. */
export async function discoverRuntimeRequests(root, loaders) {
  const { metafile } = await bundleServerGraph(root);
  return [...runtimeRequests(metafile, loaders)].sort();
}

function bundleServerGraph(root) {
  return build({
    absWorkingDir: root,
    entryPoints: [path.join(root, 'server.js')],
    bundle: true,
    treeShaking: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
}

function runtimeRequests(metafile, loaders) {
  // Output imports exclude type-only declarations retained in input metadata.
  return new Set([
    ...loaders,
    ...Object.values(metafile.outputs).flatMap((output) =>
      output.imports
        .filter(
          (entry) =>
            entry.external &&
            !isBuiltin(entry.path) &&
            packageName(entry.path) !== CHECKOUT_LOADER,
        )
        .map((entry) => entry.path),
    ),
  ]);
}

/** Discover raw server imports without executing server.js or its TS modules. */
export async function collectRuntimePackages(
  root,
  loaders,
  preflightSource = createPackageSourcePreflight(root),
) {
  const server = path.join(root, 'server.js');
  const { metafile } = await bundleServerGraph(root);
  const requests = runtimeRequests(metafile, loaders);
  const directories = new Set();
  function visit(name, importer, optional = false) {
    // Next owns its own framework deployment and native dependencies. This
    // supplements the separate raw-TS server graph, not Next's trace.
    if (name === 'next') return;
    const directory = findPackage(
      root,
      name,
      importer,
      preflightSource,
      optional,
    );
    if (!directory || directories.has(directory)) return;
    directories.add(directory);
    const manifestPath = path.join(directory, 'package.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const optionalDependencies = manifest.optionalDependencies ?? {};
    for (const dependency of Object.keys({
      ...manifest.dependencies,
      ...optionalDependencies,
      ...manifest.peerDependencies,
    })) {
      packageName(dependency);
      visit(
        dependency,
        manifestPath,
        Object.hasOwn(optionalDependencies, dependency) ||
          (!Object.hasOwn(manifest.dependencies ?? {}, dependency) &&
            manifest.peerDependenciesMeta?.[dependency]?.optional === true),
      );
    }
  }

  for (const loader of loaders) visit(packageName(loader), server);
  for (const [input, metadata] of Object.entries(metafile.inputs)) {
    for (const entry of metadata.imports) {
      if (!entry.external || !requests.has(entry.path)) continue;
      const name = packageName(entry.path);
      visit(name, path.resolve(root, input));
    }
  }
  // The source roots and public already have owning copy boundaries. Supplement them with
  // imported repository files (for example catalog facts under scripts/).
  const copiedRoots = [...SOURCE_ROOTS, 'public'].map((directory) =>
    path.join(root, directory),
  );
  const files = Object.keys(metafile.inputs)
    .map((input) => path.resolve(root, input))
    .filter(
      (file) =>
        path.relative(root, file) !== 'server.js' &&
        copiedRoots.every((directory) => isOutside(directory, file)),
    )
    .sort();
  for (const file of files) preflightSource(file);
  return {
    requests: [...requests].sort(),
    files,
    // Parents first: replacing a package must not erase its nested versions.
    directories: [...directories].sort(
      (a, b) =>
        a.split(path.sep).length - b.split(path.sep).length ||
        a.localeCompare(b),
    ),
  };
}
