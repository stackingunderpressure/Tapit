import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Wallet, identityAttestation, publicKeyFromPrivate } from 'tapit-attest';
import type { Attestation } from 'tapit-attest';
import { buildHandshakeDraft } from './createHandshake.ts';
import { peersFromHoldings } from './peers.ts';
import { parseSignRequestJson, SignRequestError } from '../sign-request/parseSignRequest.ts';
import { readRecordRequest } from '../sign-request/recordRequestChannel.ts';
import { sendContactOverNostr } from '../sign-request/recordResponseChannel.ts';
import type { Transport } from '../transport/transport.ts';

function newWalletAs(name: string): { wallet: Wallet; identity: Attestation } {
  const wallet = Wallet.generate();
  return { wallet, identity: wallet.sign(identityAttestation({ subject: wallet.publicKey, tier: 'notable', fields: { display_name: name } })) };
}

const base = {
  v: 1,
  intent: 'pick-contact',
  origin: 'DynastyTrust',
  callback: 'https://dynastytrust.family/',
  nonce: 'pick-1',
  purpose: 'Who to invite to the family vault',
  response_channel: { kind: 'nostr', requester_pubkey: 'ab'.repeat(32) },
};

describe("intent 'pick-contact'", () => {
  it('parses over Nostr only, with a purpose, and the inbox takes it', () => {
    expect(parseSignRequestJson(base)).toMatchObject({ intent: 'pick-contact', purpose: base.purpose });
    expect(readRecordRequest(base)?.intent).toBe('pick-contact');
    const { response_channel: _rc, ...noReply } = base;
    expect(() => parseSignRequestJson(noReply)).toThrow(SignRequestError);
    expect(() => parseSignRequestJson({ ...base, purpose: '' })).toThrow(SignRequestError);
  });

  it('offers exactly the people this wallet has handshaken with, by their identity', () => {
    const me = newWalletAs('Dad');
    const kid = newWalletAs('Kid');
    const hs = me.wallet.sign(buildHandshakeDraft(me.identity, kid.identity, 'family', 'ab'.repeat(16)));
    const peers = peersFromHoldings([hs, me.identity, hs], me.wallet.identity);
    expect(peers).toEqual([{ pubkey: kid.wallet.identity, name: 'Kid' }]);
  });

  it('answers with only the one person picked, gift-wrapped to the asker', async () => {
    const me = Wallet.generate();
    const askerPriv = '33'.repeat(32);
    const asker = Wallet.fromKeypair({ privateKey: askerPriv, publicKey: publicKeyFromPrivate(askerPriv) });
    const published: unknown[] = [];
    const transport = { publish: async (e: unknown) => (published.push(e), { accepted: ['wss://r'], rejected: [] }) } as unknown as Transport;
    const contact = { pubkey: 'cd'.repeat(32), name: 'Kid' };
    await sendContactOverNostr(transport, me, contact, 'pick-1', asker.publicKey);
    const wrapped = published[0] as { kind: number; tags: string[][] };
    expect(wrapped.kind).toBe(1059);
    expect(JSON.stringify(wrapped)).not.toContain(me.publicKey);
    // DynastyTrust's test opens this exact event (scripts/test-tapit-pick.mjs).
    if (process.env.WRITE_TAPIT_PICK_FIXTURE) {
      writeFileSync(
        process.env.WRITE_TAPIT_PICK_FIXTURE,
        JSON.stringify({ _about: 'A pick-contact answer built by tapit-wallet pickContact.test.ts (sendContactOverNostr). Test keys only.', askerPrivateKey: askerPriv, askerPublicKey: asker.publicKey, walletPubkey: me.publicKey, contact, wrapped }, null, 2) + '\n',
      );
    }
  });
});
