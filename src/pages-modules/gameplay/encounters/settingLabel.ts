/** The words for a stored map setting: `light_woods` reads "Light Woods". */
export function settingLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
