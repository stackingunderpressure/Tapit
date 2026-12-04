import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Wallet, publicKeyFromPrivate } from 'tapit-attest';
import { parseSignRequestJson, SignRequestError } from './parseSignRequest.ts';
import { readRecordRequest } from './recordRequestChannel.ts';
import { sendJoinCodeOverNostr } from './recordResponseChannel.ts';
import { moneyKeyPublic } from '../money-key/moneyKey.ts';
import { makeJoinCode } from '../money-key/joinCode.ts';
import type { Transport } from '../transport/transport.ts';

const base = {
  v: 1,
  intent: 'vault-join',
  origin: 'DynastyTrust',
  callback: 'https://dynastytrust.family/',
  nonce: 'inv-1',
  vault_name: 'Family',
  as_label: 'Kid',
  network: 'bitcoin',
  response_channel: { kind: 'nostr', requester_pubkey: 'ab'.repeat(32) },
};

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof SignRequestError ? e.code : 'other';
  }
  return undefined;
}

describe("intent 'vault-join'", () => {
  it('parses a vault invite over Nostr and the inbox takes it', () => {
    expect(parseSignRequestJson(base)).toMatchObject({ intent: 'vault-join', vault_name: 'Family', as_label: 'Kid', network: 'bitcoin' });
    expect(readRecordRequest(base)?.intent).toBe('vault-join');
  });

  it('refuses one without a reply channel, a name, a seat or a known network', () => {
    const { response_channel: _rc, ...noReply } = base;
    expect(code(() => parseSignRequestJson(noReply))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, vault_name: '' }))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, as_label: 'x'.repeat(61) }))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, network: 'regtest' }))).toBe('invalid_request');
  });

  it('answers with the signed join code, gift-wrapped to the inviter', async () => {
    const wallet = Wallet.generate();
    // A fixed TEST key for the inviter's reply address, so DynastyTrust's test can open the answer.
    const inviterPriv = '11'.repeat(32);
    const inviter = Wallet.fromKeypair({ privateKey: inviterPriv, publicKey: publicKeyFromPrivate(inviterPriv) });
    const published: unknown[] = [];
    const transport = { publish: async (e: unknown) => (published.push(e), { accepted: ['wss://r'], rejected: [] }) } as unknown as Transport;
    const joinCode = makeJoinCode(wallet, moneyKeyPublic(new Uint8Array(32).fill(3), 'bitcoin'));
    await sendJoinCodeOverNostr(transport, wallet, joinCode, 'inv-1', inviter.publicKey);
    const wrapped = published[0] as { kind: number; pubkey: string; tags: string[][] };
    expect(wrapped.kind).toBe(1059);
    expect(wrapped.tags).toContainEqual(['p', inviter.publicKey]);
    expect(JSON.stringify(wrapped)).not.toContain(wallet.publicKey);
    // DynastyTrust's test opens this exact event (scripts/test-tapit-invite.mjs).
    if (process.env.WRITE_TAPIT_INVITE_FIXTURE) {
      writeFileSync(
        process.env.WRITE_TAPIT_INVITE_FIXTURE,
        JSON.stringify(
          {
            _about: 'A vault-join answer built by tapit-wallet vaultJoinRequest.test.ts (sendJoinCodeOverNostr). Test keys only.',
            inviterPrivateKey: inviterPriv,
            inviterPublicKey: inviter.publicKey,
            walletPubkey: wallet.publicKey,
            joinCode,
            wrapped,
          },
          null,
          2,
        ) + '\n',
      );
    }
  });
});
