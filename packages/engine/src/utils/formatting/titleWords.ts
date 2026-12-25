/** A stored token as words in title case: `free-worlds-league` reads "Free Worlds League". */
export const titleWords = (token: string): string =>
  token
    .split(/[\s_-]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
