import type {
  Attestation,
  AttestationKind,
  FieldValue,
  SignInAttestation,
  SignInChallenge,
  TierName,
} from 'tapit-attest';

// Transport-agnostic message shapes for the Layer 2 inter-app
// signing pathway. The deeplink transport encodes these as
// base64-URL-decoded JSON in a query parameter; a Nostr NIP-46
// transport (later) would put them in event payloads. The shapes
// stay in this feature for v1; if multiple wallets in a fleet
// need them shared, hoist into tapit-attest.

/** Fields every request carries regardless of intent. */
interface SignRequestBase {
  v: 1;
  /**
   * Display name of the requesting app — what the operator sees
   * on the approval screen. NOT trusted: this is what the
   * requester claims to be, and the approval screen also shows
   * the callback URL host so the operator can sanity-check.
   */
  origin: string;
  /** Where to redirect the user after approve/decline. */
  callback: string;
  /** Optional nonce the requester sets to match this request with the grant. */
  nonce?: string;
}

/**
 * intent 'attest' — the wallet creates and signs a NEW attestation the
 * requester describes by kind/tier/subject/fields. The original v1 shape.
 */
export interface AttestSignRequest extends SignRequestBase {
  intent: 'attest';
  /** What kind of attestation. One of the seven library kinds. */
  kind: AttestationKind;
  /** Stakes tier — routine / notable / high_stakes. */
  tier: TierName;
  /** Who/what the claim is about. */
  subject: string;
  /** Plain claim fields the wallet will lay out as a Merkle field tree. */
  fields: Record<string, FieldValue>;
  /**
   * Present only when this request arrived over Nostr (recordRequestChannel.ts)
   * rather than a same-tab deeplink: approveRequest publishes the signed
   * record back to `requester_pubkey` (recordResponseChannel.ts) instead of
   * redirecting, so the requesting app never reloads this wallet -- which
   * is what made every redirect sign start from the unlock screen again.
   */
  response_channel?: {
    kind: 'nostr';
    requester_pubkey: string;
  };
}

/**
 * intent 'cosign-existing' — the wallet ADDS its signature to an
 * already-signed envelope the requester hands over, and returns the merged
 * multi-signature envelope. This is the mutual two-party attestation path
 * (e.g. a guest signs "I stayed here," the business co-signs the same
 * envelope). The claim is NOT changed — only a signature is added — so the
 * canonical envelopeId is identical before and after.
 */
export interface CosignSignRequest extends SignRequestBase {
  intent: 'cosign-existing';
  /** The already-signed envelope the wallet is asked to countersign. */
  envelope: Attestation;
  /**
   * Present only when this request arrived over Nostr (recordRequestChannel.ts)
   * rather than a same-tab deeplink: approveRequest publishes the signed
   * record back to `requester_pubkey` (recordResponseChannel.ts) instead of
   * redirecting, so the requesting app never reloads this wallet -- which
   * is what made every redirect sign start from the unlock screen again.
   */
  response_channel?: {
    kind: 'nostr';
    requester_pubkey: string;
  };
}

/**
 * intent 'sign-in' — the wallet answers a verifier-issued login challenge by
 * signing it, proving the user controls their key. NO new attestation is
 * created and NO funds move; the only thing produced is a SignInAttestation
 * carrying the user's public key, the echoed challenge, and a Schnorr
 * signature. The verifier (e.g. DynastyTrust) minted the challenge, persists
 * it, and checks the returned attestation against its own stored copy. The
 * challenge travels inside the request; the wallet signs the SAME challenge
 * verbatim so the verifier's echo check passes.
 */
export interface SignInSignRequest extends SignRequestBase {
  intent: 'sign-in';
  /** The verifier-issued, single-use challenge to answer. */
  challenge: SignInChallenge;
  /**
   * Present only when this request arrived via a QR/connect flow (the
   * verifier displays request as a QR instead of navigating this device
   * to it) rather than a same-tab deeplink. When set, approveRequest
   * publishes the signed grant back over Nostr to `requester_pubkey`
   * instead of redirecting to `callback` -- there is no page to redirect
   * to when the request was scanned from a different device than the
   * one that will end up signed in. `requester_pubkey` is the EPHEMERAL
   * pubkey the verifier minted for this one request (DynastyTrust's
   * wallet-signin.ts's startTapitConnectRequest); mirrors
   * PsbtCosignSignRequest.response_channel exactly, same shape, same
   * one-request-only reply-key discipline on the sender's side.
   * `callback` above is still required by the base shape but is never
   * used for navigation in this case.
   */
  response_channel?: {
    kind: 'nostr';
    requester_pubkey: string;
  };
}

/**
 * intent 'psbt-cosign' — Cut B (docs/build-map-and-cut-lists.md DT-4;
 * docs/integration-phase1-signin-and-bridge.md B1, DynastyTrust repo).
 * A DynastyTrust vault-spend PSBT is signed by a key that lives in Tapit.
 * The signature itself is NOT an attestation and the grant carries no
 * envelope for it — it is a Bitcoin tapscript signature, and the wallet
 * treats it with the weight that implies. Every successful signature
 * DOES additionally produce its own separate, self-signed 'journal'
 * attestation recording that the signing happened (approveRequest.ts's
 * recordSignedTransactionJournalEntry) — a permanent record of the
 * event, not a redefinition of the tapscript signature itself, built
 * only from what's independently verifiable in `psbt_hex` (inputs,
 * output amounts/scripts), never from `vault_context`'s claims.
 * `psbt_hex` is the PSBT to add this wallet's signature to; `vault_context` is the
 * requester's OWN description of which vault this is, used only to
 * locate a matching held vault-membership attestation (vaultTrail.ts)
 * and to label the banner — never trusted for the amount, destination,
 * or which script actually gets signed. Those are always read back out
 * of `psbt_hex` itself by the approval flow, per the risk register's "no
 * rogue signing" rule: the wallet verifies the request against an
 * attestation trail it already holds, not against claims inside the
 * request.
 */
export interface PsbtCosignSignRequest extends SignRequestBase {
  intent: 'psbt-cosign';
  /** The PSBT (hex-encoded) to sign an input of. */
  psbt_hex: string;
  vault_context: {
    /** Must byte-match a held vault-membership attestation's descriptor. */
    vault_descriptor: string;
    /** Display label only — never trusted for anything security-relevant. */
    vault_name?: string;
  };
  /**
   * Present only when this request arrived over Nostr (psbtCosignChannel.ts)
   * rather than a same-tab deeplink. When set, approveSignRequest publishes
   * the signed PSBT back over Nostr to `requester_pubkey` instead of
   * redirecting to `callback` — a Nostr-delivered request has no page to
   * redirect to. `requester_pubkey` is the EPHEMERAL pubkey DynastyTrust
   * minted for this one request (tapit-nostr-cosign.ts); it keeps that
   * keypair's private half alive in memory only long enough to decrypt the
   * reply, the same one-request-only identity discipline the request side
   * already uses. `callback` above is still required by the base shape but
   * is never used for navigation in this case.
   */
  response_channel?: {
    kind: 'nostr';
    requester_pubkey: string;
  };
}

/**
 * intent 'share-proof' (2026-11-29) -- the requester asks for a proof of
 * ONE of the operator's own Journal entries, showing only the fields it
 * names. Nothing new is signed: the entry is already signed; the operator
 * picks which entry, sees exactly what will show, and confirms with Face ID.
 * Over Nostr only. The family game uses it so a proof arrives by itself
 * instead of by Copy and paste.
 */
export interface ShareProofSignRequest extends SignRequestBase {
  intent: 'share-proof';
  /** Field names the proof shows, e.g. ["title"]. Everything else stays hidden. */
  fields: string[];
  /** Suggest entries with this exact title first (e.g. "Time capsule"). Optional. */
  title?: string;
  /** Which of the person's records to offer: Journal entries (the default),
   *  or the record Tapit signed when helpers got them back in. */
  record?: 'journal' | 'recovery-succession' | 'identity';
  /** Write the entry here instead of picking one (operator, 2026-11-29: "you're
   *  confused" picking from every entry): Tapit opens a short composer with
   *  this title fixed, the person writes, signs with Face ID, and the proof
   *  of `fields` goes back at once. */
  compose?: { title: string; category?: string; prompt?: string };
  /** One line for the operator: what the proof is for. */
  purpose: string;
  response_channel: {
    kind: 'nostr';
    requester_pubkey: string;
  };
}

/**
 * intent 'vault-join' (2026-11-30, operator: "I just enter their [Tapit] ...
 * and they receive vault invites") -- a vault app invites this wallet to a
 * vault seat and asks for its Bitcoin signing key (money-key/). The answer
 * is the signed join code (money-key/joinCode.ts): the money key's public
 * half and this wallet's identity, signed by the identity. Nothing private
 * leaves. Over Nostr only.
 */
export interface VaultJoinSignRequest extends SignRequestBase {
  intent: 'vault-join';
  /** The vault's name, as the inviter wrote it. */
  vault_name: string;
  /** The seat, e.g. "Kid" or "Everyday". */
  as_label: string;
  /** Which coins: decides the key's path (m/48'/0' or /1'). */
  network: 'bitcoin' | 'testnet' | 'signet';
  response_channel: {
    kind: 'nostr';
    requester_pubkey: string;
  };
}

/**
 * intent 'pick-contact' (2026-11-30, operator: "Build the pick from my Tapit
 * version") -- an app the person uses asks THEM to pick one of the people
 * they have handshaken with, e.g. DynastyTrust filling "Their Tapit" on a
 * vault invite. Only the one person picked goes back (their name and Tapit
 * key, both already public); the rest of the contact list never leaves.
 * Over Nostr only.
 */
export interface PickContactSignRequest extends SignRequestBase {
  intent: 'pick-contact';
  /** One line: what the person is picked for. */
  purpose: string;
  response_channel: {
    kind: 'nostr';
    requester_pubkey: string;
  };
}

export type SignRequest =
  | AttestSignRequest
  | CosignSignRequest
  | SignInSignRequest
  | PsbtCosignSignRequest
  | ShareProofSignRequest
  | VaultJoinSignRequest
  | PickContactSignRequest;

export interface SignGrant {
  v: 1;
  nonce?: string;
  /**
   * The signed envelope. Public — keys do not leave the wallet. For a
   * cosign-existing grant this is the merged multi-signature envelope.
   * Present for 'attest' and 'cosign-existing' grants; ABSENT for a
   * 'sign-in' grant, which carries `signIn` instead.
   */
  envelope?: Attestation;
  /**
   * The signed login proof. Present ONLY for a 'sign-in' grant. A
   * SignInAttestation is NOT an Attestation envelope (different shape, no
   * Merkle field tree, no anchoring), so it gets its own explicit field
   * rather than being shoehorned into `envelope`. The verifier reads this,
   * matches the echoed challenge against its stored copy, and checks the
   * signature against the user's public key — no key material crosses the
   * wire, only the public key and the signature.
   */
  signIn?: SignInAttestation;
  /**
   * Present ONLY for a 'psbt-cosign' grant: the PSBT hex with this
   * wallet's tap_script_sig injected into the matching input. Not
   * finalized and not broadcast — the requester still needs to merge
   * every cosigner's partial signature and finalize (DynastyTrust's
   * existing mergePsbts + /api/psbt-finalize path, unchanged).
   */
  psbt_hex?: string;
  /** intent 'share-proof': the disclosure proof (with its Bitcoin anchor when it has one). */
  bundle?: unknown;
  /** Present ONLY for a 'vault-join' grant: the signed join code. */
  joinCode?: string;
  /** Present ONLY for a 'pick-contact' grant: the one person picked. */
  contact?: { pubkey: string; name: string };
}

export type SignDeclineReason =
  | 'user_declined'
  | 'invalid_request'
  | 'unsupported_intent'
  | 'unknown_kind'
  | 'unknown_tier'
  | 'invalid_envelope'
  | 'invalid_psbt'
  | 'no_vault_trail'
  | 'unknown_leaf_script';

export interface SignDecline {
  v: 1;
  nonce?: string;
  reason: SignDeclineReason;
  /** Human-readable detail; never carries wallet state. */
  detail?: string;
}
