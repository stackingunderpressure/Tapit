import { describe, it, expect } from 'vitest';
import { Wallet } from 'tapit-attest';
import { schnorr } from '@noble/curves/secp256k1';
import {
  fromHex,
  toHex,
  varint,
  parsePsbt,
  tapLeafHash,
  tapscriptSighash,
} from '@dynastytrust/bip341-psbt-signer';
import { signPsbtCosign } from './signPsbtCosign.ts';
import { spendUsesIdentityKey } from './identityKeySpend.ts';
import { accountPath, moneySigner } from '../money-key/moneyKey.ts';
import type { PsbtCosignSignRequest } from './types.ts';

const DESCRIPTOR = 'tr_multileaf(...)';

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}
function w32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = n & 0xff;
  b[1] = (n >> 8) & 0xff;
  b[2] = (n >> 16) & 0xff;
  b[3] = (n >> 24) & 0xff;
  return b;
}
function w64(n: bigint): Uint8Array {
  const b = new Uint8Array(8);
  for (let i = 0; i < 8; i++) b[i] = Number((n >> BigInt(8 * i)) & 0xffn);
  return b;
}
function kv(key: Uint8Array, value: Uint8Array): Uint8Array {
  return concat(varint(key.length), key, varint(value.length), value);
}

/**
 * Build a one-input, one-output PSBT whose sole taproot leaf script is
 * `<xOnlyPubkeyHex> OP_CHECKSIG` (0x20 <32 bytes> 0xac) -- a real,
 * minimal, verifiable script this specific key can sign for.
 */
function buildFixturePsbt(xOnlyPubkeyHex: string, origin?: { fingerprint: number; path: number[] }) {
  const script = concat(fromHex('20'), fromHex(xOnlyPubkeyHex), fromHex('ac'));
  const leafVersion = 0xc0;
  const txid = fromHex('11'.repeat(32));
  const scriptPubkey = concat(new Uint8Array([0x51, 0x20]), fromHex('22'.repeat(32)));

  const rawTx = concat(
    w32(2),
    varint(1),
    txid,
    w32(0),
    varint(0),
    w32(0xfffffffd),
    varint(1),
    w64(100000n),
    varint(scriptPubkey.length),
    scriptPubkey,
    w32(0),
  );
  const witnessUtxoValue = concat(w64(150000n), varint(scriptPubkey.length), scriptPubkey);
  const controlBlock = fromHex('c0' + '33'.repeat(32));
  const tapLeafScriptKey = concat(new Uint8Array([0x15]), controlBlock);
  const tapLeafScriptValue = concat(script, new Uint8Array([leafVersion]));

  const psbtBytes = concat(
    fromHex('70736274ff'),
    kv(new Uint8Array([0x00]), rawTx),
    new Uint8Array([0x00]),
    kv(new Uint8Array([0x01]), witnessUtxoValue),
    kv(tapLeafScriptKey, tapLeafScriptValue),
    ...(origin
      ? [
          kv(
            concat(new Uint8Array([0x16]), fromHex(xOnlyPubkeyHex)),
            concat(varint(1), tapLeafHash(script, leafVersion), new Uint8Array([origin.fingerprint >>> 24, (origin.fingerprint >>> 16) & 0xff, (origin.fingerprint >>> 8) & 0xff, origin.fingerprint & 0xff]), ...origin.path.map(w32)),
          ),
        ]
      : []),
    new Uint8Array([0x00]),
    new Uint8Array([0x00]),
  );
  return { psbtHex: toHex(psbtBytes), script, leafVersion };
}

function membershipAttestation(
  wallet: Wallet,
  leafScriptHex: string,
  threshold?: string,
) {
  return wallet.attest({
    kind: 'agreement',
    tier: 'high_stakes',
    subject: DESCRIPTOR,
    fields: {
      agreement_type: 'vault-membership',
      vault_descriptor: DESCRIPTOR,
      vault_name: 'Family Trust',
      role: 'founder',
      leaf_scripts: JSON.stringify([leafScriptHex]),
      ...(threshold !== undefined ? { high_value_threshold_sats: threshold } : {}),
    },
  });
}

function baseRequest(psbtHex: string): PsbtCosignSignRequest {
  return {
    v: 1,
    intent: 'psbt-cosign',
    origin: 'DynastyTrust',
    callback: 'https://dynastytrust.family/cb',
    psbt_hex: psbtHex,
    vault_context: { vault_descriptor: DESCRIPTOR, vault_name: 'Family Trust' },
  };
}


const K = new Uint8Array(32).map((_, i) => 255 - i);
const PATH = [...accountPath('bitcoin').nums, 0, 0];

describe('signPsbtCosign with the money key', () => {
  it('signs a vault leaf holding the money key, with a signature that checks', () => {
    const wallet = Wallet.generate();
    const money = moneySigner(K);
    const key = money.keyAt(PATH)!;
    const { psbtHex, script, leafVersion } = buildFixturePsbt(key, { fingerprint: money.fingerprint, path: PATH });
    const trail = membershipAttestation(wallet, toHex(script));
    const signed = parsePsbt(signPsbtCosign(wallet, [trail], baseRequest(psbtHex), true, K));
    const sig = signed.inputs[0]?.tapScriptSigs?.[0];
    expect(sig && toHex(sig.pubkey)).toBe(key);
    const sighash = tapscriptSighash(parsePsbt(psbtHex), 0, tapLeafHash(script, leafVersion), 0x00);
    expect(schnorr.verify(sig!.sig, sighash, fromHex(key))).toBe(true);
    // The identity key never appears: the coins are not linked to who you are on Nostr.
    expect(toHex(sig!.pubkey)).not.toBe(wallet.publicKey.toLowerCase());
  });

  it('will not sign without the backup key, for another fingerprint, or for a leaf the trail does not know', () => {
    const wallet = Wallet.generate();
    const money = moneySigner(K);
    const key = money.keyAt(PATH)!;
    const { psbtHex, script } = buildFixturePsbt(key, { fingerprint: money.fingerprint, path: PATH });
    const trail = membershipAttestation(wallet, toHex(script));
    expect(() => signPsbtCosign(wallet, [trail], baseRequest(psbtHex), true)).toThrow(/not a known signer/);
    const other = buildFixturePsbt(key, { fingerprint: (money.fingerprint + 1) >>> 0, path: PATH });
    expect(() => signPsbtCosign(wallet, [trail], baseRequest(other.psbtHex), true, K)).toThrow(/not a known signer/);
    const stranger = buildFixturePsbt(key, { fingerprint: money.fingerprint, path: PATH });
    const wrongTrail = membershipAttestation(wallet, '20' + '44'.repeat(32) + 'ac');
    expect(() => signPsbtCosign(wallet, [wrongTrail], baseRequest(stranger.psbtHex), true, K)).toThrow(/not a known signer/);
  });

  it('a path the request names but that is not this account is refused', () => {
    const wallet = Wallet.generate();
    const money = moneySigner(K);
    const key = money.keyAt(PATH)!;
    const bad = buildFixturePsbt(key, { fingerprint: money.fingerprint, path: [...accountPath('bitcoin').nums, 7, 0] });
    const trail = membershipAttestation(wallet, toHex(bad.script));
    expect(() => signPsbtCosign(wallet, [trail], baseRequest(bad.psbtHex), true, K)).toThrow(/not a known signer/);
  });
});

describe('signPsbtCosign on a per-vault branch of the money key', () => {
  it('signs a vault whose leaf holds account 7351\'s key, and that key is not account 0\'s', () => {
    const wallet = Wallet.generate();
    const money = moneySigner(K);
    const path = [...accountPath('bitcoin', 7351).nums, 0, 0];
    const key = money.keyAt(path)!;
    expect(key).not.toBe(money.keyAt(PATH));
    const { psbtHex, script, leafVersion } = buildFixturePsbt(key, { fingerprint: money.fingerprint, path });
    const trail = membershipAttestation(wallet, toHex(script));
    const signed = parsePsbt(signPsbtCosign(wallet, [trail], baseRequest(psbtHex), true, K));
    const sig = signed.inputs[0]?.tapScriptSigs?.[0];
    expect(sig && toHex(sig.pubkey)).toBe(key);
    const sighash = tapscriptSighash(parsePsbt(psbtHex), 0, tapLeafHash(script, leafVersion), 0x00);
    expect(schnorr.verify(sig!.sig, sighash, fromHex(key))).toBe(true);
  });
});

describe('the warning when a vault holds the Tapit ID key', () => {
  it('warns when the leaf names this wallet\'s ID key', () => {
    const wallet = Wallet.generate();
    const { psbtHex } = buildFixturePsbt(wallet.publicKey);
    expect(spendUsesIdentityKey(psbtHex, wallet.keyHistory)).toBe(true);
    expect(spendUsesIdentityKey(psbtHex, wallet.keyHistory.map((k) => k.toUpperCase()))).toBe(true);
  });
  it('stays quiet for a money-key vault, and for an unreadable request', () => {
    const wallet = Wallet.generate();
    const money = moneySigner(K);
    const { psbtHex } = buildFixturePsbt(money.keyAt(PATH)!, { fingerprint: money.fingerprint, path: PATH });
    expect(spendUsesIdentityKey(psbtHex, wallet.keyHistory)).toBe(false);
    expect(spendUsesIdentityKey('zz', wallet.keyHistory)).toBe(false);
  });
});
