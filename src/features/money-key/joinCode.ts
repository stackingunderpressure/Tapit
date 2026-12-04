import { sha256 } from '@noble/hashes/sha256';
import { schnorr } from '@noble/curves/secp256k1';
import type { Wallet } from 'tapit-attest';
import type { MoneyKeyPublic } from './moneyKey.ts';

// The join code (operator, 2026-11-30, "Yes I like flow"): one QR or one
// pasted line that hands a vault app BOTH halves it needs -- the money key,
// which goes into the vault, and this wallet's identity, which is only the
// Nostr address the vault app sends membership and signing requests to.
// The identity signs the pair, so the vault app knows the two really belong
// together and nobody can hand it their own identity with someone else's key.
//
// The code is shared with the vault app only. The link it carries (identity
// <-> money key) must never be published in the clear: that link is exactly
// what keeps the coins unlinked from who you are on Nostr.
//
// DynastyTrust's copy of the reader is apps/web/src/lib/tapit-join.ts; the
// parts marked SHARED stay the same in both.

// ---- SHARED with DynastyTrust (keep identical) ----
export const JOIN_PREFIX = 'tapit-money-key:';
export function joinMessage(identity: string, descriptorKey: string): Uint8Array {
  return sha256(new TextEncoder().encode(`tapit-money-key/v1|${identity.toLowerCase()}|${descriptorKey}`));
}
// ---- end SHARED ----

export interface JoinCode {
  v: 1;
  /** This wallet's identity (x-only, hex): the Nostr address only. */
  id: string;
  /** [fingerprint/48'/0'/0'/2']xpub */
  key: string;
  /** BIP-340 signature by `id` over joinMessage(id, key). */
  sig: string;
}

export function makeJoinCode(wallet: Wallet, money: MoneyKeyPublic): string {
  const id = wallet.publicKey.toLowerCase();
  const sig = wallet.signDigestAs(wallet.publicKey, joinMessage(id, money.descriptorKey));
  const code: JoinCode = { v: 1, id, key: money.descriptorKey, sig };
  return JOIN_PREFIX + JSON.stringify(code);
}

/** True when a join code's signature checks. For tests and a self-check. */
export function joinCodeChecks(text: string): boolean {
  if (!text.startsWith(JOIN_PREFIX)) return false;
  try {
    const c = JSON.parse(text.slice(JOIN_PREFIX.length)) as JoinCode;
    return c.v === 1 && schnorr.verify(c.sig, joinMessage(c.id, c.key), c.id);
  } catch {
    return false;
  }
}
