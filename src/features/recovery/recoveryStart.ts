import type { Attestation } from 'tapit-attest';
import { sha256 } from '@noble/hashes/sha256';
import { PRESENCE_WINDOW_MS } from '../connections/createHandshake.ts';
import { isRecoveryShare, readRecoveryShare } from './createShares.ts';

// Helpers-here recovery (2026-11-29, operator: "No one is writing down 64
// characters"). The locked phone shows ONE QR: its one-time ceremony key, a
// fresh nonce and the time. A helper standing with them picks the person from
// the pieces they hold, scans that QR with the camera inside two minutes, and
// checks the six digits on both screens match. Their piece goes to the
// ceremony key. The locked phone learns which wallet it is restoring from the
// helpers' own signed responses -- nobody types a wallet ID.
//
// What this cannot see: whether the person in front of the helper is really
// who they say. That is the helper's eyes; the code only makes sure the QR
// they scanned is the one on that person's screen, right now.

const HEX_64 = /^[0-9a-f]{64}$/;
const NONCE = /^[0-9a-f]{32}$/;

export interface RecoveryStart {
  ceremony: string;
  nonce: string;
  at: string;
}

export function recoveryStartText(start: RecoveryStart): string {
  return JSON.stringify({ tapit: 'recovery-start', v: 1, ...start });
}

/** Parse a scanned recovery-start QR. Null for anything else. */
export function readRecoveryStart(text: string): RecoveryStart | null {
  let o: unknown;
  try {
    o = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (r.tapit !== 'recovery-start' || r.v !== 1) return null;
  const ceremony = typeof r.ceremony === 'string' ? r.ceremony.toLowerCase() : '';
  const nonce = typeof r.nonce === 'string' ? r.nonce.toLowerCase() : '';
  const at = typeof r.at === 'string' ? r.at : '';
  if (!HEX_64.test(ceremony) || !NONCE.test(nonce) || !Number.isFinite(Date.parse(at))) {
    return null;
  }
  return { ceremony, nonce, at };
}

/** Fresh = made within the two-minute presence window. */
export function startIsFresh(start: RecoveryStart, now = Date.now()): boolean {
  const t = Date.parse(start.at);
  return Number.isFinite(t) && Math.abs(now - t) <= PRESENCE_WINDOW_MS;
}

/** Six digits both screens show, so the helper knows they scanned THIS phone. */
export function startCheckCode(start: RecoveryStart): string {
  const h = sha256(new TextEncoder().encode(`tapit-recovery-check|${start.ceremony}|${start.nonce}`));
  const n = (((h[0] ?? 0) << 24) | ((h[1] ?? 0) << 16) | ((h[2] ?? 0) << 8) | (h[3] ?? 0)) >>> 0;
  const s = String(n % 1_000_000).padStart(6, '0');
  return `${s.slice(0, 3)} ${s.slice(3)}`;
}

export interface HeldPiece {
  ownerId: string;
  share: Attestation;
  threshold: number;
  totalShares: number;
}

/**
 * The people this wallet holds a recovery piece for, one per person (the
 * newest piece wins when they re-split). Only pieces addressed to one of this
 * wallet's keys count.
 */
export function heldPiecesByOwner(
  holdings: readonly Attestation[],
  myKeys: readonly string[],
): HeldPiece[] {
  const mine = new Set(myKeys.map((k) => k.toLowerCase()));
  const byOwner = new Map<string, HeldPiece & { declaredAt: number }>();
  for (const a of holdings) {
    if (!isRecoveryShare(a)) continue;
    const v = readRecoveryShare(a);
    if (!mine.has(v.shareFor.toLowerCase())) continue;
    const owner = v.ownerId.toLowerCase();
    if (mine.has(owner)) continue;
    const t = Date.parse(v.declaredAt) || 0;
    const prev = byOwner.get(owner);
    if (prev && prev.declaredAt >= t) continue;
    byOwner.set(owner, {
      ownerId: owner,
      share: a,
      threshold: v.threshold,
      totalShares: v.totalShares,
      declaredAt: t,
    });
  }
  return [...byOwner.values()].map(({ declaredAt: _d, ...p }) => p);
}

/**
 * The locked phone does not know which wallet it is restoring until the first
 * helper's response says so. Every later response must name the same wallet
 * and the same M-of-N, or it is refused.
 */
export type LearnedTarget = { identity: string; threshold: number; total: number };

export function learnTarget(
  current: LearnedTarget | null,
  incoming: { oldIdentity: string; threshold: number; totalShares: number },
): { ok: true; target: LearnedTarget } | { ok: false; reason: string } {
  const identity = incoming.oldIdentity.toLowerCase();
  if (!HEX_64.test(identity)) return { ok: false, reason: 'this piece does not name a wallet' };
  if (incoming.threshold < 2 || incoming.threshold > incoming.totalShares) {
    return { ok: false, reason: 'this piece carries an impossible helper count' };
  }
  if (!current) {
    return {
      ok: true,
      target: { identity, threshold: incoming.threshold, total: incoming.totalShares },
    };
  }
  if (current.identity !== identity) {
    return { ok: false, reason: 'this helper holds a piece for a different wallet' };
  }
  if (current.threshold !== incoming.threshold || current.total !== incoming.totalShares) {
    return { ok: false, reason: 'this piece is from a different split of your backup' };
  }
  return { ok: true, target: current };
}
