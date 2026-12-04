import { describe, it, expect } from 'vitest';
import { Wallet, combineShares, encryptRecoverable, unwrapKData, decryptRecoverableWithKData } from 'tapit-attest';
import { buildRecoveryShares } from './createShares.ts';
import { buildShareResponseEnvelope, decryptShareResponse, readShareResponse } from './createRecoveryRequest.ts';
import {
  heldPiecesByOwner,
  learnTarget,
  type LearnedTarget,
  readRecoveryStart,
  recoveryStartText,
  startCheckCode,
  startIsFresh,
} from './recoveryStart.ts';
import { freshPresenceNonce } from '../connections/createHandshake.ts';

function setup() {
  const operator = Wallet.generate();
  const { blob } = encryptRecoverable(JSON.stringify({ secret: 'plaintext' }), 'pass-phrase');
  const kData = unwrapKData(blob, 'pass-phrase');
  const peers = [Wallet.generate(), Wallet.generate(), Wallet.generate()];
  const packages = buildRecoveryShares(
    operator,
    kData,
    peers.map((p, i) => ({ pubkey: p.publicKey, name: `Helper ${i}` })),
    2,
  );
  return { operator, blob, peers, packages };
}

describe('recovery start code', () => {
  it('round-trips and rejects anything else', () => {
    const start = { ceremony: Wallet.generate().publicKey, nonce: freshPresenceNonce(), at: new Date().toISOString() };
    expect(readRecoveryStart(recoveryStartText(start))).toEqual(start);
    expect(readRecoveryStart('not json')).toBeNull();
    expect(readRecoveryStart(JSON.stringify({ tapit: 'handshake-start', v: 2 }))).toBeNull();
    expect(readRecoveryStart(recoveryStartText({ ...start, ceremony: 'abc' }))).toBeNull();
    expect(readRecoveryStart(recoveryStartText({ ...start, nonce: 'short' }))).toBeNull();
  });

  it('is fresh for two minutes only', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    const start = { ceremony: 'a'.repeat(64), nonce: 'b'.repeat(32), at: '2026-11-29T11:59:00Z' };
    expect(startIsFresh(start, now)).toBe(true);
    expect(startIsFresh({ ...start, at: '2026-11-29T11:57:59Z' }, now)).toBe(false);
  });

  it('check code is six digits and changes with the ceremony key or nonce', () => {
    const start = { ceremony: 'a'.repeat(64), nonce: 'b'.repeat(32), at: '2026-11-29T12:00:00Z' };
    const code = startCheckCode(start);
    expect(code).toMatch(/^\d{3} \d{3}$/);
    expect(startCheckCode({ ...start })).toBe(code);
    expect(startCheckCode({ ...start, ceremony: 'c'.repeat(64) })).not.toBe(code);
    expect(startCheckCode({ ...start, nonce: 'd'.repeat(32) })).not.toBe(code);
  });
});

describe('heldPiecesByOwner', () => {
  it('lists the person a helper holds a piece for, and only for that helper', () => {
    const { operator, peers, packages } = setup();
    const holdings = packages.map((p) => p.envelope);
    const mine = heldPiecesByOwner(holdings, [peers[1]!.publicKey]);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.ownerId).toBe(operator.identity.toLowerCase());
    expect(mine[0]!.threshold).toBe(2);
    expect(heldPiecesByOwner(holdings, [Wallet.generate().publicKey])).toHaveLength(0);
  });
});

describe('helpers-here recovery end to end', () => {
  it('restores without anyone typing a wallet ID', () => {
    const { operator, blob, peers, packages } = setup();
    const ceremony = Wallet.generate();
    let target: LearnedTarget | null = null;
    const shares = [];
    for (const i of [0, 2]) {
      const held = heldPiecesByOwner([packages[i]!.envelope], [peers[i]!.publicKey])[0]!;
      const response = buildShareResponseEnvelope(peers[i]!, held.share, ceremony.publicKey);
      const learned = learnTarget(target, readShareResponse(response));
      expect(learned.ok).toBe(true);
      if (learned.ok) target = learned.target;
      shares.push(decryptShareResponse(ceremony, response));
    }
    expect(target!.identity).toBe(operator.identity.toLowerCase());
    const kData = combineShares(shares);
    expect(JSON.parse(new TextDecoder().decode(decryptRecoverableWithKData(blob, kData))).secret).toBe('plaintext');
  });

  it('refuses a second piece for a different wallet or a different split', () => {
    const first = learnTarget(null, { oldIdentity: 'a'.repeat(64), threshold: 2, totalShares: 3 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(learnTarget(first.target, { oldIdentity: 'b'.repeat(64), threshold: 2, totalShares: 3 }).ok).toBe(false);
    expect(learnTarget(first.target, { oldIdentity: 'a'.repeat(64), threshold: 3, totalShares: 5 }).ok).toBe(false);
    expect(learnTarget(null, { oldIdentity: 'a'.repeat(64), threshold: 1, totalShares: 3 }).ok).toBe(false);
  });
});
