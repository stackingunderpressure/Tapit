import { HDKey } from '@scure/bip32';
import { entropyToMnemonic, mnemonicToSeedSync } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { schnorr } from '@noble/curves/secp256k1';

// The money key (operator, 2026-11-30: "Same 24 words"). Tapit's identity key
// signs records and speaks on Nostr; it must never be the key that moves
// coins, because a script-path spend puts its key on the blockchain and the
// identity key is the one the family knows you by. So the money key is a
// separate BIP-32 key, read from the SAME 24 recovery words treated as a
// standard BIP-39 seed (no extra passphrase), on the multisig path
// DynastyTrust uses for its own keys: m/48'/0'/0'/2' on Bitcoin. The words
// are the wallet's backup key (K_data), which never changes for the life of
// a wallet (saveWallet path 3 keeps it, so helper shares stay valid), so:
//   - nobody writes anything new down;
//   - a key rotation or a passphrase change leaves the money key alone;
//   - getting back in with helpers, or typing the words, brings it back;
//   - the same words open this key in Sparrow or Nunchuk if Tapit is gone.
// Hardened derivation: nobody holding the identity key, the xpub or any
// address can work out the link the other way.
//
// What this cannot protect: anyone with the 24 words, or with enough of
// your helpers' pieces to rebuild them, can also make this key. It is one
// signer of a vault, never the whole vault.
//
// The private key is made here, in memory, while Tapit is unlocked, and
// dropped after use. It is never stored, logged or sent. Only the xpub and
// fingerprint leave this file.

export type MoneyNetwork = 'bitcoin' | 'testnet' | 'signet';

const H = 0x80000000;

// One branch per vault (operator, 2026-12-02, after two test vaults put the
// same key on the blockchain through a key they shared): every vault
// starting its addresses from account 0 showed the same public key at its
// first address, so any two of a person's vaults could be tied together, and
// through any shared key to their Tapit ID. Each vault now gets its own
// account from the same 24 words: m/48'/coin'/<account>'/2', the account a
// random hardened number chosen when the key is handed over. Nothing to
// remember: a restored wallet cannot reuse a number it does not know, and
// the vault's descriptor carries the account for recovery. Vaults built on
// account 0 keep signing.

/** Highest account number handed out (hardened indexes stop at 2^31 - 1). */
export const MAX_ACCOUNT = 0x7fffffff;

/** A fresh random account for a new vault, never 0 (the old shared one). */
export function freshAccount(): number {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]! & MAX_ACCOUNT;
  return n === 0 ? 1 : n;
}

/** The account path, as numbers and as text, for a network and account. */
export function accountPath(network: MoneyNetwork, account = 0): { nums: number[]; text: string } {
  if (!Number.isInteger(account) || account < 0 || account > MAX_ACCOUNT) throw new Error('That is not a money-key account.');
  const coin = network === 'bitcoin' ? 0 : 1;
  return { nums: [48 + H, coin + H, account + H, 2 + H], text: `m/48'/${coin}'/${account}'/2'` };
}

const TEST_VERSIONS = { private: 0x04358394, public: 0x043587cf };

function master(kData: Uint8Array, network: MoneyNetwork): HDKey {
  if (kData.length !== 32) throw new Error('The recovery key must be 32 bytes.');
  const seed = mnemonicToSeedSync(entropyToMnemonic(kData, wordlist));
  return HDKey.fromMasterSeed(seed, network === 'bitcoin' ? undefined : TEST_VERSIONS);
}

const fpHex = (n: number) => n.toString(16).padStart(8, '0');

export interface MoneyKeyPublic {
  /** The master fingerprint, 8 hex characters. */
  fingerprint: string;
  /** e.g. m/48'/0'/0'/2' */
  path: string;
  /** The account's extended public key (xpub on Bitcoin). */
  xpub: string;
  /** What a vault app takes: [fingerprint/48'/0'/0'/2']xpub */
  descriptorKey: string;
}

/** The public half of the money key: safe to show, copy and share. */
export function moneyKeyPublic(kData: Uint8Array, network: MoneyNetwork = 'bitcoin', account = 0): MoneyKeyPublic {
  const m = master(kData, network);
  const { text } = accountPath(network, account);
  const node = m.derive(text);
  const fingerprint = fpHex(m.fingerprint);
  const xpub = node.publicExtendedKey;
  return { fingerprint, path: text, xpub, descriptorKey: `[${fingerprint}/${text.slice(2)}]${xpub}` };
}

/** Highest address index the money key will sign for (matches freshAddressLeaf.ts). */
export const MAX_MONEY_INDEX = 100_000;

/**
 * Signs for the money key, on any of its per-vault accounts: a request can
 * name a path, but the signer derives the key itself and refuses any path
 * that is not 48'/coin'/<hardened account>'/2'/branch/index with branch 0 or
 * 1. signPsbtCosign.ts still signs only a key it finds in the vault's script. The caller still decides
 * WHETHER to sign (signPsbtCosign's vault checks); this only answers "which
 * of my money keys is this, and here is its signature".
 */
export interface MoneySigner {
  /** Master fingerprint as a number, as PSBTs carry it. */
  fingerprint: number;
  /** The x-only key (hex) at a full path, or null when the path is not ours. */
  keyAt(path: readonly number[]): string | null;
  /** BIP-340 signature (64 bytes) over a sighash with the key at `path`. */
  sign(path: readonly number[], sighash: Uint8Array): Uint8Array;
}

export function moneySigner(kData: Uint8Array, network: MoneyNetwork = 'bitcoin'): MoneySigner {
  const m = master(kData, network);
  const { nums } = accountPath(network);
  const ours = (path: readonly number[]) =>
    path.length === 6 &&
    path[0] === nums[0] &&
    path[1] === nums[1] &&
    Number.isInteger(path[2]) &&
    path[2]! >= H &&
    path[2]! <= H + MAX_ACCOUNT &&
    path[3] === nums[3] &&
    (path[4] === 0 || path[4] === 1) &&
    Number.isInteger(path[5]) &&
    path[5]! >= 0 &&
    path[5]! <= MAX_MONEY_INDEX;
  const child = (path: readonly number[]) => {
    if (!ours(path)) return null;
    let k: HDKey = m;
    for (const n of path) k = k.deriveChild(n);
    return k;
  };
  return {
    fingerprint: m.fingerprint,
    keyAt(path) {
      const k = child(path);
      return k?.publicKey ? Array.from(k.publicKey.slice(1), (b) => b.toString(16).padStart(2, '0')).join('') : null;
    },
    sign(path, sighash) {
      const k = child(path);
      if (!k?.privateKey) throw new Error('That is not one of this wallet’s money keys.');
      return schnorr.sign(sighash, k.privateKey);
    },
  };
}
