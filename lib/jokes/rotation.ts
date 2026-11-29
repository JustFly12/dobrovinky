/** Pure rotation of opaque, already-approved IDs. Buckets and slots are absolute. */
export type RotationInput = { ids: readonly string[]; revision: string; seed: string; activationBucket: number };
export type ChangedRotationInput = RotationInput & { previousAppearances: Readonly<Record<string, number>>; previousBucket: readonly string[] };
export type RotationCheckpoint = Readonly<{
  version: 1; mode: 'ring' | 'queue'; revision: string; seed: string; activationBucket: number;
  ids: readonly string[]; ring: readonly (string | null)[]; previousBucket: readonly string[];
}>;
const validString = (s: unknown): s is string => typeof s === 'string' && s.length > 0;
const validBucket = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
function assertIds(ids: readonly string[]) {
  if (!Array.isArray(ids) || ids.some((id) => !validString(id)) || new Set(ids).size !== ids.length) throw new Error('Invalid IDs');
}
function validateInput(input: RotationInput) {
  if (!input || !validString(input.revision) || !validString(input.seed) || !validBucket(input.activationBucket)) throw new Error('Invalid rotation input');
  assertIds(input.ids);
}
// FNV-1a 64-bit with canonical string tie-break; no runtime randomness.
function hash(seed: string, id: string): bigint {
  let h = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(JSON.stringify([seed, id]))) h = BigInt.asUintN(64, (h ^ BigInt(byte)) * 1099511628211n);
  return h;
}
function order(ids: readonly string[], seed: string): string[] {
  return [...ids].sort((a, b) => { const x = hash(seed, a), y = hash(seed, b); return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0; });
}
function checkpoint(input: RotationInput, mode: 'ring' | 'queue', ring: (string | null)[], previousBucket: string[]): RotationCheckpoint {
  return Object.freeze({ version: 1 as const, mode, revision: input.revision, seed: input.seed, activationBucket: input.activationBucket,
    ids: Object.freeze([...input.ids].sort()), ring: Object.freeze(ring), previousBucket: Object.freeze(previousBucket) });
}
/** Initial fixed-membership ring. Retain this checkpoint for pinned cursors. */
export function createRotation(input: RotationInput): RotationCheckpoint {
  validateInput(input);
  const ring: (string | null)[] = order(input.ids, input.seed);
  while (ring.length < 4) ring.push(null);
  return checkpoint(input, 'ring', ring, []);
}
/** Membership change at a boundary. Appearance buckets must predate activation. */
export function createChangedRotation(input: ChangedRotationInput): RotationCheckpoint {
  validateInput(input);
  assertIds(input.previousBucket);
  if (input.previousBucket.length > 2 || !input.previousAppearances || typeof input.previousAppearances !== 'object' || Array.isArray(input.previousAppearances)) throw new Error('Invalid history');
  for (const [id, bucket] of Object.entries(input.previousAppearances)) if (!validString(id) || !validBucket(bucket) || bucket >= input.activationBucket) throw new Error('Invalid appearance');
  if (input.previousBucket.some((id) => !Object.hasOwn(input.previousAppearances, id) || input.previousAppearances[id] !== input.activationBucket - 1)) throw new Error('Invalid previous bucket');
  const tie = order(input.ids, input.seed);
  const ranked = [...tie].sort((a, b) => (Object.hasOwn(input.previousAppearances, a) ? input.previousAppearances[a] : -1) - (Object.hasOwn(input.previousAppearances, b) ? input.previousAppearances[b] : -1));
  return checkpoint(input, 'queue', ranked, [...input.previousBucket]);
}
function validateCheckpoint(c: RotationCheckpoint) {
  if (!c || c.version !== 1 || (c.mode !== 'ring' && c.mode !== 'queue')) throw new Error('Invalid checkpoint');
  validateInput(c);
  assertIds(c.previousBucket);
  if (c.previousBucket.length > 2 || !Array.isArray(c.ring)) throw new Error('Invalid checkpoint');
  const members = c.ring.filter((x): x is string => x !== null);
  assertIds(members);
  if (members.length !== c.ids.length || members.some((x) => !c.ids.includes(x))) throw new Error('Invalid checkpoint');
  if (c.mode === 'ring') {
    const expected = order(c.ids, c.seed);
    if (c.previousBucket.length || c.ring.length !== Math.max(c.ids.length, 4) || c.ring.slice(members.length).some((x) => x !== null) || c.ring.slice(0, members.length).some((x) => x === null) || members.some((x, i) => x !== expected[i])) throw new Error('Invalid ring');
  } else if (c.ring.length !== c.ids.length) throw new Error('Invalid queue');
}
/** Resolve absolute potential slot indexes 0 and 1, including omissions as null.
 * Queue replay belongs off the request path; persist/cache immutable blocks for readers.
 */
export function jokesForSlots(c: RotationCheckpoint, bucket: number, absoluteSlots: readonly number[]): (string | null)[] {
  validateCheckpoint(c);
  if (!validBucket(bucket) || bucket < c.activationBucket) throw new Error('Invalid bucket');
  assertSlots(absoluteSlots);
  if (c.mode === 'ring') {
    const start = (BigInt(bucket - c.activationBucket) * 2n) % BigInt(c.ring.length);
    return absoluteSlots.map((slot) => c.ring[Number((start + BigInt(slot)) % BigInt(c.ring.length))]);
  }
  const queue = [...c.ring] as string[];
  let previous = [...c.previousBucket];
  let result: (string | null)[] = [];
  for (let b = c.activationBucket; b <= bucket; b++) {
    result = draw(queue, previous);
    previous = result.filter((id): id is string => id !== null);
    if (b === bucket) break;
  }
  return absoluteSlots.map((slot) => result[slot]);
}

export const JOKE_BUCKET_MS = 600_000;
export const JOKE_AFTER_STORIES = Object.freeze([4, 14] as const);
export const JOKE_ROTATION_VERSION = 'bucket-blocks-v1';

export function assertSlots(slots: readonly number[]) {
  if (!Array.isArray(slots) || slots.some(slot => slot !== 0 && slot !== 1) ||
      new Set(slots).size !== slots.length) throw new Error('Invalid joke slots');
}

export function sequenceIndex(delta: number, prefixLength: number, cycleLength: number) {
  return delta < prefixLength ? delta : prefixLength + (delta - prefixLength) % cycleLength;
}

type BucketSlots = [string | null, string | null];

function draw(queue: string[], previous: string[]): BucketSlots {
  const next = (): string | null => {
    const index = queue.findIndex(id => !previous.includes(id));
    if (index < 0) return null;
    const [id] = queue.splice(index, 1);
    // Append after both draws, so the second slot cannot repeat the first.
    return id;
  };
  const first = next();
  const second = next();
  if (first !== null) queue.push(first);
  if (second !== null) queue.push(second);
  return [first, second];
}

/** Compile immutable one-bucket blocks off the request path. With >=4 members
 * the queue after the first draw always has two unblocked entries at its front.
 * The remaining queue therefore rotates by two. Smaller states cycle as well.
 */
export function compileRotation(checkpoint: RotationCheckpoint) {
  validateCheckpoint(checkpoint);
  const slotsByBucket: BucketSlots[] = [];
  if (checkpoint.mode === 'ring') {
    const ring = checkpoint.ring;
    const cycleLength = ring.length / (ring.length % 2 === 0 ? 2 : 1);
    for (let index = 0; index < cycleLength; index++) {
      slotsByBucket.push([ring[index * 2 % ring.length], ring[(index * 2 + 1) % ring.length]]);
    }
    return { prefixLength: 0, cycleLength, slotsByBucket };
  }
  const queue = [...checkpoint.ring] as string[];
  let previous = [...checkpoint.previousBucket];
  const seen = new Map<string, number>();
  for (let index = 0; index <= queue.length + 2; index++) {
    const key = JSON.stringify([queue, previous]);
    const repeat = seen.get(key);
    if (repeat !== undefined) return { prefixLength: repeat, cycleLength: index - repeat, slotsByBucket };
    seen.set(key, index);
    const slots = draw(queue, previous);
    slotsByBucket.push(slots);
    previous = slots.filter((id): id is string => id !== null);
  }
  throw new Error('Joke rotation cycle exceeded its bound');
}
