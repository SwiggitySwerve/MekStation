/**
 * The model is optional. A chassis can already be a complete, multi-word name.
 * The unit files say "Unknown" for the first version of many Clan designs.
 */
export function composeUnitName(chassis: string, model: string): string {
  return model && model !== 'Unknown' ? `${chassis} ${model}` : chassis;
}
