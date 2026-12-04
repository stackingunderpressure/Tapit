import type { FeatureManifest } from '../../shared/lib/manifest.ts';

export const manifest: FeatureManifest = {
  slug: 'proof-collection',
  born: '2026-11-28',
  purpose:
    'Letters you carry. Pick records someone else signed for you (connections, family, memberships, confirmed journal entries) and hand over a link; the other person opens it at /verify, with or without Tapit, and sees each letter checked on their own device: what it says, that every signature is genuine, and when it was dated in Bitcoin. No scores, no lookups, no network.',
  touches: [
    'src/features/proof-collection/**',
    'src/features/disclosure/VerifyProofScreen.tsx',
    'src/features/wallet-core/HomeScreen.tsx',
    'src/features/wallet-core/useInboxAccepts.ts',
    'src/features/wallet-core/useInboxRouting.tsx',
    'src/features/transport/envelopeRoute.ts',
    'src/features/transport/peerCopy.ts',
    'src/App.tsx',
  ],
  depends_on: ['disclosure', 'connections', 'qr', 'wallet-core', 'transport', 'anchoring', 'messaging'],
  pause_safe: true,
  removal_safe: false,
  monetizable: false,
  notes:
    "Operator, 2026-11-28, after rejecting a scored trust map: \"Only what I choose to show you. If it helps it helps if not sorry. Maybe you show me proof I see it and decide. That's the whole thing.\" Slice 1 of the 'letters you carry' mockup (claude.ai/artifact/EDxJtrGQKgUsFj2bP4MqL5). A letter = a held attestation with at least one valid signature from a key not in this wallet's keyHistory. The bundle (type 'tapit-proof-collection') carries the whole signed envelopes with their anchors, the holder's identity and key history, and the holder's own labels for signers -- shown to the reader as the holder's word, never as checked. The reader's checks: every signature genuine (verifyEnvelope), the Bitcoin date re-verified against the envelope digest (verifyProofAnchor), and whether the letter names the holder (subject or a signer is one of the holder's keys). Honest limits shown on screen: a letter proves who signed and when, not that it is true; an unknown signer is only a name; a link can be passed on like a paper reference. Slice 2 (same day, 'stack it'): letters of reference -- 'Write a letter for someone' signs a credential marked letter_v about a connection (writer keeps a copy, Bitcoin date queued) and sends it; it arrives in their Inbox as 'Keep this letter' (routeFor 'letter-receive'), and keepLetter refuses one that is not genuine or not about this wallet. /proof/view opens shown letters INSIDE the reader's wallet: signers they know are named from their own connections, 'Check privately with my people' and 'Ask for something more current' send ordinary encrypted chats (a holder who is not a connection sees it under strangers in the Inbox); /verify links 'Open in my Tapit'. Known gaps: names are matched by identity key, so a signer who rotated keys may show as unknown; still not built: signer key-replacement display, and proving the person showing the link is the holder.",
};
