import {
  multiDisclosureProof,
  verifyMultiDisclosureProof,
  type Attestation,
  type MultiDisclosureProofBundle,
} from 'tapit-attest';
import { parseEnvelope } from '../cosigning/parseEnvelope.ts';
import { leafValue } from './createHandshake.ts';

// What you show someone to connect (operator, 2026-11-30: "it's all default
// hidden except your first name"). Before this, a handshake or a membership
// QR carried the WHOLE signed ID card -- full name, birthday, location --
// to anyone who scanned it. Now it carries a sealed proof of one field, the
// name people see you as (display_name, your first name). The rest of the
// card stays on your phone; the proof still shows the card is really yours
// and unchanged, because the signatures cover the hidden fields too.
//
// Reading accepts both: this proof, and a whole card from someone whose
// Tapit predates it. A proof is verified (the signature must check over the
// whole card); the old whole-card form was never verified on scan, which
// stays as it was for that older form.

export interface IdentityRef {
  /** The person's identity key (the card's subject). */
  subject: string;
  /** The name they chose to show. */
  name: string;
}

export const IDENTITY_CODE_TAG = 'tapit-identity-proof';

/** The text to put in a QR: a proof of the name alone. */
export function identityCodeText(identity: Attestation): string {
  const bundle = multiDisclosureProof(identity, ['display_name']);
  return JSON.stringify({ tapit: IDENTITY_CODE_TAG, v: 1, bundle });
}

export function refOf(identity: Attestation): IdentityRef {
  return { subject: identity.subject, name: leafValue(identity, 'display_name') || 'Someone' };
}

function shownName(bundle: MultiDisclosureProofBundle): string | null {
  if (bundle.root.node !== 'branch') return null;
  for (const c of bundle.root.children) {
    if (c.node === 'leaf' && c.name === 'display_name' && typeof c.value === 'string') return c.value;
  }
  return null;
}

/** Read a scanned identity code: a name-only proof, or an older whole card. Throws when it is neither. */
export function readIdentityCode(raw: string): IdentityRef {
  let obj: unknown;
  try {
    obj = JSON.parse(raw.trim());
  } catch {
    throw new Error('That code is not an identity — ask them to show their identity code.');
  }
  const o = obj as { tapit?: unknown; v?: unknown; bundle?: MultiDisclosureProofBundle };
  // A Tapit code this version does not know (a newer format or kind) is
  // most likely from a newer Tapit; say so instead of "not an identity",
  // which reads as the other person's mistake.
  const newer = 'That code was made by a newer Tapit. Update Tapit (open it and pull down to refresh), then scan again.';
  if (o && typeof o.tapit === 'string' && o.tapit !== IDENTITY_CODE_TAG) throw new Error(newer);
  if (o && o.tapit === IDENTITY_CODE_TAG) {
    const b = o.bundle;
    if (o.v !== 1) throw new Error(newer);
    if (!b || b.meta?.kind !== 'identity') {
      throw new Error('That code is not an identity — ask them to show their identity code.');
    }
    let ok = false;
    try {
      ok = verifyMultiDisclosureProof(b).valid;
    } catch {
      ok = false;
    }
    if (!ok) throw new Error('That identity code does not check — ask them to show it again.');
    const name = shownName(b);
    if (!name) throw new Error('That identity code does not show a name.');
    return { subject: b.meta.subject, name };
  }
  const att = parseEnvelope(raw);
  if (att.kind !== 'identity') {
    throw new Error('That code is not an identity — ask them to show their identity code.');
  }
  return refOf(att);
}
