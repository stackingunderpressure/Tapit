import { describe, it, expect, vi } from 'vitest';

// jsdom has no IndexedDB: same idb stand-in as acceptVaultMembership.test.ts.
const store = new Map<string, unknown>();
vi.mock('../../shared/lib/idb.ts', () => ({
  idb: {
    get: async <T>(key: string): Promise<T | undefined> => store.get(key) as T | undefined,
    put: async (key: string, value: unknown): Promise<void> => {
      store.set(key, value);
    },
    delete: async (key: string): Promise<void> => {
      store.delete(key);
    },
  },
}));

import { Wallet } from 'tapit-attest';
import { isLetter, keepLetter, writeLetter } from './letterRecord.ts';
import { lettersInWallet } from './letters.ts';
import { routeFor } from '../transport/envelopeRoute.ts';

describe('letters of reference', () => {
  it('Jim writes Tom a letter; Tom keeps it and it shows as his letter', async () => {
    const jim = Wallet.generate();
    const tom = Wallet.generate();
    const letter = await writeLetter(jim, 'jim', null, tom.identity, 'I know Tom. He is who he says he is.', 'Worked together 3 years');
    expect(isLetter(letter)).toBe(true);
    expect(routeFor(letter, tom.identity)?.action).toBe('letter-receive');
    expect(routeFor(letter, Wallet.generate().identity)).toBeNull();
    await keepLetter(tom, 'tom', null, letter);
    const mine = lettersInWallet(await tom.holdings(), tom.keyHistory);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.fields).toEqual(expect.arrayContaining([{ name: 'statement', value: 'I know Tom. He is who he says he is.' }]));
    // Jim's own copy is not a letter in Jim's wallet: only he signed it.
    expect(lettersInWallet(await jim.holdings(), jim.keyHistory)).toHaveLength(0);
  });

  it('refuses a letter about someone else, or one that was changed', async () => {
    const jim = Wallet.generate();
    const tom = Wallet.generate();
    const pat = Wallet.generate();
    const aboutPat = await writeLetter(jim, 'jim', null, pat.identity, 'Pat is great.');
    await expect(keepLetter(tom, 'tom', null, aboutPat)).rejects.toThrow(/someone else/);
    const forTom = await writeLetter(jim, 'jim', null, tom.identity, 'Honest.');
    const edited = JSON.parse(JSON.stringify(forTom));
    const leaf = edited.claim.children.find((c: { name: string }) => c.name === 'statement');
    leaf.value = 'A saint.';
    await expect(keepLetter(tom, 'tom', null, edited)).rejects.toThrow(/signature/);
    await expect(writeLetter(jim, 'jim', null, tom.identity, '   ')).rejects.toThrow(/stand behind/);
  });
});
