/**
 * Read every body recipe in `bodies/` and the shared mating profiles. A new
 * prepared body is one JSON file here; no code changes.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  parseMountRecipe,
  parseProfiles,
  type IMatingProfile,
  type IMountRecipe,
} from './contract';
import profilesJson from './profiles.json';

export const BODY_DIRECTORY = join(__dirname, 'bodies');
export const PROFILES: readonly IMatingProfile[] = parseProfiles(profilesJson);

/** Asset id of an approval, unique across the whole pack. */
export const assetId = (recipe: IMountRecipe, label: string): string =>
  recipe.body.assetPrefix + '-' + label;

export function readBodyRecipe(file: string, draft = false): IMountRecipe {
  return parseMountRecipe(
    JSON.parse(readFileSync(file, 'utf8')),
    PROFILES,
    draft,
  );
}

/** All recipes in pack order. Body ids, pack positions and asset ids must
 * be unique, and each file must be named after its body. */
export function readBodyRecipes(
  directory = BODY_DIRECTORY,
  draft = false,
): IMountRecipe[] {
  const recipes = readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const recipe = readBodyRecipe(join(directory, name), draft);
      if (name !== recipe.body.id + '.json')
        throw Error(
          'Recipe ' + name + ' must be named ' + recipe.body.id + '.json',
        );
      return recipe;
    });
  const seen = new Set<string>();
  const once = (key: string) => {
    if (seen.has(key)) throw Error('Duplicate across body recipes: ' + key);
    seen.add(key);
  };
  for (const r of recipes) {
    once('body ' + r.body.id);
    once('pack order ' + r.body.packOrder);
    once('asset prefix ' + r.body.assetPrefix);
    for (const a of r.approvals) once('asset ' + assetId(r, a.label));
  }
  return recipes.sort((a, b) => a.body.packOrder - b.body.packOrder);
}
