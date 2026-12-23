export const existsSync = (): boolean => false;
export const readFileSync = (): string => '';
export const join = (...args: string[]): string => args.join('/');
export const resolve = (...args: string[]): string => args.join('/');
export const dirname = (p: string): string => p;
