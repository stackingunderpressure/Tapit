import { describe, expect, it } from 'vitest';
import { Wallet, canonicalEnvelope, identityAttestation, journalAttestation } from 'tapit-attest';
import { createIdentityAttestation, FOUNDING_DECLARATION } from '../wallet-core/createIdentityAttestation.ts';
import { identityCodeText, readIdentityCode } from './identityCode.ts';
import { buildHandshakeDraft, readHandshake } from './createHandshake.ts';

// Operator, 2026-11-30: "first last name age state and it's all default
// hidden except your first name".
async function tom() {
  const wallet = Wallet.generate();
  const identity = await createIdentityAttestation(wallet, {
    displayName: 'Tom',
    lastName: 'Winterfield',
    birthday: '1985-07-19',
    state: 'Vermont',
    declaration: FOUNDING_DECLARATION,
  });
  return { wallet, identity };
}

describe('the ID card', () => {
  it('holds first name, last name, birthday and state', async () => {
    const { identity } = await tom();
    const text = canonicalEnvelope(identity);
    for (const v of ['Tom', 'Winterfield', '1985-07-19', 'Vermont']) expect(text).toContain(v);
  });
});

describe('the identity code you show to connect', () => {
  it('shows only the first name; last name, birthday and state are not in it at all', async () => {
    const { wallet, identity } = await tom();
    const code = identityCodeText(identity);
    expect(code).not.toContain('Winterfield');
    expect(code).not.toContain('1980');
    expect(code).not.toContain('Vermont');
    expect(code).not.toContain('free will');
    expect(readIdentityCode(code)).toEqual({ subject: wallet.identity, name: 'Tom' });
  });

  it('a code from a newer Tapit says to update Tapit, not that it is not an identity', async () => {
    const { identity } = await tom();
    const v2 = identityCodeText(identity).replace('"v":1', '"v":2');
    expect(() => readIdentityCode(v2)).toThrow(/newer Tapit/);
    expect(() => readIdentityCode(JSON.stringify({ tapit: 'tapit-identity-proof-v9' }))).toThrow(/newer Tapit/);
    expect(() => readIdentityCode('hello')).toThrow(/not an identity/);
  });

  it('a changed name no longer checks', async () => {
    const { identity } = await tom();
    const code = identityCodeText(identity).replace('"Tom"', '"Mallory"');
    expect(() => readIdentityCode(code)).toThrow(/does not check/);
  });

  it('still reads a whole card from a Tapit that predates this', async () => {
    const w = Wallet.generate();
    const old = w.sign(identityAttestation({ subject: w.publicKey, tier: 'notable', fields: { display_name: 'Ann', full_name: 'Ann Old' } }));
    expect(readIdentityCode(canonicalEnvelope(old))).toEqual({ subject: w.publicKey, name: 'Ann' });
  });

  it('refuses something that is not an ID card', async () => {
    const w = Wallet.generate();
    const entry = w.sign(journalAttestation({ subject: w.publicKey, tier: 'routine', fields: { text: 'x' } }));
    expect(() => readIdentityCode(canonicalEnvelope(entry))).toThrow(/not an identity/);
    expect(() => readIdentityCode('hello')).toThrow(/not an identity/);
  });

  it('a handshake built from the name-only code names the person and their key', async () => {
    const a = await tom();
    const b = Wallet.generate();
    const bId = b.sign(identityAttestation({ subject: b.publicKey, tier: 'notable', fields: { display_name: 'Kid' } }));
    const draft = buildHandshakeDraft(readIdentityCode(identityCodeText(a.identity)), bId, 'family', 'ab'.repeat(16));
    const view = readHandshake(draft);
    expect([view.initiatorId, view.initiatorName, view.responderName]).toEqual([a.wallet.identity, 'Tom', 'Kid']);
  });
});
