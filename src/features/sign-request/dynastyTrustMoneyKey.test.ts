import { describe, expect, it } from 'vitest';
import { Wallet } from 'tapit-attest';
import { schnorr } from '@noble/curves/secp256k1';
import { fromHex, toHex, parsePsbt, tapLeafHash, tapscriptSighash } from '@dynastytrust/bip341-psbt-signer';
import { signPsbtCosign } from './signPsbtCosign.ts';
import { moneyKeyPublic } from '../money-key/moneyKey.ts';
import fixture from './fixtures/dynastytrust-money-key-spend.json';

// The two apps agree (2026-11-30). The PSBT in the fixture was built by
// DynastyTrust's REAL in-process compiler (its scripts/make-tapit-money-key-
// fixture.mjs) for a signet vault whose first founder is a Tapit money key,
// with the key origin DynastyTrust attaches. Tapit, holding only the same
// test backup key and a membership naming the compiler's founders script,
// must recognise its key and sign -- and the signature must check.

const kData = fromHex(fixture.kDataHex);
const DESCRIPTOR = 'tr_multileaf(dynastytrust-fixture)';

function membership(wallet: Wallet, scripts: string[]) {
  return wallet.attest({
    kind: 'agreement',
    tier: 'high_stakes',
    subject: DESCRIPTOR,
    fields: {
      agreement_type: 'vault-membership',
      vault_descriptor: DESCRIPTOR,
      vault_name: 'Family',
      role: 'founder',
      leaf_scripts: JSON.stringify(scripts),
      network: 'signet',
    },
  });
}

const request = (psbtHex: string) => ({
  v: 1 as const,
  intent: 'psbt-cosign' as const,
  origin: 'DynastyTrust',
  callback: 'https://dynastytrust.family/cb',
  psbt_hex: psbtHex,
  vault_context: { vault_descriptor: DESCRIPTOR, vault_name: 'Family' },
});

describe('a DynastyTrust-built spend with a Tapit money key', () => {
  it('Tapit derives the same key DynastyTrust put in the vault', () => {
    const pub = moneyKeyPublic(kData, 'signet');
    expect(pub.fingerprint).toBe(fixture.fingerprint);
    expect(pub.path).toBe("m/48'/1'/0'/2'");
  });

  it('Tapit signs it with the money key, and the signature checks', () => {
    const wallet = Wallet.generate();
    const trail = membership(wallet, [fixture.leaf_scripts.founders_now]);
    const signed = parsePsbt(signPsbtCosign(wallet, [trail], request(fixture.psbt_hex), true, kData));
    const input = signed.inputs[0]!;
    const sig = input.tapScriptSigs?.[0];
    const xOnly = fixture.tapitKey.slice(2);
    expect(sig && toHex(sig.pubkey)).toBe(xOnly);
    const leaf = parsePsbt(fixture.psbt_hex).inputs[0]!.tapLeafScript!.find((l) => toHex(l.script) === fixture.leaf_scripts.founders_now)!;
    const sighash = tapscriptSighash(parsePsbt(fixture.psbt_hex), 0, tapLeafHash(leaf.script, leaf.leafVersion), 0x00);
    expect(schnorr.verify(sig!.sig, sighash, fromHex(xOnly))).toBe(true);
    // The identity key is nowhere in the signed spend.
    expect(JSON.stringify(input.tapScriptSigs?.map((s) => toHex(s.pubkey)))).not.toContain(wallet.publicKey.toLowerCase());
  });

  it('without the backup key, or without a membership naming that script, Tapit refuses', () => {
    const wallet = Wallet.generate();
    const trail = membership(wallet, [fixture.leaf_scripts.founders_now]);
    expect(() => signPsbtCosign(wallet, [trail], request(fixture.psbt_hex), true)).toThrow(/not a known signer/);
    const otherTrail = membership(wallet, [fixture.leaf_scripts.inheritance]);
    expect(() => signPsbtCosign(wallet, [otherTrail], request(fixture.psbt_hex), true, kData)).toThrow(/not a known signer/);
  });
});
