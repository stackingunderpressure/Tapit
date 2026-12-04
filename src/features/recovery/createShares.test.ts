import { describe, it, expect } from 'vitest';
import { Wallet, combineShares } from 'tapit-attest';
import {
  buildRecoveryShares,
  decryptHeldShare,
  isRecoveryShare,
  readRecoveryShare,
} from './createShares.ts';
import type { CohortMember } from './createCohort.ts';

// Phase 5e-iii-b-2 share-distribution round-trip: build N
// recovery-share envelopes, each NIP-44 encrypted to its
// recipient's pubkey, then decrypt each one on the recipient side
// and combine M of them back into the original K_data.

describe('buildRecoveryShares + decryptHeldShare', () => {
  it('round-trips K_data through M of N peers', () => {
    const operator = Wallet.generate();
    // Generate 5 peers.
    const peers = Array.from({ length: 5 }, () => Wallet.generate());
    const cohort: CohortMember[] = peers.map((p, i) => ({
      pubkey: p.publicKey,
      name: `Peer ${i + 1}`,
    }));
    // Original K_data (32 random bytes).
    const kData = new Uint8Array(32);
    for (let i = 0; i < 32; i++) kData[i] = (i * 17 + 3) & 0xff;

    const packages = buildRecoveryShares(operator, kData, cohort, 3);
    expect(packages).toHaveLength(5);
    for (const pkg of packages) {
      expect(isRecoveryShare(pkg.envelope)).toBe(true);
      const view = readRecoveryShare(pkg.envelope);
      expect(view.ownerId).toBe(operator.identity);
      expect(view.threshold).toBe(3);
      expect(view.totalShares).toBe(5);
      expect(view.shareCiphertext.length).toBeGreaterThan(0);
    }

    // Each peer decrypts their own share. Different peers MUST get
    // different shares back (Shamir's x-coordinate varies).
    const recoveredShares = packages.map((pkg, i) => {
      const peer = peers[i]!;
      return decryptHeldShare(peer, pkg.envelope);
    });
    // Take any 3 shares — the smallest threshold-satisfying subset.
    const reconstructed = combineShares([
      recoveredShares[0]!,
      recoveredShares[2]!,
      recoveredShares[4]!,
    ]);
    expect(reconstructed).toEqual(kData);
  });

  it('rejects a wrong peer trying to decrypt a share addressed to someone else', () => {
    const operator = Wallet.generate();
    const peerA = Wallet.generate();
    const peerB = Wallet.generate();
    const cohort: CohortMember[] = [
      { pubkey: peerA.publicKey, name: 'A' },
      { pubkey: peerB.publicKey, name: 'B' },
    ];
    const kData = new Uint8Array(32).fill(7);
    const [pkgA] = buildRecoveryShares(operator, kData, cohort, 2);
    expect(pkgA).toBeDefined();
    // Peer B trying to decrypt the share addressed to peer A throws.
    expect(() => decryptHeldShare(peerB, pkgA!.envelope)).toThrow(
      /addressed to someone else/,
    );
  });

  // Fix list item 6 (2026-11-29): shares made after a key rotation failed
  // their MAC on every helper, and a helper who rotated could no longer
  // open the share they held. K_data never changed; the wrong pair of keys
  // was used to open the NIP-44 wrapper.
  it('the operator rotates BEFORE handing out shares: every helper can still open theirs', async () => {
    const operator = Wallet.generate();
    const peers = [Wallet.generate(), Wallet.generate(), Wallet.generate()];
    const cohort: CohortMember[] = peers.map((p, i) => ({ pubkey: p.identity, name: `P${i}` }) as CohortMember);
    const { kData } = await operator.exportRecoverable('a passphrase');
    operator.rotate();
    const pkgs = buildRecoveryShares(operator, kData, cohort, 2);
    const opened = pkgs.map((pk, i) => decryptHeldShare(peers[i]!, pk.envelope));
    expect(Array.from(combineShares([opened[0]!, opened[2]!]))).toEqual(Array.from(kData));
  });

  it('a helper rotates AFTER receiving: they can still open it, and so can the rest', async () => {
    const operator = Wallet.generate();
    const peers = [Wallet.generate(), Wallet.generate(), Wallet.generate()];
    const cohort: CohortMember[] = peers.map((p, i) => ({ pubkey: p.identity, name: `P${i}` }) as CohortMember);
    const { kData } = await operator.exportRecoverable('a passphrase');
    const pkgs = buildRecoveryShares(operator, kData, cohort, 2);
    peers[0]!.rotate();
    const a = decryptHeldShare(peers[0]!, pkgs[0]!.envelope);
    const b = decryptHeldShare(peers[1]!, pkgs[1]!.envelope);
    expect(Array.from(combineShares([a, b]))).toEqual(Array.from(kData));
    // Still refused for someone it was not made out to.
    expect(() => decryptHeldShare(peers[2]!, pkgs[0]!.envelope)).toThrow(/addressed to someone else/);
  });
});
