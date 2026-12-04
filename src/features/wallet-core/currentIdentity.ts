import type { Attestation } from 'tapit-attest';

/**
 * This wallet's current ID card: the NEWEST identity record about it. Until
 * 2026-11-30 every screen took the first one held -- the oldest -- which was
 * fine while a wallet only ever had one. "Update my ID card"
 * (UpdateIdCardModal.tsx) signs a new one with the new fields, so "newest
 * wins" is what makes the update take effect. The old card stays held:
 * anything already signed against it still checks.
 */
export function currentIdentity(holdings: readonly Attestation[], walletIdentity: string): Attestation | null {
  let best: Attestation | null = null;
  for (const a of holdings) {
    if (a.kind !== 'identity' || a.subject !== walletIdentity) continue;
    if (!best || Date.parse(a.issuedAt) > Date.parse(best.issuedAt)) best = a;
  }
  return best;
}
