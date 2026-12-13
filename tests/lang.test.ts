import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keys(child, prefix ? `${prefix}.${key}` : key),
  );
}

const read = (lang: string) =>
  JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8')) as unknown;

describe('traductions', () => {
  it('en et fr ont les mêmes clés', () => {
    expect(keys(read('fr')).sort()).toEqual(keys(read('en')).sort());
  });
});
