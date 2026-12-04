import { describe, expect, it } from 'vitest';
import { Wallet, envelopeId, identityAttestation, type Attestation } from 'tapit-attest';
import { currentIdentity } from './currentIdentity.ts';
import { createIdentityAttestation, FOUNDING_DECLARATION } from './createIdentityAttestation.ts';
import { leafValue } from '../connections/createHandshake.ts';

describe('the current ID card', () => {
  it('is the newest card about this wallet, and the old one stays held', async () => {
    const w = Wallet.generate();
    const old = w.sign({ ...identityAttestation({ subject: w.identity, tier: 'notable', fields: { display_name: 'Tom', full_name: 'Tom Old' } }), issuedAt: '2026-05-21T00:00:00.000Z' } as Attestation);
    await w.hold(old);
    const updated = await createIdentityAttestation(w, { displayName: 'Tom', lastName: 'New', state: 'Vermont', declaration: FOUNDING_DECLARATION });
    const held = await w.holdings();
    expect(held.filter((a) => a.kind === 'identity')).toHaveLength(2);
    expect(envelopeId(currentIdentity(held, w.identity)!)).toBe(envelopeId(updated));
    expect(envelopeId(currentIdentity(held, w.identity)!)).not.toBe(envelopeId(old));
    expect(leafValue(currentIdentity(held, w.identity)!, 'last_name')).toBe('New');
    expect(leafValue(currentIdentity(held, w.identity)!, 'card_v')).toBe('2');
  });

  it('ignores cards about someone else, and is null with none', () => {
    const w = Wallet.generate();
    const other = Wallet.generate();
    const theirs = other.sign(identityAttestation({ subject: other.identity, tier: 'notable', fields: { display_name: 'X' } }));
    expect(currentIdentity([theirs], w.identity)).toBeNull();
  });
});
