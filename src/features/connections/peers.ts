import type { Attestation } from 'tapit-attest';
import { isHandshake, readHandshake } from './createHandshake.ts';

// The people this wallet has handshaken with, read from the signed
// handshakes it holds (initiator_id / responder_id). Shared by PeerPicker
// and PickContactModal.

export interface PeerOption {
  pubkey: string;
  name: string;
}

function peerFromHandshake(
  att: Attestation,
  myIdentity: string,
): PeerOption | null {
  const v = readHandshake(att);
  if (v.initiatorId === myIdentity) {
    if (!v.responderId) return null;
    return { pubkey: v.responderId, name: v.responderName || 'Unknown' };
  }
  if (v.responderId === myIdentity) {
    if (!v.initiatorId) return null;
    return { pubkey: v.initiatorId, name: v.initiatorName || 'Unknown' };
  }
  return null;
}

function uniqueByPubkey(peers: PeerOption[]): PeerOption[] {
  const seen = new Set<string>();
  const out: PeerOption[] = [];
  for (const p of peers) {
    if (seen.has(p.pubkey)) continue;
    seen.add(p.pubkey);
    out.push(p);
  }
  return out;
}

/** The people this wallet has handshaken with, one entry per key. */
export function peersFromHoldings(holdings: readonly Attestation[], myIdentity: string): PeerOption[] {
  const found: PeerOption[] = [];
  for (const a of holdings) {
    if (!isHandshake(a)) continue;
    const p = peerFromHandshake(a, myIdentity);
    if (p) found.push(p);
  }
  return uniqueByPubkey(found);
}

