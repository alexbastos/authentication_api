import { describe, expect, it } from 'vitest';
import { slugify } from './slug.service.js';

describe('slugify', () => {
  it('lowercases, strips accents and punctuation and collapses separators', () => {
    expect(slugify('  João  da Silva!! ')).toBe('joao-da-silva');
  });

  it('falls back to "conta" when nothing usable remains', () => {
    expect(slugify('!!!')).toBe('conta');
    expect(slugify('')).toBe('conta');
  });

  it('only emits [a-z0-9-] without leading or trailing hyphens', () => {
    expect(slugify('Clínica Boa Vista — Unidade 2')).toBe('clinica-boa-vista-unidade-2');
    expect(slugify('Ação & Reação')).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it('never exceeds 60 characters and never ends with a hyphen after truncation', () => {
    const slug = slugify(`${'a'.repeat(59)} bcd ${'x'.repeat(80)}`);
    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug.endsWith('-')).toBe(false);
    expect(slugify('Ab '.repeat(50)).length).toBeLessThanOrEqual(60);
  });
});
