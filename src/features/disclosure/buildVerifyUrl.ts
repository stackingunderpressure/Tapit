import { multiDisclosureProof } from 'tapit-attest';
import type { Attestation } from 'tapit-attest';
import { base64UrlEncode } from '../../shared/lib/base64url.ts';

// Mint a selective-disclosure proof bundle for an attestation and turn it into
// a verifier URL. Extracted 2026-06-05 from QuickShareModal so both the Fresh
// share card and the stamped-photo corner QR build the exact same one-tap
// verify link the same way (and never drift apart).
//
// The bundle carries the Bitcoin anchor when present so /verify can re-verify
// and show the block. If the encoded inline URL fits under the byte budget we
// hand back the one-tap /verify?p=<bundle> link; past that we fall back to a
// bare /verify and the caller surfaces the proof JSON alongside.

// Cap for the inline-proof URL pathway. Most browsers and share-sheet engines
// tolerate URLs well past this, but iMessage preview generation and QR-code
// capacity prefer shorter URLs. Past this size the verify link drops to a
// bare /verify and the proof JSON travels separately.
export const INLINE_URL_BYTE_BUDGET = 1800;

export interface MintedVerify {
  /** The proof bundle as canonical JSON (for copy / paste-into-/verify). */
  json: string;
  /** Either /verify?p=<base64url> (one-tap) or a bare /verify. */
  verifyUrl: string;
  /** True when the proof rode inline in the URL. */
  urlIsInline: boolean;
}

/**
 * Build the proof + verify URL for the given attestation and disclosed leaf
 * paths. Throws if the proof cannot be minted (caller catches and surfaces).
 */
export function buildVerifyUrl(
  attestation: Attestation,
  disclosedPaths: string[],
): MintedVerify {
  const bundle = multiDisclosureProof(attestation, disclosedPaths);
  // Carry the Bitcoin anchor so /verify can show the block (re-verified there
  // against the proven digest). May push the bundle past the inline budget, in
  // which case the link falls back to a bare /verify — the anchor still rides
  // in the proof JSON.
  const shared = attestation.anchor
    ? { ...bundle, anchor: attestation.anchor }
    : bundle;
  const json = JSON.stringify(shared);
  const encoded = base64UrlEncode(json);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const inlineUrl = `${origin}/verify?p=${encoded}`;
  const urlIsInline = inlineUrl.length <= INLINE_URL_BYTE_BUDGET;
  return {
    json,
    verifyUrl: urlIsInline ? inlineUrl : `${origin}/verify`,
    urlIsInline,
  };
}

// A compact link for a proof too long to ride inline (fix list item 11,
// 2026-11-29): the same proof JSON, deflate-compressed with the browser's
// own CompressionStream (no new dependency) and carried as /verify?z=.
// Proof JSON is repetitive (hex digests, field names), so most proofs that
// overflowed now fit. A proof too big even compressed still falls back to a
// bare /verify -- and the screens say so plainly.

async function streamBytes(input: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(input);
      controller.close();
    },
  });
  const stream = source.pipeThrough(transform as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function bytesToB64url(b: Uint8Array): string {
  let bin = '';
  for (const x of b) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function compressProof(json: string): Promise<string> {
  return bytesToB64url(await streamBytes(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
}

export async function decompressProof(z: string): Promise<string> {
  return new TextDecoder().decode(await streamBytes(b64urlToBytes(z), new DecompressionStream('deflate-raw')));
}

/** The one-tap link: inline when it fits, else compressed when THAT fits, else a bare /verify. */
export async function mintVerifyLink(
  attestation: Attestation,
  disclosedPaths: string[],
): Promise<MintedVerify & { compact: boolean }> {
  const minted = buildVerifyUrl(attestation, disclosedPaths);
  if (minted.urlIsInline || typeof CompressionStream === 'undefined') return { ...minted, compact: false };
  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/verify?z=${await compressProof(minted.json)}`;
    if (url.length <= INLINE_URL_BYTE_BUDGET) return { ...minted, verifyUrl: url, urlIsInline: true, compact: true };
  } catch {
    // compression unavailable: keep the bare link; the proof JSON travels separately
  }
  return { ...minted, compact: false };
}

