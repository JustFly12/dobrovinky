import { describe, expect, it } from 'vitest';
import { createRotation, createChangedRotation, jokesForSlots } from '../../lib/jokes/rotation';

describe('joke rotation', () => {
  it.each([0, 1, 2, 3, 4, 5, 299, 300])('preserves disjoint buckets and traversal fairness for %i members', (n) => {
    const ids = Array.from({ length: n }, (_, i) => `id-${i}`);
    const checkpoint = createRotation({ ids, revision: 'r', seed: 's', activationBucket: 10 });
    let previous: (string | null)[] = [];
    const seen = new Set<string>();
    for (let b = 10; b < 1018; b++) {
      const current = jokesForSlots(checkpoint, b, [0, 1]);
      const values = current.filter((id): id is string => id !== null);
      expect(new Set(values).size).toBe(values.length);
      expect(values.some((id) => previous.includes(id))).toBe(false);
      for (const id of values) {
        if (seen.has(id)) { expect(seen.size).toBe(n); seen.clear(); }
        seen.add(id);
      }
      previous = current;
    }
  });
  it('is deterministic, seeded, and preserves absolute positions across pages', () => {
    const input = { ids: Array.from({ length: 20 }, (_, i) => `${i}`), revision: 'r', seed: 'a', activationBucket: 0 };
    const before = structuredClone(input);
    const c = createRotation(input);
    expect(createRotation(input)).toEqual(c);
    expect(createRotation({ ...input, seed: 'b' })).not.toEqual(c);
    expect(jokesForSlots(c, 42, [1])).toEqual([jokesForSlots(c, 42, [0, 1])[1]]);
    expect(input).toEqual(before);
    expect(jokesForSlots(c, Number.MAX_SAFE_INTEGER, [0, 1])).toHaveLength(2);
  });
  it('replays a changed membership without withdrawn or previous-bucket IDs', () => {
    const input = { ids: ['a', 'b', 'new'], revision: 'next', seed: 's', activationBucket: 50,
      previousAppearances: { a: 49, b: 40, withdrawn: 49 }, previousBucket: ['a', 'withdrawn'] };
    const before = structuredClone(input);
    const c = createChangedRotation(input);
    expect(jokesForSlots(c, 50, [0, 1])).toEqual(['new', 'b']);
    expect(jokesForSlots(c, 51, [0, 1])).toEqual(['a', null]);
    expect(jokesForSlots(c, 51, [1])).toEqual([null]);
    expect(createChangedRotation(input)).toEqual(c);
    expect(input).toEqual(before);
  });
  it('rejects malformed inputs and checkpoints', () => {
    const base = { ids: ['a'], revision: 'r', seed: 's', activationBucket: 1 };
    expect(() => createRotation({ ...base, ids: ['a', 'a'] })).toThrow();
    expect(() => createRotation({ ...base, activationBucket: -1 })).toThrow();
    expect(() => jokesForSlots(createRotation(base), 0, [0])).toThrow();
    expect(() => jokesForSlots(createRotation(base), 1, [0, 0])).toThrow();
    expect(() => jokesForSlots(createRotation(base), 1, [2])).toThrow();
    expect(() => jokesForSlots({ ...createRotation(base), ring: ['a', 'a'] } as never, 1, [0])).toThrow();
    expect(() => createChangedRotation({ ...base, previousAppearances: { a: 1 }, previousBucket: [] })).toThrow();
  });
});
