/** The model is optional. A chassis can already be a complete, multi-word name. */
export function composeUnitName(chassis: string, model: string): string {
  return model ? `${chassis} ${model}` : chassis;
}
