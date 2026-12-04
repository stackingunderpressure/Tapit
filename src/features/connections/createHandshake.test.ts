import { describe, it, expect } from 'vitest';
import { Wallet, identityAttestation, relationshipAttestation, canonicalEnvelope } from 'tapit-attest';
import type { Attestation } from 'tapit-attest';

import {
  buildHandshakeDraft,
  buildRemoteHandshakeDraft,
  dedupeHandshakesByPeer,
  findCompletedHandshakeWith,
  isHandshake,
  readHandshake,
  effectiveVerification,
  handshakeStartText,
  readHandshakeStart,
  withinPresenceWindow,
  PRESENCE_WINDOW_MS,
} from './createHandshake.ts';

// A fresh presence code, as the initiator's screen would show (fix list item 8).
const TEST_NONCE = 'ab'.repeat(16);

function newWalletAs(name: string): { wallet: Wallet; identity: Attestation } {
  const wallet = Wallet.generate();
  const identity = wallet.sign(
    identityAttestation({
      subject: wallet.publicKey,
      tier: 'notable',
      fields: { display_name: name },
    }),
  );
  return { wallet, identity };
}

describe('handshake relationship leaf', () => {
  it('round-trips a relationship label through the in-person builder', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const draft = buildHandshakeDraft(alice.identity, bob.identity, 'family', TEST_NONCE);
    const view = readHandshake(draft);
    expect(view.relationship).toBe('family');
    expect(view.verification).toBe('in-person');
  });

  it('round-trips a relationship label through the remote builder', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const draft = buildRemoteHandshakeDraft(
      alice.identity,
      { pubkey: bob.wallet.publicKey, name: 'Bob' },
      'friend',
    );
    const view = readHandshake(draft);
    expect(view.relationship).toBe('friend');
    expect(view.verification).toBe('remote');
  });

  it('omits the leaf when relationship is undefined — back-compat with older handshakes', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const draft = buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE);
    const view = readHandshake(draft);
    expect(view.relationship).toBe('');
    // Round-trips as a valid handshake regardless of the missing leaf.
    expect(isHandshake(draft)).toBe(true);
  });

  it('omits the leaf when relationship is empty string', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const draft = buildRemoteHandshakeDraft(
      alice.identity,
      { pubkey: bob.wallet.publicKey, name: 'Bob' },
      '',
    );
    const view = readHandshake(draft);
    expect(view.relationship).toBe('');
  });

  it('signed handshake carries the relationship leaf inside the Merkle tree', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const draft = buildHandshakeDraft(alice.identity, bob.identity, 'coworker', TEST_NONCE);
    const signed = bob.wallet.sign(draft);
    // Co-signature by the other party covers the same leaves —
    // both signatures protect the relationship value, so neither
    // party can silently relabel later.
    const cosigned = alice.wallet.sign(signed);
    const view = readHandshake(cosigned);
    expect(view.relationship).toBe('coworker');
    expect(cosigned.signatures.length).toBe(2);
  });
});

describe('findCompletedHandshakeWith', () => {
  it('returns the cosigned handshake when both parties have signed', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const draft = buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE);
    const cosigned = alice.wallet.sign(bob.wallet.sign(draft));
    const found = findCompletedHandshakeWith(
      [cosigned],
      alice.identity.subject,
      bob.identity.subject,
    );
    expect(found).toBe(cosigned);
  });

  it('returns null when only one side has signed (still pending)', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const oneSig = bob.wallet.sign(
      buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE),
    );
    expect(
      findCompletedHandshakeWith(
        [oneSig],
        alice.identity.subject,
        bob.identity.subject,
      ),
    ).toBeNull();
  });

  it('returns null when the peer is not party to any handshake in holdings', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const stranger = newWalletAs('Stranger');
    const cosigned = alice.wallet.sign(
      bob.wallet.sign(buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE)),
    );
    expect(
      findCompletedHandshakeWith(
        [cosigned],
        alice.identity.subject,
        stranger.identity.subject,
      ),
    ).toBeNull();
  });

  it('is party-order-independent — initiator and responder swap roles fine', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    // Bob initiates this time
    const cosigned = bob.wallet.sign(
      alice.wallet.sign(buildHandshakeDraft(bob.identity, alice.identity, undefined, TEST_NONCE)),
    );
    const fromAliceSide = findCompletedHandshakeWith(
      [cosigned],
      alice.identity.subject,
      bob.identity.subject,
    );
    const fromBobSide = findCompletedHandshakeWith(
      [cosigned],
      bob.identity.subject,
      alice.identity.subject,
    );
    expect(fromAliceSide).toBe(cosigned);
    expect(fromBobSide).toBe(cosigned);
  });

  it('is case-insensitive on both pubkey arguments', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const cosigned = alice.wallet.sign(
      bob.wallet.sign(buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE)),
    );
    expect(
      findCompletedHandshakeWith(
        [cosigned],
        alice.identity.subject.toUpperCase(),
        bob.identity.subject.toUpperCase(),
      ),
    ).toBe(cosigned);
  });

  it('returns null when myIdentity equals peerPubkey (defensive)', () => {
    const alice = newWalletAs('Alice');
    expect(
      findCompletedHandshakeWith(
        [],
        alice.identity.subject,
        alice.identity.subject,
      ),
    ).toBeNull();
  });
});

describe('dedupeHandshakesByPeer', () => {
  it('returns empty when there are no handshakes', () => {
    const alice = newWalletAs('Alice');
    expect(dedupeHandshakesByPeer([], alice.identity.subject)).toEqual([]);
  });

  it('prefers the cosigned envelope over a stale 1-sig draft for the same peer', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const stale = alice.wallet.sign(
      buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE),
    );
    // Different envelope (different handshake_at) so a separate envelopeId
    const second = buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE);
    const cosigned = alice.wallet.sign(bob.wallet.sign(second));
    const out = dedupeHandshakesByPeer([stale, cosigned], alice.identity.subject);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(cosigned);
  });

  it('keeps a single handshake when there is no duplicate to compete with', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const only = alice.wallet.sign(
      bob.wallet.sign(buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE)),
    );
    const out = dedupeHandshakesByPeer([only], alice.identity.subject);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(only);
  });

  it('returns one card per peer when several distinct peers each have one handshake', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const carol = newWalletAs('Carol');
    const aliceBob = alice.wallet.sign(
      bob.wallet.sign(buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE)),
    );
    const aliceCarol = alice.wallet.sign(
      carol.wallet.sign(buildHandshakeDraft(alice.identity, carol.identity, undefined, TEST_NONCE)),
    );
    const out = dedupeHandshakesByPeer(
      [aliceBob, aliceCarol],
      alice.identity.subject,
    );
    expect(out).toHaveLength(2);
  });

  it('filters out handshakes that do not name the operator as a party', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    const carol = newWalletAs('Carol');
    const bobCarol = bob.wallet.sign(
      carol.wallet.sign(buildHandshakeDraft(bob.identity, carol.identity, undefined, TEST_NONCE)),
    );
    const out = dedupeHandshakesByPeer([bobCarol], alice.identity.subject);
    expect(out).toEqual([]);
  });
});

describe('buildRemoteHandshakeDraft family_hint leaf', () => {
  it('omits family_hint when none is given', () => {
    const a = newWalletAs('A');
    const b = newWalletAs('B');
    const draft = buildRemoteHandshakeDraft(a.identity, {
      pubkey: b.identity.subject,
      name: 'B',
    });
    expect(readHandshake(draft).familyHint).toBe('');
  });

  it('carries the family name through a sign + read round-trip', () => {
    const a = newWalletAs('A');
    const b = newWalletAs('B');
    const draft = buildRemoteHandshakeDraft(
      a.identity,
      { pubkey: b.identity.subject, name: 'B' },
      'family',
      'The Lovelaces',
    );
    const signed = a.wallet.sign(draft);
    expect(isHandshake(signed)).toBe(true);
    expect(readHandshake(signed).familyHint).toBe('The Lovelaces');
    expect(readHandshake(signed).relationship).toBe('family');
  });

  it('the family_hint is covered by both signatures (co-signer sees it)', () => {
    const a = newWalletAs('A');
    const b = newWalletAs('B');
    const draft = buildRemoteHandshakeDraft(
      a.identity,
      { pubkey: b.identity.subject, name: 'B' },
      'family',
      'Crew',
    );
    const cosigned = b.wallet.sign(a.wallet.sign(draft));
    expect(cosigned.signatures.length).toBe(2);
    expect(readHandshake(cosigned).familyHint).toBe('Crew');
  });

  it('met_in_person: absent by default, set when self-attested, covered by both sigs', () => {
    const a = newWalletAs('A');
    const b = newWalletAs('B');
    const plain = buildRemoteHandshakeDraft(a.identity, {
      pubkey: b.identity.subject,
      name: 'B',
    });
    expect(readHandshake(plain).metInPerson).toBe(false);

    const attested = buildRemoteHandshakeDraft(
      a.identity,
      { pubkey: b.identity.subject, name: 'B' },
      'friend',
      undefined,
      true,
    );
    expect(readHandshake(attested).metInPerson).toBe(true);
    expect(readHandshake(attested).verification).toBe('remote');
    const cosigned = b.wallet.sign(a.wallet.sign(attested));
    expect(cosigned.signatures.length).toBe(2);
    expect(readHandshake(cosigned).metInPerson).toBe(true);
  });
});

// Fix list item 8 (2026-11-29): 'in person' must mean the phones were together.
describe('the in-person check', () => {
  it('an in-person record needs the fresh code; without it the builder refuses', () => {
    const alice = newWalletAs('Alice');
    const bob = newWalletAs('Bob');
    expect(() => buildHandshakeDraft(alice.identity, bob.identity)).toThrow(/fresh code/);
    expect(() => buildHandshakeDraft(alice.identity, bob.identity, undefined, 'not-a-nonce')).toThrow(/fresh code/);
    const v = readHandshake(buildHandshakeDraft(alice.identity, bob.identity, undefined, TEST_NONCE));
    expect(v.verification).toBe('in-person');
    expect(v.presenceNonce).toBe(TEST_NONCE);
  });

  it("an older 'in-person' record without the check reads as unchecked, so nothing trusts it as in person", () => {
    const alice = newWalletAs('Alice');
    const old = relationshipAttestation({
      subject: alice.identity.subject,
      tier: 'notable',
      fields: { verification: 'in-person', handshake_at: '2026-01-01T00:00:00.000Z', initiator_id: alice.identity.subject, responder_id: 'b'.repeat(64) },
    });
    expect(effectiveVerification(old)).toBe('in-person-unchecked');
    expect(readHandshake(old).verification).toBe('in-person-unchecked');
  });

  it('the start code carries the nonce; a bare identity (copied or pasted) carries none', () => {
    const alice = newWalletAs('Alice');
    const idText = canonicalEnvelope(alice.identity);
    const start = readHandshakeStart(handshakeStartText(idText, TEST_NONCE, '2026-11-29T12:00:00.000Z'));
    expect(start.nonce).toBe(TEST_NONCE);
    expect(JSON.parse(start.identityRaw).subject).toBe(alice.identity.subject);
    expect(readHandshakeStart(idText)).toEqual({ identityRaw: idText, nonce: null, at: null });
  });

  it('the window is two minutes either way', () => {
    const now = Date.parse('2026-11-29T12:00:00.000Z');
    expect(withinPresenceWindow('2026-11-29T11:58:30.000Z', now)).toBe(true);
    expect(withinPresenceWindow(new Date(now - PRESENCE_WINDOW_MS - 1).toISOString(), now)).toBe(false);
    expect(withinPresenceWindow('garbage', now)).toBe(false);
  });
});
