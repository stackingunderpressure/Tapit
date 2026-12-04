<div align="center">

# 🔑 Tapit Wallet

### Your identity is not a row in someone else's database.

**A sovereign identity wallet.** It generates and holds your keypair, and it is the
Merkle holder of the signed attestations that make up your verifiable life —
identity, relationships, credentials, agreements.

It is the one place your private keys ever live, and the hub every other app
connects **to** in order to get something signed.

<br>

![gates](https://img.shields.io/badge/gates-typecheck%20%E2%80%A2%20lint%20%E2%80%A2%20test%20%E2%80%A2%20build-brightgreen?style=for-the-badge)
![tests](https://img.shields.io/badge/tests-1168%20passing-brightgreen?style=for-the-badge)
![core](https://img.shields.io/badge/tapit--attest-191%20passing%20%C2%B7%204%20skipped-brightgreen?style=for-the-badge)

![stack](https://img.shields.io/badge/React_18-20232A?style=flat-square&logo=react)
![vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![ts](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![tailwind](https://img.shields.io/badge/Tailwind-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![server](https://img.shields.io/badge/No_server_%C2%B7_cloud_off-3ECF8E?style=flat-square)
![bitcoin](https://img.shields.io/badge/Anchored_to_Bitcoin-F7931A?style=flat-square&logo=bitcoin&logoColor=white)
![nostr](https://img.shields.io/badge/Nostr_native-8E44AD?style=flat-square)

</div>

---

## The inversion

Today your professional standing is rented from LinkedIn. Your customer history is
scattered across CRMs you cannot read. Your community standing sits on a platform
that can suspend you tomorrow. **You do not own any of it.**

Tapit makes identity a thing you *hold*.

| | **Rented identity** | **Held identity** |
|---|---|---|
| **Where it lives** | A company's database | A keypair on your device |
| **Who can revoke it** | Them, silently, at any time | No one |
| **Who can read it** | Them, their partners, their acquirer | Only who you show |
| **What proves it** | Their word | Math |
| **If you lose the device** | Beg support | Rebuild from the people who signed you |
| **If the company dies** | So does your history | Nothing happens |

**The core promise:** one identity per person, owned by them, that every app can
request signatures from and every other wallet can verify — *without anyone
trusting a platform.* Including us.

---

## 🌉 The mission — we are the bridge, and the bridge teaches

Everything Tapit does **already exists** in the world. Shamir secret sharing.
Schnorr signatures. OpenTimestamps anchoring. Web-of-trust. Threshold schemes.
We invented none of it.

> **Our job is to package these existing tools so an ordinary person can do
> something they never could have done before — hold their own keys, split a
> secret among the people they trust, prove a moment happened and can't be
> tampered with, recover what they'd otherwise lose forever — _without having to
> understand the cryptography first._**

But the product is the bridge **and the education**. A person should be able to
tap it and, through the act of using it, learn what they're doing and why it is
good for their own sovereignty. That discovery process — **sovereignty literacy
delivered through use**, in plain, non-biased language, assembled for the
individual's benefit above any group's, any company's, or our own — *is* the app.

We are not mesmerizing users or farming their attention. We hand them a tool and
teach them to be free with it, the way the calculator handed people math they
could never have done by hand.

Every cut has two jobs: make the capability **reachable**, and leave the person a
little more **able to have chosen it themselves**. A cut that does the first
without the second is half done.

> Built for the operator and his family first: **if it only ever works for one
> family, it already succeeded.** Offered as a gift to anyone who hits the same walls.

---

## 🧬 One primitive, everything else is composition

This is the load-bearing idea. Identity is the genesis key; the *active* key is
whatever the verifiable succession chain resolves to; and every claim is a signed
envelope on a Merkle field tree, optionally anchored to Bitcoin.

```mermaid
flowchart LR
  G["🌱 Genesis key<br/><i>who you started as</i>"] --> S["⛓️ Succession chain<br/><i>rotations, adoptions, recoveries</i>"]
  S --> A["🔑 Active key<br/><i>who you are right now</i>"]

  C["📄 A claim<br/>name • birthday • relationship<br/>credential • agreement"] --> M["🌳 Merkle field tree<br/><i>each field its own leaf</i>"]
  M --> E["✍️ Signed envelope"]
  A -.signs.-> E
  E --> O["₿ OpenTimestamps anchor<br/><i>tamper-evident in time</i>"]
  E --> D["🔍 Selective disclosure<br/><i>prove one leaf, reveal nothing else</i>"]
```

That single abstraction is why key rotation, identity adoption, disclosure proofs,
social recovery, org governance and peer-mediated key release all **fall out as
composition rather than new mechanism.**

Prove you're over 21 without showing your birthday. Prove a relationship without
exposing your contacts. Rotate your key without becoming a stranger.

### The thesis in one page

The full argument, kept short. It describes only what `tapit-attest` implements.

1. **The primitive.** Every attestation is one envelope: a signer (one or more x-only secp256k1
   keys), a subject, a claim, an issued-at time, an optional anchor, and signatures. The claim is
   a tree of named fields — scalars are leaves, nested objects are branches, keys sorted at every
   depth so the same claim always yields the same tree. Kind (identity, relationship, credential,
   agreement, prediction, meta) is a label, not a code path; trust tiers are configuration
   evaluated by one routine.
2. **Commitment.** Each node is hashed under a domain-separated tag; the top branch's hash is the
   field-tree root. The envelope's metadata is hashed on its own and the digest binds the two.
   Every signer signs the digest and any anchor stamps it — so changing any field, at any depth,
   or the subject, tier, or timestamp invalidates every signature.
   ```
   leafHash   = taggedHash(tapit/leaf,   canonicalJson{name, value})
   branchHash = taggedHash(tapit/branch, name ‖ childHashes…)
   metaHash   = taggedHash(meta,         canonicalJson{v, kind, tier, subject, issuedAt})
   digest     = taggedHash(tapit/root,   metaHash ‖ fieldTreeRoot(claim))
   ```
3. **Selective disclosure.** Because the claim is a Merkle tree, one leaf can be proven without
   revealing its siblings: the proof carries the metadata, the disclosed leaf, the sibling hashes
   up to the root, and the signatures. The verifier rebuilds the root, recomputes the digest, and
   checks each signature. The undisclosed fields never leave the holder. Multi-leaf proofs use the
   same construction.
4. **Continuity across keys.** A key is not the identity. A retiring key signs a succession link
   naming its successor; each link records the previous link's hash, forming a chain from the
   genesis key to the active key. Altering an earlier link breaks every hash after it. A verifier
   resolves "who is this now" by walking the chain, so rotating or replacing a key never interrupts
   the identity — the attestations, which name the subject, persist.
5. **Time.** A digest can be anchored through OpenTimestamps, which aggregates hashes into a
   Merkle tree and commits the root in a Bitcoin transaction. The proof shows the envelope existed
   at or before that block — enough to refute backdating and to order any two attestations — while
   only the hash, never the content, leaves the device.
6. **Composition.** With those four in place, nothing else needs a new mechanism: recovery
   Shamir-splits the symmetric backup key (never the signing key) across trusted peers; a
   relationship carries its verification tier as a signed field a verifier always sees; a group's
   signature is its members' signatures accumulated under a recomputable weight, with no group
   master key.

```mermaid
flowchart TB
  M["envelope metadata<br/>v · kind · tier · subject · issuedAt"] --> MH["metaHash"]
  L1["display_name"] --> R["field-tree root<br/><i>tapit/branch over tapit/leaf hashes</i>"]
  L2["birthday"] --> R
  L3["key"] --> R
  MH --> D["digest = taggedHash(tapit/root, metaHash ‖ root)"]
  R --> D
  D --> S["BIP-340 Schnorr signature(s)"]
  D --> A["OpenTimestamps anchor (optional)"]
```

*Scope: every construction above is implemented and tested in `tapit-attest` — the field tree and
digest, BIP-340 signatures over secp256k1, single- and multi-leaf disclosure proofs, the
succession chain, OpenTimestamps anchoring, Shamir recovery. It composes standard primitives and
introduces no new cryptography.*

---

## ✅ What it does today

Not a roadmap. These are shipped, tested, and working end-to-end.

**🔐 Identity & keys**
- Passphrase key generation behind a double-warn gate — BIP340, Nostr-compatible by construction
- Identity attestation with **OpenTimestamps Bitcoin anchoring**, pending → confirmed with block height
- **Import an existing nsec** at onboarding, *or* adopt one into a wallet you've already built —
  both non-destructive via the succession chain. Bring your Nostr identity in from either direction.

**👥 People & trust**
- Peer relationship attestations — in-person (3-QR handshake) and remote (over Nostr), typed by relationship
- **NIP-17 gift-wrapped encrypted chat**, rotation-safe on both send and receive
- Family units with member ratification, rendered as a Tree ring; organizations with a six-kind join-policy substrate

**🛡️ Recovery & custody**
- **Shamir-split social recovery** — designate a cohort, distribute shares, run the ceremony
- Layered backup: the device, an encrypted backup file you keep, and peer rebuild.
  **No single holder — ours included — can read it or is a sole point of failure.**
- Peer-mediated key-release substrate: identity-leaf credentials, release-authority envelopes, gated-release verification

**🔍 Proof & disclosure**
- Multi-leaf and single-leaf selective disclosure proofs
- The verifier path runs **outside the auth gate** — a wallet-less stranger can verify at `/verify`
  without downloading anything, without an account, without trusting us — and is walked through
  the fingerprint, the Merkle re-derivation from only the disclosed fields, and the signature
  in plain language, with an honest line on what the Bitcoin anchor does and doesn't prove

**🔗 Connection & expression**
- Layer 2 inter-app signing: an app sends a `SignRequest` → you see a plain-English approval screen → it gets a `SignGrant`
- Sign-in requests over Nostr, answered live with no page reload
- **Bitcoin vault co-signing with a separate money key** — from the same 24 words, on the multisig
  path, never your identity key; each vault gets its own branch so no two vaults share a key on
  the blockchain. A vault app (DynastyTrust) invites you, you send the key, and later you approve
  its spends after a plain review. First real-bitcoin spend signed this way: 2 December 2026.
  Tapit warns before signing for an older vault that holds your identity key instead
- Nostr kind-0 profile publishing and kind-1 "Share to Nostr" on journal entries
- A journal/diary primitive with categories, attachments and anchoring

---

## 🏛️ Architecture — four layers, built bottom-up

```mermaid
flowchart TB
  subgraph L4["Layer 4 · Surface"]
    UI["📱 Mobile-first PWA · 375px · 44pt targets"]
    BOT["🤖 Wallet bot — dormant by design"]
  end
  subgraph L3["Layer 3 · Mycelium peer network"]
    P["🍄 Wallet-to-wallet discovery + mutual verification"]
  end
  subgraph L2["Layer 2 · Inter-app pathway"]
    R["🔌 SignRequest → approval → SignGrant"]
  end
  subgraph L1["Layer 1 · The core"]
    W["🧱 tapit-attest — Wallet object, envelopes, Merkle trees, signing"]
  end
  UI --> R
  BOT -.-> UI
  P --> W
  R --> W
  W --> K[("🔑 Keys — device only, encrypted at rest")]
```

`tapit-attest` is inherited from the chassis and consumed as a `file:` dependency.
**It is never re-implemented — one library, one envelope standard, fleet-wide.**

### The zero-knowledge line

**The cloud is off.** The live app is the sovereign build (`npm run build:sovereign`,
what Netlify deploys): no account, no server. The wallet lives on your device, your
backup is an encrypted file you keep, and your peers can help rebuild it. That build
fails if any Supabase code ends up in it (`scripts/check-no-supabase.mjs`), so "off"
is checked by a script, not a promise.

The cloud code is kept in the repo (`supabase/`, and `npm run build` without the
sovereign mode) in case it is ever turned back on. If it is, the line it holds is this:

```
   Your device  ─────────► encrypt client-side ─────────►  Supabase
   plaintext keys              PBKDF2 + passphrase           ciphertext only
   in memory only                                            forever
```

| The host would see | The host could **never** see |
|---|---|
| That a blob exists | Your private key |
| Who owns the row (RLS-scoped) | Any attestation's contents |
| When it was updated | Your relationship graph |

A backend that could read your attestation graph would betray the entire premise.
**The user's keys never leave the wallet unencrypted — that rule outranks every
other rule in this repo.**

---

## 🚀 Quickstart

```bash
npm install
npm run dev          # http://localhost:5173
```

Verify everything the way CI does:

```bash
npm run verify       # typecheck → lint → test → build → baseline → doctrine
```

> **Note:** `tapit-attest` and `bip341-psbt-signer` are local `file:` dependencies.
> `npm run build` builds them via `prebuild`; if you run `npm test` on a fresh
> clone first, build them once with
> `npm --prefix tapit-attest run build && npm --prefix bip341-psbt-signer run build`.

**Environment** — the live sovereign build needs none. If the cloud build is ever
turned back on it needs `SUPABASE_URL` and `SUPABASE_ANON_KEY`; the dormant wallet bot
will need `ANTHROPIC_API_KEY` server-side when it is built. Names only, values never in the repo.
**Never** a user's private key or seed. Those are not env vars, are never logged,
and are never committed.

---

## 🗺️ Repo map

```
src/features/<slug>/     30 feature modules — each with a manifest.ts and an index.ts edge
  wallet-core/           the keypair, succession chain, Merkle holder
  identity-gate/         peer-mediated key release, release-authority envelopes
  recovery/              Shamir social recovery
  disclosure/            selective-leaf proofs + the public verifier
  messaging/             NIP-17 gift-wrapped chat
  anchoring/             OpenTimestamps → Bitcoin
  family-tree/  governance/  journal/  sign-request/  ...
tapit-attest/            the inherited core library — never re-implemented
bip341-psbt-signer/      Taproot PSBT cosigning
supabase/                migrations + edge functions (cloud, off; kept)
```

A feature is something you can **pause, price, or remove cleanly** — its
`manifest.ts` says so, and a test fails if it's missing.

---

## 📊 Status

| Layer | State |
|---|---|
| **1 — Identity core** | Majority shipped |
| **2 — Inter-app signing** | Shipped (deeplink + Nostr; NIP-46 transport swap deferred) |
| **3 — Peer network** | Substantially shipped |
| **4 — Wallet bot** | **Deferred by design** — scaffolding dormant, awaiting its phase |

**Next cuts:** the release-ceremony UX (the architectural keystone — every
downstream custody story composes against it) and NIP-05 verification.

Deferred is not debt. The wallet bot, the hub layer, and the air-gapped
hardware-signing path are answers to "why doesn't it do X yet," confidently
framed, not apologized for.

---

## ⚖️ How this repo is built

**The four gates are the floor.** typecheck → lint → test → build. Green, or
honestly marked UNVERIFIED. Never a claim of green that wasn't run.

**The Wedge Test.** Every idea passes before it earns build time: Is it already
solved by something you could just pick up? Is it the wedge, or plumbing? Will the
platforms commoditize it in 6–12 months? Is it uniquely valuable to a *real
human*? Build only the wedge, or plumbing that names the wedge it serves.

**Anti-features.** Not a coin wallet — it holds identity and reputation, shows no
balances and never sends a payment on its own. It does carry one Bitcoin signing key, made
from your same 24 recovery words and kept apart from your identity, so it can be **one
co-signer** of a vault another app built; the coins live in that vault, never in Tapit. Not a chatbot. Not a Nostr feed reader. Not an embedded module inside
another app. And it never re-implements `tapit-attest`.

---

## 📜 Open source, and the trust framework

MIT licensed — see [`LICENSE`](LICENSE). The two libraries under the hood carry
their own copies of the same license and are meant to be **lifted out and
reused**: [`tapit-attest/`](tapit-attest) is the standalone signed-attestation
primitive (BIP340 Schnorr, Merkle field tree, OpenTimestamps anchoring, Shamir
recovery, succession chains, the `Wallet` core), and
[`bip341-psbt-signer/`](bip341-psbt-signer) is a focused Taproot / PSBT signer.
Fork them, use them, build your own bridge — that's what they're for. We
invented none of the cryptography; the only new thing is composing it so an
ordinary person can use it without understanding it first.

[**`TRUST_FRAMEWORK.md`**](TRUST_FRAMEWORK.md) is the forkable playbook for the
other half of the thesis: how a town, a church, or any small group forms its
own signature and starts vouching for its own people — no group key, no
permission, just accreted signatures anyone can verify. Mechanism plus a
playbook; the group runs its own thing.

---

<div align="center">

### Identity is the attestations, not the key.

Keys rotate. Attestations persist. Lose your key and your friends sign
*"this is the new me"* — the new keypair joins the succession chain, and to the
outside world your identity was never interrupted.

**The wallet is not the single point of failure. There isn't one.**

<br>

*Built on `tapit-attest`. Anchored to Bitcoin. Owned by you.*

</div>
