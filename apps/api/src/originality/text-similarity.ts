import { createHash } from 'node:crypto';

interface SimilarityMatch {
  readonly length: number;
  readonly tokens: readonly string[];
}

interface SuffixState {
  length: number;
  link: number;
  next: Map<string, number>;
}

export interface PreparedText {
  readonly compact: readonly string[];
  readonly cjk: readonly string[];
  readonly englishWords: readonly string[];
  readonly sentences: readonly string[];
}

const normalizeSurface = (value: string): string =>
  value.normalize('NFKC').toLocaleLowerCase('und');

const removeAllowlist = (value: string, allowlist: readonly string[]): string => {
  let result = value;
  for (const phrase of allowlist) {
    result = result.split(phrase).join(' ');
  }
  return result;
};

const normalizeComparable = (value: string): string =>
  value.replace(/[\p{P}\p{S}\s]+/gu, ' ').trim();

export const prepareAllowlist = (allowlist: readonly string[]): string[] =>
  [
    ...new Set(
      allowlist.map((phrase) => normalizeComparable(normalizeSurface(phrase))).filter(Boolean),
    ),
  ].sort((left, right) => right.length - left.length);

export const prepareText = (rawText: string, allowlist: readonly string[]): PreparedText => {
  const surface = normalizeSurface(rawText);
  const comparable = removeAllowlist(normalizeComparable(surface), allowlist);
  const compact = Array.from(comparable.replace(/\s+/gu, ''));
  const cjk = compact.filter((character) => /\p{Script=Han}/u.test(character));
  const englishWords =
    comparable.match(/\p{Script=Latin}[\p{Script=Latin}\p{Mark}\p{Number}]*/gu) ?? [];
  const sentences = surface
    .split(/[\r\n.!?。！？；;]+/gu)
    .map((sentence) =>
      removeAllowlist(normalizeComparable(sentence), allowlist).replace(/\s+/gu, ''),
    )
    .filter(Boolean);

  return { compact, cjk, englishWords, sentences };
};

const buildSuffixAutomaton = (reference: readonly string[]): SuffixState[] => {
  const states: SuffixState[] = [{ length: 0, link: -1, next: new Map() }];
  let last = 0;

  for (const token of reference) {
    const current = states.length;
    states.push({ length: states[last]!.length + 1, link: 0, next: new Map() });

    let cursor = last;
    while (cursor >= 0 && !states[cursor]!.next.has(token)) {
      states[cursor]!.next.set(token, current);
      cursor = states[cursor]!.link;
    }

    if (cursor < 0) {
      states[current]!.link = 0;
    } else {
      const target = states[cursor]!.next.get(token)!;
      if (states[cursor]!.length + 1 === states[target]!.length) {
        states[current]!.link = target;
      } else {
        const clone = states.length;
        states.push({
          length: states[cursor]!.length + 1,
          link: states[target]!.link,
          next: new Map(states[target]!.next),
        });

        while (cursor >= 0 && states[cursor]!.next.get(token) === target) {
          states[cursor]!.next.set(token, clone);
          cursor = states[cursor]!.link;
        }

        states[target]!.link = clone;
        states[current]!.link = clone;
      }
    }

    last = current;
  }

  return states;
};

export const longestCommonContiguous = (
  reference: readonly string[],
  candidate: readonly string[],
): SimilarityMatch => {
  if (reference.length === 0 || candidate.length === 0) {
    return { length: 0, tokens: [] };
  }

  const states = buildSuffixAutomaton(reference);
  let state = 0;
  let currentLength = 0;
  let bestLength = 0;
  let bestEnd = -1;

  candidate.forEach((token, index) => {
    while (state !== 0 && !states[state]!.next.has(token)) {
      state = states[state]!.link;
      currentLength = states[state]!.length;
    }

    const next = states[state]!.next.get(token);
    if (next === undefined) {
      state = 0;
      currentLength = 0;
    } else {
      state = next;
      currentLength += 1;
      if (currentLength > bestLength) {
        bestLength = currentLength;
        bestEnd = index;
      }
    }
  });

  return {
    length: bestLength,
    tokens: bestEnd < 0 ? [] : candidate.slice(bestEnd - bestLength + 1, bestEnd + 1),
  };
};

export const cjkNgramOverlap = (
  reference: readonly string[],
  candidate: readonly string[],
  size: number,
): { ratio: number; shared: number; fingerprint?: string } => {
  const makeNgrams = (tokens: readonly string[]) => {
    const values = new Set<string>();
    for (let index = 0; index <= tokens.length - size; index += 1) {
      values.add(tokens.slice(index, index + size).join(''));
    }
    return values;
  };

  const candidateNgrams = makeNgrams(candidate);
  if (candidateNgrams.size === 0) {
    return { ratio: 0, shared: 0 };
  }

  const referenceNgrams = makeNgrams(reference);
  const matches = [...candidateNgrams].filter((ngram) => referenceNgrams.has(ngram));
  return {
    ratio: matches.length / candidateNgrams.size,
    shared: matches.length,
    ...(matches.length > 0 ? { fingerprint: fingerprintMatch(matches.sort()) } : {}),
  };
};

export const fingerprintMatch = (tokens: readonly string[]): string =>
  createHash('sha256').update(tokens.join('\u0000')).digest('hex');
