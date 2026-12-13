import { describe, expect, it } from 'vitest';
import { diffFields } from './config-diff.js';

interface Cfg {
  name: string;
  url: string;
  products: string[];
  logo: string | null;
}
const base: Cfg = { name: 'A', url: 'https://a.example', products: ['x', 'y'], logo: null };
const fields = ['name', 'url', 'products', 'logo'] as const;

describe('diffFields', () => {
  it('includes every field as new when before is null', () => {
    expect(diffFields<Cfg>(null, base, fields)).toEqual({
      name: { from: null, to: 'A' },
      url: { from: null, to: 'https://a.example' },
      products: { from: null, to: ['x', 'y'] },
      logo: { from: null, to: null },
    });
  });

  it('reports only changed fields', () => {
    expect(diffFields(base, { ...base, name: 'B' }, fields)).toEqual({ name: { from: 'A', to: 'B' } });
  });

  it('treats arrays with same items in different order as changed', () => {
    expect(diffFields(base, { ...base, products: ['y', 'x'] }, fields)).toEqual({
      products: { from: ['x', 'y'], to: ['y', 'x'] },
    });
  });

  it('omits arrays equal by content', () => {
    expect(diffFields(base, { ...base, products: ['x', 'y'] }, fields)).toEqual({});
  });

  it('only inspects the listed fields', () => {
    expect(diffFields(base, { ...base, name: 'B', url: 'z' }, ['name'])).toEqual({ name: { from: 'A', to: 'B' } });
  });
});
