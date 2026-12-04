import { describe, expect, it } from 'vitest';
import { keyToWords, readRecoveryKey } from './recoveryWords.ts';

const key = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256);
const hex = Array.from(key, (b) => b.toString(16).padStart(2, '0')).join('');

describe('recovery key as 24 words', () => {
  it('turns the key into 24 words and back, numbered or not', () => {
    const words = keyToWords(key);
    expect(words).toHaveLength(24);
    expect(readRecoveryKey(words.join(' '))).toEqual({ ok: true, kData: key });
    const numbered = words.map((w, i) => `${i + 1}. ${w}`).join('\n');
    expect(readRecoveryKey(numbered.toUpperCase())).toEqual({ ok: true, kData: key });
  });
  it('still accepts an old 64-character key', () => {
    expect(readRecoveryKey(hex.match(/.{8}/g)!.join(' '))).toEqual({ ok: true, kData: key });
  });
  it('catches a missing word, a misspelling, and a swapped pair', () => {
    const words = keyToWords(key);
    expect(readRecoveryKey(words.slice(1).join(' '))).toMatchObject({ ok: false, error: expect.stringMatching(/23 words/) });
    expect(readRecoveryKey([...words.slice(0, 23), 'zzzz'].join(' '))).toMatchObject({ ok: false, error: expect.stringMatching(/Not on the word list/) });
    const swapped = [...words];
    [swapped[3], swapped[4]] = [swapped[4]!, swapped[3]!];
    if (swapped[3] !== words[3]) expect(readRecoveryKey(swapped.join(' ')).ok).toBe(false);
  });
});
