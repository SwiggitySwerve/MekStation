type RegistryModule = typeof import('../MatchHostRegistry');

/** Loads MatchHostRegistry in a fresh module graph and returns its exports. */
export function loadRegistryModuleInNewGraph(): RegistryModule {
  let loaded: RegistryModule | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<RegistryModule>('../MatchHostRegistry');
  });
  if (!loaded) {
    throw new Error('isolated MatchHostRegistry load returned nothing');
  }
  return loaded;
}
