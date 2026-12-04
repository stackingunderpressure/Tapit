import type { Attestation, Wallet } from 'tapit-attest';
import {
  fromHex,
  toHex,
  parsePsbt,
  serializePsbt,
  tapLeafHash,
  tapscriptSighash,
} from '@dynastytrust/bip341-psbt-signer';
import {
  findVaultTrail,
  isKnownLeafScript,
  readVaultMembership,
  requiresCallbackConfirmation,
} from './vaultTrail.ts';
import { checkRangedKeys, isFreshAddressLeaf } from './freshAddressLeaf.ts';
import { changeProblem } from './spendOutputs.ts';
import { moneySigner, type MoneySigner } from '../money-key/moneyKey.ts';
import type { PsbtCosignSignRequest } from './types.ts';

// The core of Cut B's psbt-cosign intent — pure, no hold, no anchoring, no
// redirect, so it can be unit-tested directly (same reasoning as
// coSignEnvelope.ts for the cosign-existing intent). approveRequest.ts
// wraps this with the grant-building + window.location redirect.
//
// Every check here is the wallet's OWN verification, never delegated to
// the caller (risk register: "no rogue signing... the human tap is the
// last gate, not the only gate; the wallet does its own verification
// first"):
//   1. A verified vault-membership trail this wallet itself signed must
//      exist for the claimed vault. No trail, no signature -- ever.
//   2. Above the trail's configured threshold (or ALWAYS, if no threshold
//      is declared -- fail-closed), the caller must have already
//      confirmed the out-of-band callback ritual.
//   3. Only an input whose tapLeafScript BYTE-MATCHES a script this
//      wallet was told about in the trail gets signed, regardless of
//      what the request's vault_context claims.
//   4. The money key (money-key/moneyKey.ts, 2026-11-30) goes through the
//      SAME three checks. It is used only for a leaf with none of the
//      identity keys in it, only where the PSBT names a key with this
//      wallet's money fingerprint, and only after Tapit has derived that
//      key itself and found it in the script. The request's path is a hint
//      the signer re-derives, never a key it trusts.

export class PsbtCosignError extends Error {
  constructor(
    public readonly code: 'no_vault_trail' | 'callback_required' | 'unknown_leaf_script' | 'change_not_vault',
    message: string,
  ) {
    super(message);
  }
}

export function signPsbtCosign(
  wallet: Wallet,
  holdings: readonly Attestation[],
  request: PsbtCosignSignRequest,
  calloutConfirmed: boolean,
  /** The wallet's backup key, for the money key; absent, only identity keys sign. */
  moneyKData?: Uint8Array,
): string {
  const trail = findVaultTrail(
    holdings,
    request.vault_context.vault_descriptor,
    wallet.keyHistory,
  );
  if (!trail) {
    throw new PsbtCosignError(
      'no_vault_trail',
      'No verified vault-membership trail for this vault. Refusing to sign — this wallet does not recognize this vault.',
    );
  }

  const parsed = parsePsbt(request.psbt_hex);
  const totalOutSats = parsed.tx.outputs.reduce((sum, o) => sum + o.amount, 0n);
  if (requiresCallbackConfirmation(trail, totalOutSats) && !calloutConfirmed) {
    throw new PsbtCosignError(
      'callback_required',
      'This spend requires the out-of-band callback confirmation before signing.',
    );
  }

  // Every key this wallet has ever held, not just the active one. A
  // vault-membership leaf script is baked in permanently at whichever
  // key was active the day this wallet joined; rotating afterward must
  // not strand that leaf unsignable when the wallet still holds the
  // retired private key that authorizes it (2026-08-16, operator: "no
  // security reason it can't still authorize a signing with the old
  // key that was logged at vault joining... if you still have the
  // passphrase that encrypts it" — the retired key is already retained
  // encrypted at rest for exactly this kind of use, same as it always
  // was for decrypting old NIP-44 messages).
  const myKeys = wallet.keyHistory.map((k) => k.toLowerCase());
  // A fresh-address vault: its xpub keys, re-checked against the vault's
  // first-address scripts before they are trusted (freshAddressLeaf.ts).
  const membership = readVaultMembership(trail);
  const rangedKeys = membership.rangedKeys;
  if (rangedKeys.length) checkRangedKeys(rangedKeys, membership.leafScripts);
  // The change really comes back to the vault (DynastyTrust docs/tapit-
  // review-modes-build-note.md): checked in every review mode, before any
  // signature exists.
  const badChange = changeProblem(parsed, membership.changeScripts);
  if (badChange) {
    throw new PsbtCosignError('change_not_vault', `${badChange} Refusing to sign.`);
  }
  let money: MoneySigner | null = null;
  const moneyFor = () => (money ??= moneyKData ? moneySigner(moneyKData, membership.network ?? 'bitcoin') : null);
  let signedAny = false;

  for (let i = 0; i < parsed.inputs.length; i++) {
    const inp = parsed.inputs[i];
    if (!inp || !inp.tapLeafScript) continue;
    for (const leaf of inp.tapLeafScript) {
      const scriptHex = toHex(leaf.script);
      const scriptHexLower = scriptHex.toLowerCase();
      // Some key this wallet has ever held must actually appear in the
      // script AND the script must be one this wallet was told about
      // at vault-creation time — the vault_descriptor label alone is
      // never sufficient.
      const leafHash = tapLeafHash(leaf.script, leaf.leafVersion);
      const identityKey = myKeys.find((k) => scriptHexLower.includes(k));
      const moneyHit = identityKey ? null : moneyKeyIn(moneyFor(), inp.tapBip32Derivation, leafHash, scriptHexLower);
      if (!identityKey && !moneyHit) continue;
      // The exact first-address script, or -- for a fresh-address vault --
      // that script with its xpub keys derived at the address this input
      // names, rebuilt from this wallet's own signed membership.
      if (
        !isKnownLeafScript(trail, scriptHex) &&
        !isFreshAddressLeaf(leaf.script, membership.leafScripts, rangedKeys, inp.tapBip32Derivation)
      ) continue;

      const sighash = tapscriptSighash(parsed, i, leafHash, 0x00);
      const matchedKey = identityKey ?? moneyHit!.key;
      const sig = identityKey ? fromHex(wallet.signDigestAs(identityKey, sighash)) : moneyFor()!.sign(moneyHit!.path, sighash);
      const matchedKeyBytes = fromHex(matchedKey);

      if (!inp.tapScriptSigs) inp.tapScriptSigs = [];
      inp.tapScriptSigs = inp.tapScriptSigs.filter(
        (s) => !(toHex(s.pubkey) === matchedKey && toHex(s.leafHash) === toHex(leafHash)),
      );
      inp.tapScriptSigs.push({ pubkey: matchedKeyBytes, leafHash, sig });
      signedAny = true;
    }
  }

  if (!signedAny) {
    throw new PsbtCosignError(
      'unknown_leaf_script',
      'This key is not a known signer for any recognized leaf in this transaction. Refusing to sign.',
    );
  }

  return serializePsbt(parsed);
}

/**
 * The money key a leaf names, if any: a BIP 371 derivation carrying this
 * wallet's money fingerprint, for this leaf, whose key Tapit derives itself
 * and finds in the script. Anything else is not ours.
 */
function moneyKeyIn(
  money: MoneySigner | null,
  derivations: readonly { pubkey: Uint8Array; leafHashes: Uint8Array[]; fingerprint: number; path: number[] }[] | undefined,
  leafHash: Uint8Array,
  scriptHexLower: string,
): { key: string; path: number[] } | null {
  if (!money) return null;
  const leaf = toHex(leafHash);
  for (const d of derivations ?? []) {
    if (d.fingerprint >>> 0 !== money.fingerprint >>> 0) continue;
    if (d.leafHashes.length && !d.leafHashes.some((h) => toHex(h) === leaf)) continue;
    const key = money.keyAt(d.path);
    if (key && scriptHexLower.includes(key)) return { key, path: [...d.path] };
  }
  return null;
}
