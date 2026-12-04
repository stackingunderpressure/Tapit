import { describe, expect, it } from 'vitest';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import { schnorr } from '@noble/curves/secp256k1';
import { Wallet, unwrapKData } from 'tapit-attest';
import { keyToWords } from '../recovery/recoveryWords.ts';
import { accountPath, freshAccount, MAX_ACCOUNT, moneyKeyPublic, moneySigner } from './moneyKey.ts';

const H = 0x80000000;
const K = new Uint8Array(32).map((_, i) => i * 7 + 3);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

describe('the money key', () => {
  it('is the standard BIP-39/BIP-32 key of the 24 words people write down', () => {
    // The words shown on the recovery screen, put through the ordinary
    // BIP-39 seed and BIP-32 path any Bitcoin wallet uses, give this key.
    const seed = mnemonicToSeedSync(keyToWords(K).join(' '));
    const elsewhere = HDKey.fromMasterSeed(seed);
    const pub = moneyKeyPublic(K);
    expect(pub.path).toBe("m/48'/0'/0'/2'");
    expect(pub.xpub).toBe(elsewhere.derive("m/48'/0'/0'/2'").publicExtendedKey);
    expect(pub.fingerprint).toBe(elsewhere.fingerprint.toString(16).padStart(8, '0'));
    expect(pub.xpub.startsWith('xpub')).toBe(true);
    expect(pub.descriptorKey).toBe(`[${pub.fingerprint}/48'/0'/0'/2']${pub.xpub}`);
  });

  it('signs at a vault address and the signature checks against that address key', () => {
    const s = moneySigner(K);
    const path = [...accountPath('bitcoin').nums, 0, 5];
    const x = s.keyAt(path)!;
    const elsewhere = HDKey.fromMasterSeed(mnemonicToSeedSync(keyToWords(K).join(' '))).derive("m/48'/0'/0'/2'/0/5");
    expect(x).toBe(hex(elsewhere.publicKey!.slice(1)));
    const msg = new Uint8Array(32).fill(9);
    expect(schnorr.verify(s.sign(path, msg), msg, x)).toBe(true);
  });

  it('refuses any path that is not this account, branch 0 or 1', () => {
    const s = moneySigner(K);
    const acct = accountPath('bitcoin').nums;
    expect(s.keyAt([...acct, 2, 0])).toBeNull();
    expect(s.keyAt([...acct, 0])).toBeNull();
    expect(s.keyAt([86 + H, H, H, 0, 0])).toBeNull();
    expect(s.keyAt([...acct, 0, 100_001])).toBeNull();
    expect(s.keyAt([48 + H, 1 + H, H, 2 + H, 0, 0])).toBeNull(); // a test-network path on a Bitcoin key
    expect(() => s.sign([...acct, 2, 0], new Uint8Array(32))).toThrow();
  });

  it('gives each vault its own branch: a different key at every vault\'s first address, same 24 words', () => {
    const seed = mnemonicToSeedSync(keyToWords(K).join(' '));
    const elsewhere = HDKey.fromMasterSeed(seed);
    const a = moneyKeyPublic(K, 'bitcoin', 7351);
    expect(a.path).toBe("m/48'/0'/7351'/2'");
    expect(a.xpub).toBe(elsewhere.derive("m/48'/0'/7351'/2'").publicExtendedKey);
    expect(a.fingerprint).toBe(moneyKeyPublic(K).fingerprint); // the read-aloud stays the same
    const s = moneySigner(K);
    const first = (acct: number) => s.keyAt([...accountPath('bitcoin', acct).nums, 0, 0]);
    expect(first(7351)).not.toBe(first(0));
    expect(first(7351)).not.toBe(first(7352));
    expect(first(7351)).toBe(hex(elsewhere.derive("m/48'/0'/7351'/2'/0/0").publicKey!.slice(1)));
  });

  it('signs on a per-vault branch, but never an unhardened or out-of-range account', () => {
    const s = moneySigner(K);
    const path = [...accountPath('bitcoin', 42).nums, 1, 3];
    const sig = s.sign(path, new Uint8Array(32).fill(1));
    expect(schnorr.verify(sig, new Uint8Array(32).fill(1), s.keyAt(path)!)).toBe(true);
    expect(s.keyAt([48 + H, H, 42, 2 + H, 0, 0])).toBeNull(); // account not hardened
    expect(s.keyAt([48 + H, H, H + 42, 2 + H + 1, 0, 0])).toBeNull(); // not script type 2
    expect(() => accountPath('bitcoin', MAX_ACCOUNT + 1)).toThrow();
    expect(() => accountPath('bitcoin', -1)).toThrow();
  });

  it('hands out a fresh account each time, never the shared account 0', () => {
    const seen = new Set(Array.from({ length: 50 }, () => freshAccount()));
    expect(seen.size).toBeGreaterThan(45);
    for (const n of seen) expect(n > 0 && n <= MAX_ACCOUNT).toBe(true);
  });

  it('test networks use coin 1 and tpub', () => {
    expect(moneyKeyPublic(K, 'testnet')).toMatchObject({ path: "m/48'/1'/0'/2'" });
    expect(moneyKeyPublic(K, 'testnet').xpub.startsWith('tpub')).toBe(true);
  });

  it('survives an ordinary save: the backup key, and so the money key, stay the same', async () => {
    const w = Wallet.generate();
    const first = await w.exportRecoverable('pass-phrase-one');
    const again = await w.exportRecoverableReuseKData(first.blob, 'pass-phrase-one');
    expect(moneyKeyPublic(unwrapKData(again.blob, 'pass-phrase-one')).xpub).toBe(moneyKeyPublic(first.kData).xpub);
  });

  it('is not the identity key, and a different wallet has a different money key', () => {
    const w = Wallet.generate();
    const other = new Uint8Array(32).fill(1);
    const a = moneySigner(K).keyAt([...accountPath('bitcoin').nums, 0, 0]);
    expect(a).not.toBe(w.publicKey);
    expect(moneySigner(other).keyAt([...accountPath('bitcoin').nums, 0, 0])).not.toBe(a);
  });
});

describe('the join code', () => {
  it('carries the money key and the identity, signed by the identity', async () => {
    const { makeJoinCode, joinCodeChecks, JOIN_PREFIX } = await import('./joinCode.ts');
    const w = Wallet.generate();
    const money = moneyKeyPublic(K);
    const code = makeJoinCode(w, money);
    expect(code.startsWith(JOIN_PREFIX)).toBe(true);
    const body = JSON.parse(code.slice(JOIN_PREFIX.length));
    expect(body).toMatchObject({ v: 1, id: w.publicKey.toLowerCase(), key: money.descriptorKey });
    expect(joinCodeChecks(code)).toBe(true);
    // Someone else's key under this identity does not check.
    const swapped = JOIN_PREFIX + JSON.stringify({ ...body, key: moneyKeyPublic(new Uint8Array(32).fill(5)).descriptorKey });
    expect(joinCodeChecks(swapped)).toBe(false);
  });
});

describe('the join message', () => {
  it('matches the value DynastyTrust pins (scripts/test-tapit-join.mjs), so the two copies agree', async () => {
    const { joinMessage } = await import('./joinCode.ts');
    expect(hex(joinMessage('aa'.repeat(32), "[00000000/48'/0'/0'/2']xpubKAT"))).toBe('068c46f735a33116437404569fdb926de68286fb42c3b83b22ce24999e0ae9a1');
  });
});
