import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';

/**
 * The recovery key as 24 numbered words (operator, 2026-11-29: "how would the
 * person know to write down left to right or down the column ... it should
 * be bip words not numerical"). The key is the 32-byte backup-encryption key
 * (K_data); BIP-39 turns exactly 32 bytes into 24 words from the standard
 * English list, the last word carrying a checksum, so one wrong or misspelled
 * word is caught on the way back in instead of failing silently.
 *
 * These words unlock this wallet's backup, and since 2026-11-30 they are
 * also a standard BIP-39 seed: Tapit's Bitcoin signing key (money-key/
 * moneyKey.ts) comes from them at m/48'/0'/0'/2', so a Bitcoin wallet such
 * as Sparrow opens that same key from them. Guard them like a seed. Old keys
 * written as 64 hex characters are still accepted.
 */
export function keyToWords(kData: Uint8Array): string[] {
  if (kData.length !== 32) throw new Error('The recovery key must be 32 bytes.');
  return entropyToMnemonic(kData, wordlist).split(' ');
}

export type ReadKey = { ok: true; kData: Uint8Array } | { ok: false; error: string };

/** Read what someone typed back: 24 words (numbers, commas and line breaks ignored) or the old 64 hex characters. */
export function readRecoveryKey(input: string): ReadKey {
  const hex = input.replace(/[\s-]/g, '').toLowerCase();
  if (/^[0-9a-f]{64}$/.test(hex)) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return { ok: true, kData: bytes };
  }
  const words = input
    .toLowerCase()
    .replace(/[0-9]+[.)]?/g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (words.length !== 24) {
    return { ok: false, error: `That is ${words.length} word${words.length === 1 ? '' : 's'}. The recovery key is 24 words.` };
  }
  const unknown = words.filter((w) => !wordlist.includes(w));
  if (unknown.length) return { ok: false, error: `Not on the word list: ${unknown.slice(0, 3).join(', ')}. Check the spelling.` };
  const phrase = words.join(' ');
  if (!validateMnemonic(phrase, wordlist)) {
    return { ok: false, error: 'The words are all real but one is wrong or out of order. Check them against your paper.' };
  }
  return { ok: true, kData: mnemonicToEntropy(phrase, wordlist) };
}
