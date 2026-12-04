import { currentIdentity } from './currentIdentity.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Attestation, Wallet } from 'tapit-attest';
import type { RelayStatus, Transport } from '../transport/transport.ts';
import { envelopeId } from 'tapit-attest';
import { createInboxEnvelopeHandler } from './inboxEnvelopeHandler.ts';
import { walletStore } from '../storage/walletStore.ts';
import { prefsStore, DEFAULT_PREFS, type Prefs } from '../storage/prefsStore.ts';
import { dismissedInboxStore } from '../storage/dismissedInboxStore.ts';
import { DEFAULT_RELAYS } from '../transport/defaultRelays.ts';
import { useSession } from '../auth/useSession.ts';
import { PassphrasePrompt } from './PassphrasePrompt.tsx';
import { UnlockPrompt } from './UnlockPrompt.tsx';
import { IdentityCeremony } from './IdentityCeremony.tsx';
import { createWallet } from './createWallet.ts';
import { createWalletFromImport } from './createWalletFromImport.ts';
import { adoptExistingKey } from './adoptExistingKey.ts';
import { SecureWalletPrompt } from './SecureWalletPrompt.tsx';
import { WalletLoadingSplash, WalletOnboardingSplash } from './WalletSplash.tsx';
import { useTransportPublish } from './useTransportPublish.ts';
import { useAnnouncementOutboxWorker } from './useAnnouncementOutboxWorker.ts';
import { unlockWallet } from './unlockWallet.ts';
import {
  createIdentityAttestation,
  type IdentityInput,
} from './createIdentityAttestation.ts';
import { holdDevicePasskey } from '../presence/createPresence.ts';
import type { EnrollResult } from '../presence/webauthn.ts';
import { saveWallet } from './saveWallet.ts';
import { WalletContext, type WalletContextValue } from './WalletContext.ts';
import {
  startAnchorWorker,
  type WorkerHandle,
} from '../anchoring/anchorWorker.ts';
import type { StoredBlob } from '../storage/localStore.ts';
import { useIdleLock } from './useIdleLock.ts';
import { useAutoBackup } from './useAutoBackup.ts';
import { useTheme } from '../theme/useTheme.ts';
import {
  consumePendingOnboarding,
  peekPendingOnboarding,
} from '../onboarding/pendingOnboarding.ts';
import { applyOnboardingBundle } from '../onboarding/applyOnboardingBundle.ts';
// connectWallet is dynamically imported below so the transport stack
// (Nostr WebSocket client, NIP-44 encryption surface) only loads when
// the operator opts into the Mycelium network. Type-only import here
// is free.
import type { WalletConnection } from '../transport/connectWallet.ts';
import type { InboxEnvelope } from '../transport/encryptedInbox.ts';
import { useChatTransport } from '../messaging/useChatTransport.ts';
import { useInboxEnvelopePersistence } from './useInboxEnvelopePersistence.ts';

type Phase =
  | { kind: 'checking' }
  | { kind: 'first-login' }
  | { kind: 'onboarding-setup' }
  | { kind: 'locked'; stored: StoredBlob }
  | { kind: 'needs-identity'; wallet: Wallet }
  | { kind: 'unlocked'; wallet: Wallet };

interface Props {
  children: React.ReactNode;
}

function findIdentity(holdings: Attestation[], walletKey: string): Attestation | null {
  // The newest card wins (currentIdentity.ts), so "Update my ID card" takes effect.
  return currentIdentity(holdings, walletKey);
}

export function WalletProvider({ children }: Props) {
  const session = useSession();
  const ownerId = session.session?.user.id;

  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [holdings, setHoldings] = useState<Attestation[]>([]);
  // Seed from DEFAULT_PREFS (the single source of truth in prefsStore)
  // so any updatePrefs call firing before the disk-prefs-load completes
  // does not persist stale placeholders. Operator bug 2026-05-30: a
  // prior hand-copied `nostrRelays: []` initial placeholder raced with
  // updatePrefs writes, persisting empty arrays the load-merge could not
  // heal — wallets ended up with zero relays and could not deliver in
  // either direction. theme overridden to 'classic' here: pre-load we do
  // not yet know the saved theme and Classic is the safe pre-paint
  // default for the provider's own (non-onboarding) surfaces.
  const [prefs, setPrefs] = useState<Prefs>({
    ...DEFAULT_PREFS,
    theme: 'classic',
  });
  const [anchorWorker, setAnchorWorker] = useState<WorkerHandle | null>(null);
  // Set once, by onCreateIdentity, so the post-setup secure-your-wallet
  // step shows exactly once between the ceremony and the home screen.
  const [justCreatedIdentity, setJustCreatedIdentity] = useState(false);
  const [inboxEnvelopes, setInboxEnvelopes] = useState<InboxEnvelope[]>([]);
  // Mycelium transport relay-status snapshot. Null when the operator
  // has not opted into the network — UI uses this to hide the live
  // indicator entirely for non-Mycelium users. Subscribed from the
  // transport effect below; reset to null on tear-down.
  const [relayStatus, setRelayStatus] = useState<readonly RelayStatus[] | null>(null);
  // Live Mycelium transport. Null when locked, signed out, or opted
  // out. Lifted to state (not a ref) so useChatTransport can react
  // to availability — the chat hook subscribes when this becomes
  // non-null and tears down when it returns to null.
  const [transport, setTransport] = useState<Transport | null>(null);
  // Holds the relay-status unsubscribe so the effect cleanup can call
  // it before closing the transport.
  const statusUnsubRef = useRef<(() => void) | null>(null);
  // Live set of envelopeIds the operator has permanently dismissed.
  // Loaded from dismissedInboxStore on owner change and consulted
  // synchronously by the inbox handler so a relay replay of a
  // dismissed envelope is dropped on arrival — the only path that
  // suppresses an envelope the wallet holds no copy of (e.g. a
  // handshake whose peer wallet was deleted). A ref so the handler,
  // built once when the transport opens, always sees the latest set.
  const dismissedRef = useRef<Set<string>>(new Set());
  // Stable content-keyed string for the relay list so the transport
  // effect re-runs when the list content changes (not its reference).
  const relaysKey = useMemo(
    () => prefs.nostrRelays.join('\n'),
    [prefs.nostrRelays],
  );
  // Passphrase lives in state because it's exposed via context anyway
  // (callers need to encrypt photos, sign + persist on demand) — the
  // ref-with-tick pattern was a half-measure that did not survive the
  // context exposure. Cleared on sign-out by the session effect below.
  const [passphrase, setPassphraseState] = useState<string | null>(null);
  const passphraseRef = useRef<string | null>(null);

  function setPassphrase(value: string | null) {
    passphraseRef.current = value;
    setPassphraseState(value);
  }

  useEffect(() => {
    if (!ownerId) return;
    let alive = true;
    Promise.all([walletStore.load(ownerId), prefsStore.load(ownerId)]).then(
      ([stored, loadedPrefs]) => {
        if (!alive) return;
        setPrefs(loadedPrefs);
        if (stored) {
          setPhase({ kind: 'locked', stored });
          return;
        }
        // Fresh compose-before-login path. If FreshOnboarding stashed a
        // bundle just before verifyOtp resolved, jump straight into the
        // post-sign-in ceremony instead of showing PassphrasePrompt. The
        // bundle stays peek-only here; the onboarding-setup effect below
        // consumes it under a ref-guard so StrictMode's double-invoke
        // cannot apply it twice.
        const pending = peekPendingOnboarding();
        setPhase(
          pending ? { kind: 'onboarding-setup' } : { kind: 'first-login' },
        );
      },
    );
    return () => {
      alive = false;
    };
  }, [ownerId]);

  // Sign-out reset only (2026-08-15) -- populating dismissedRef moved into
  // the transport effect + useInboxEnvelopePersistence below (see those).
  useEffect(() => {
    if (!ownerId) dismissedRef.current = new Set();
  }, [ownerId]);

  // Fresh-onboarding bundle consumer. Runs once when the provider
  // enters the onboarding-setup phase: consumes the volatile bundle
  // FreshOnboarding stashed, generates the wallet under the captured
  // passphrase, signs the founding identity attestation, and lands the
  // operator in the unlocked phase. The ranRef guard stops StrictMode's
  // double-invocation running it twice; consume clears the holder so a
  // remount cannot pick up a stale bundle.
  const onboardingRanRef = useRef(false);
  useEffect(() => {
    if (phase.kind !== 'onboarding-setup') return;
    if (!ownerId) return;
    if (onboardingRanRef.current) return;
    onboardingRanRef.current = true;
    let cancelled = false;
    (async () => {
      const bundle = consumePendingOnboarding();
      if (!bundle) {
        // Should not happen — peek saw a bundle before we got
        // here — but recover gracefully by falling back to the
        // manual PassphrasePrompt flow.
        if (!cancelled) setPhase({ kind: 'first-login' });
        return;
      }
      try {
        // Branch on bundle.importedPrivateKeyHex so the Fresh
        // import-existing-nsec path (PLAN.md Tier 1 item 9, 2026-
        // 05-29) wraps the operator's imported keypair rather than
        // generating a fresh one. Same downstream applyOnboardingBundle
        // call signs the founding identity attestation and (optional)
        // first journal entry under whichever wallet was created.
        const wallet = bundle.importedPrivateKeyHex
          ? await createWalletFromImport(
              ownerId,
              bundle.passphrase,
              bundle.importedPrivateKeyHex,
            )
          : await createWallet(ownerId, bundle.passphrase);
        if (cancelled) return;
        const loadedPrefs = await prefsStore.load(ownerId);
        // Anchor worker has not started yet (its effect only fires
        // on unlocked/needs-identity); pass null so the entry queues
        // an anchor row, then the worker picks it up the moment
        // we transition. Same pattern createJournalEntry handles
        // for any caller without a live worker.
        await applyOnboardingBundle(
          wallet,
          ownerId,
          null,
          bundle,
          loadedPrefs.cloudSync,
        );
        if (cancelled) return;
        setPassphrase(bundle.passphrase);
        setHoldings(await wallet.holdings());
        setPrefs(loadedPrefs);
        // Fire the SecureWalletPrompt recovery-key reveal for Fresh too
        // (2026-09-04) — Fresh used to skip it, leaving cloud backup as the
        // only safety net.
        setJustCreatedIdentity(true);
        setPhase({ kind: 'unlocked', wallet });
      } catch (err) {
        console.error('onboarding setup failed', err);
        // The wallet may or may not have been created depending
        // on where the failure landed. Reset the ref so a retry
        // could run if the operator manages to stash a fresh
        // bundle, and fall back to first-login so they can pick
        // a passphrase manually and try again.
        onboardingRanRef.current = false;
        if (!cancelled) setPhase({ kind: 'first-login' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase.kind, ownerId]);

  // Start/stop the anchor worker as a function of unlock state.
  useEffect(() => {
    if (!ownerId) return;
    if (phase.kind !== 'unlocked' && phase.kind !== 'needs-identity') return;
    const worker = startAnchorWorker(ownerId);
    setAnchorWorker(worker);
    // A phone pauses timers while the app is in the background, so a stamp
    // confirmed overnight would wait up to a full round after the app is
    // opened again. Scan as soon as it comes back to the front (fix list
    // item 7, 2026-11-29). kick() keeps each row's own back-off.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void worker.kick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      worker.stop();
      setAnchorWorker(null);
    };
  }, [ownerId, phase.kind]);

  // Open the Nostr peer-transport when (a) the wallet is unlocked and
  // (b) the operator has opted into the Mycelium network. Closes on
  // lock, sign-out, or opt-out. Subscribing exposes the wallet's
  // pubkey to the relay set, so this stays default-off until the
  // operator turns it on in Settings. The transport module is
  // dynamically imported so users who never opt in pay zero bytes
  // for the WebSocket client.
  //
  // activeKey is derived per-render from the wallet's current
  // publicKey. Wallet.rotate() mutates the wallet object in place
  // and refresh() triggers a re-render via setHoldings — on the
  // post-rotation render this value evaluates to the new key,
  // React's dep-array shallow-compare sees the change, and the
  // effect tears down the old subscription and opens a new one
  // bound to the rotated key. Without this, the inbox would stay
  // subscribed to the pre-rotation pubkey forever.
  const activeKey =
    phase.kind === 'unlocked' || phase.kind === 'needs-identity'
      ? phase.wallet.publicKey
      : '';
  const activeWallet =
    phase.kind === 'unlocked' || phase.kind === 'needs-identity'
      ? phase.wallet
      : null;
  useEffect(() => {
    if (phase.kind !== 'unlocked' && phase.kind !== 'needs-identity') return;
    if (!prefs.nostrTransportEnabled) return;
    const wallet = phase.wallet;
    let conn: WalletConnection | null = null;
    let cancelled = false;
    // inboxEnvelopes NOT reset here — inboxEnvelopeStore persists it now.
    // Defensive guard: never call connectWallet with an empty relay set
    // even if prefs.nostrRelays slipped through empty (operator bug
    // 2026-05-30 — see the prefsStore.load recovery path comment).
    const relays =
      prefs.nostrRelays.length > 0 ? prefs.nostrRelays : DEFAULT_RELAYS;
    const onEnvelope = createInboxEnvelopeHandler({
      wallet,
      ownerId,
      passphraseRef,
      dismissedRef,
      setInboxEnvelopes,
      setHoldings,
      sendEnvelope: (peer, envelope) => sendEnvelopeRef.current(peer, envelope),
    });
    void (async () => {
      // 2026-08-15 (operator: "messages spamming Home Screen every open")
      // -- same relay-beats-IDB-read race already fixed for psbt-cosign/
      // vault-membership on 2026-08-11, never applied here. Awaited first.
      if (ownerId) {
        try {
          dismissedRef.current = await dismissedInboxStore.load(ownerId);
        } catch {
          // best-effort -- backlog replay just sees an empty set
        }
      }
      if (cancelled) return;
      const { connectWallet } = await import('../transport/connectWallet.ts');
      if (cancelled) return;
      conn = connectWallet(wallet, { relays, onEnvelope });
      const transport = conn.transport;
      setTransport(transport);
      const unsubStatus = transport.subscribeStatus((statuses) => {
        setRelayStatus(statuses);
      });
      statusUnsubRef.current = unsubStatus;
      // Chat-kind subscription is owned by useChatTransport (see
      // src/features/messaging/useChatTransport.ts) — it watches the
      // `transport` state above and subscribes/teardown automatically.
      //
      // PLAN.md Tier 1 item 7 — publish a kind-0 Nostr profile so the
      // wallet's pubkey resolves to a real named profile in other Nostr
      // clients instead of a naked key. Seeded from the operator's
      // identity attestation (read from the wallet's own holdings, not
      // the `holdings` state, so this doesn't widen the effect deps).
      // Best-effort + fire-and-forget: a publish failure is silently
      // swallowed (the profile re-publishes on the next connect), and a
      // wallet with no identity yet (needs-identity phase) produces no
      // event. kind-0 is replaceable by NIP-01, so re-publishing on
      // every connect just refreshes the relay's copy.
      // Empty profile unless the person switched it on (2026-11-23).
      void import('../transport/nostrProfile.ts')
        .then((m) => m.publishProfileOnConnect(transport, wallet, ownerId, () => cancelled))
        .catch(() => undefined); // best-effort; re-publishes on next connect
    })();
    return () => {
      cancelled = true;
      if (statusUnsubRef.current) {
        statusUnsubRef.current();
        statusUnsubRef.current = null;
      }
      if (conn) conn.close();
      setTransport(null);
      // chat + inbox envelopes NOT cleared here — both persist to IDB.
      setRelayStatus(null);
    };
    // relaysKey is a stable string derived from prefs.nostrRelays;
    // re-runs only when the content changes (not the reference).
    // activeKey is read directly from the wallet on each render —
    // Wallet.rotate() mutates the wallet in place so the phase
    // reference does not change, but the active publicKey getter
    // returns the new value. Including activeKey in deps ensures
    // the transport tears down and re-subscribes on the new key
    // after rotation; without it the subscription stays bound to
    // the pre-rotation pubkey and incoming events go to nowhere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, prefs.nostrTransportEnabled, relaysKey, activeKey]);

  // Permanent dismiss. Resolve the row to its envelope, persist the
  // stable envelopeId to dismissedInboxStore, update the live ref so
  // the handler suppresses future relay replays, and clear every
  // currently-shown row that shares that envelopeId (a single envelope
  // can arrive under several relay event-ids). Falls back to the
  // by-eventId filter when the row is already gone from state.
  const dismissInboxEnvelope = useCallback(
    (eventId: string) => {
      setInboxEnvelopes((prev) => {
        const target = prev.find((p) => p.eventId === eventId);
        if (!target) return prev.filter((p) => p.eventId !== eventId);
        const id = envelopeId(target.envelope);
        dismissedRef.current.add(id);
        if (ownerId) void dismissedInboxStore.add(ownerId, id);
        return prev.filter((p) => envelopeId(p.envelope) !== id);
      });
    },
    [ownerId],
  );

  // The three outbound-publish callbacks (sendEnvelope / publishPublicNote
  // / syncEnvelope) live in useTransportPublish — a cohesive unit, all
  // gated on transport + active wallet. Extracted to keep this provider
  // under the 800-line hard limit.
  const { sendEnvelope, publishPublicNote, syncEnvelope } = useTransportPublish(
    transport,
    activeWallet,
  );
  // Retries pending key-succession announcements until each peer acks
  // (CUT 3); sendEnvelopeRef also feeds the earlier onEnvelope ack-send.
  const { worker: announcementOutboxWorker, sendEnvelopeRef } =
    useAnnouncementOutboxWorker(ownerId, !!activeWallet, sendEnvelope);

  // Attach confirmed anchors back onto held attestations and persist
  // them, so backup/restore preserves the Bitcoin block height the
  // user has earned. envelopeId is stable across the anchor field
  // (it's not in the digest), so wallet.hold(updated) cleanly
  // replaces the existing record by id. Multiple confirmations on
  // app re-open get debounced into one save to avoid N parallel
  // PBKDF2 cycles.
  useEffect(() => {
    if (!ownerId || !anchorWorker) return;
    if (phase.kind !== 'unlocked' && phase.kind !== 'needs-identity') return;
    const wallet = phase.wallet;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let anyAttached = false;

    const off = anchorWorker.subscribe(async (row) => {
      if (row.state !== 'confirmed' || !row.anchor) return;
      const held = (await wallet.holdings()).find(
        (a) => envelopeId(a) === row.digestHex,
      );
      if (!held) return;
      if (
        held.anchor &&
        held.anchor.status === 'confirmed' &&
        held.anchor.btcHeight === row.anchor.btcHeight
      ) {
        return; // already attached + identical
      }
      const updated: Attestation = { ...held, anchor: row.anchor };
      try {
        await wallet.hold(updated);
      } catch (err) {
        console.warn('attach-anchor hold failed', err);
        return;
      }
      anyAttached = true;
      setHoldings(await wallet.holdings());
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        const pass = passphraseRef.current;
        if (!pass || !anyAttached) return;
        anyAttached = false;
        try {
          await saveWallet(wallet, pass, ownerId);
          setPrefs(await prefsStore.load(ownerId));
        } catch (err) {
          console.warn('post-anchor-attach save failed', err);
        }
      }, 2000);
    });

    return () => {
      off();
      if (saveTimer) clearTimeout(saveTimer);
    };
  }, [ownerId, anchorWorker, phase]);

  async function landAfterUnlock(wallet: Wallet) {
    const held = await wallet.holdings();
    setHoldings(held);
    const identity = findIdentity(held, wallet.identity);
    setPhase(
      identity ? { kind: 'unlocked', wallet } : { kind: 'needs-identity', wallet },
    );
  }

  const onCreate = useCallback(
    async (passphrase: string) => {
      if (!ownerId) throw new Error('no session');
      const wallet = await createWallet(ownerId, passphrase);
      setPassphrase(passphrase);
      setHoldings([]);
      setPhase({ kind: 'needs-identity', wallet });
      setPrefs(await prefsStore.load(ownerId));
    },
    [ownerId],
  );

  // Import-existing-nsec path (PLAN.md Tier 1 item 9). Same shape as
  // onCreate but uses createWalletFromImport so the wallet is built
  // around the operator's existing keypair rather than a freshly
  // generated one. The honest-disclosure surface in
  // ImportNostrIdentityPrompt has already informed the operator that
  // the keys-never-leave discipline is more nuanced for imported
  // identities; here we just do the cryptographic plumbing.
  const onImport = useCallback(
    async (passphrase: string, privateKeyHex: string) => {
      if (!ownerId) throw new Error('no session');
      const wallet = await createWalletFromImport(
        ownerId,
        passphrase,
        privateKeyHex,
      );
      setPassphrase(passphrase);
      setHoldings([]);
      setPhase({ kind: 'needs-identity', wallet });
      setPrefs(await prefsStore.load(ownerId));
    },
    [ownerId],
  );

  const onUnlock = useCallback(
    async (passphrase: string) => {
      if (phase.kind !== 'locked') throw new Error('not in locked state');
      const wallet = await unlockWallet(phase.stored.blob, passphrase);
      setPassphrase(passphrase);
      await landAfterUnlock(wallet);
    },
    [phase],
  );

  // Phase 5e-v — the recovery ceremony returns here on success with a
  // restored Wallet and the new passphrase the operator chose. The
  // RecoveryInitiatorModal has already called walletStore.save under
  // the new passphrase via exportRecoverableWithKData, so we just put
  // the wallet into context and transition to unlocked. Holdings
  // come from the restored wallet's internal store (rebuilt from the
  // snapshot during restoreFromKData).
  const onRecovered = useCallback(
    async (wallet: Wallet, passphrase: string) => {
      setPassphrase(passphrase);
      await landAfterUnlock(wallet);
    },
    [],
  );

  const onCreateIdentity = useCallback(
    async (input: IdentityInput, passkeyEnroll?: EnrollResult) => {
      if (phase.kind !== 'needs-identity') {
        throw new Error('not in needs-identity state');
      }
      if (!ownerId) throw new Error('no session');
      const passphrase = passphraseRef.current;
      if (!passphrase) throw new Error('passphrase not in memory; re-unlock');
      await createIdentityAttestation(phase.wallet, input);
      // If the ceremony's optional bind-Face-ID step produced a passkey
      // enrollment, hold the device-passkey credential as the first
      // sibling envelope to the identity — same moment, same wallet
      // key signing both, queued for the same OpenTimestamps anchor.
      if (passkeyEnroll) {
        await holdDevicePasskey(phase.wallet, ownerId, anchorWorker, passkeyEnroll);
      }
      await saveWallet(phase.wallet, passphrase, ownerId);
      await landAfterUnlock(phase.wallet);
      setPrefs(await prefsStore.load(ownerId));
      // Mark that identity was just created THIS session so the
      // post-setup secure-your-wallet step shows once, between the
      // ceremony and the home screen. Only set here — normal unlock and
      // recovery never trip it, so a returning operator is not nagged.
      setJustCreatedIdentity(true);
    },
    [phase, ownerId, anchorWorker],
  );

  const save = useCallback(async () => {
    if (phase.kind !== 'unlocked' && phase.kind !== 'needs-identity') {
      throw new Error('wallet must be unlocked to save');
    }
    if (!ownerId) throw new Error('no session');
    const passphrase = passphraseRef.current;
    if (!passphrase) throw new Error('passphrase not in memory; re-unlock');
    const wallet =
      phase.kind === 'unlocked' ? phase.wallet : phase.wallet;
    const outcome = await saveWallet(wallet, passphrase, ownerId);
    setPrefs(await prefsStore.load(ownerId));
    setHoldings(await wallet.holdings());
    return outcome;
  }, [phase, ownerId]);

  const refresh = useCallback(async () => {
    if (phase.kind !== 'unlocked' && phase.kind !== 'needs-identity') return;
    if (!ownerId) return;
    const held = await phase.wallet.holdings();
    setHoldings(held);
    setPrefs(await prefsStore.load(ownerId));
  }, [phase, ownerId]);

  // Adopt an operator-supplied existing Nostr key as the active signing
  // key. adoptExistingKey rebuilds a NEW Wallet around the old keypair
  // (persisting via saveWallet with K_data reuse), so we land the rebuilt
  // wallet into context the same way unlock/recovery do.
  const adoptKey = useCallback(
    async (oldPrivateKeyHex: string) => {
      if (phase.kind !== 'unlocked') throw new Error('wallet must be unlocked to switch keys');
      if (!ownerId) throw new Error('no session');
      const passphrase = passphraseRef.current;
      if (!passphrase) throw new Error('passphrase not in memory; re-unlock');
      const result = await adoptExistingKey(phase.wallet, passphrase, ownerId, oldPrivateKeyHex);
      await landAfterUnlock(result.wallet);
      setPrefs(await prefsStore.load(ownerId));
      return result;
    },
    [phase, ownerId],
  );

  const updatePrefs = useCallback(
    async (next: Partial<Prefs>) => {
      if (!ownerId) throw new Error('no session');
      const merged: Prefs = { ...prefs, ...next };
      await prefsStore.save(ownerId, merged);
      setPrefs(merged);
    },
    [prefs, ownerId],
  );

  const unholdEnvelope = useCallback(
    async (envelopeId: string) => {
      if (phase.kind !== 'unlocked' && phase.kind !== 'needs-identity') {
        throw new Error('wallet must be unlocked to unhold');
      }
      await phase.wallet.unhold(envelopeId);
      await save();
      await refresh();
    },
    [phase, save, refresh],
  );

  const { chatThreadsByPeer, sendChatMessage, purgePeerThread, blockSender } = useChatTransport({
    transport,
    wallet: activeWallet,
    ownerId: ownerId ?? null,
    passphrase,
    holdings,
  });
  useInboxEnvelopePersistence(ownerId ?? null, passphrase, inboxEnvelopes, setInboxEnvelopes, dismissedRef);

  // Compound peer-removal: drop the handshake envelope and clear the
  // chat thread with that peer in one go, then save+refresh once. The
  // chat-thread clear is keyed on the peer pubkey (case-insensitive),
  // not the envelope id, because thread state is per-peer rather than
  // per-handshake. The useChatPersistence debounce picks up the
  // shrunken Map and writes the smaller blob to IDB automatically.
  const removePeerConnection = useCallback(
    async (handshakeEnvelopeId: string, peerPubkey: string) => {
      if (phase.kind !== 'unlocked' && phase.kind !== 'needs-identity') {
        throw new Error('wallet must be unlocked to remove a peer');
      }
      await phase.wallet.unhold(handshakeEnvelopeId);
      purgePeerThread(peerPubkey);
      await save();
      await refresh();
    },
    [phase, save, refresh, purgePeerThread],
  );

  useEffect(() => {
    if (!session.session) setPassphrase(null);
  }, [session.session]);

  // Idle-lock: when the operator has been inactive for prefs.idleTimeoutMs,
  // transition back to the locked phase and clear the in-memory passphrase.
  // The wallet's encrypted snapshot is reloaded so the unlock prompt has
  // the latest blob to decrypt against. Only active when phase is
  // unlocked or needs-identity AND timeout is non-zero.
  const idleEligible =
    (phase.kind === 'unlocked' || phase.kind === 'needs-identity') &&
    !!ownerId &&
    prefs.idleTimeoutMs > 0;
  useIdleLock(idleEligible ? prefs.idleTimeoutMs : 0, async () => {
    if (!ownerId) return;
    const stored = await walletStore.load(ownerId);
    setPassphrase(null);
    setHoldings([]);
    setPhase(stored ? { kind: 'locked', stored } : { kind: 'first-login' });
  });

  // Auto-backup-on-unlock — fires one quiet save() per unlock when the
  // cloud copy is never-synced / actively-failing / stale, so a backup
  // that went stale clears its banner without the operator having to
  // change anything. Logic + rationale live in useAutoBackup.
  useAutoBackup(phase.kind === 'unlocked', prefs, save);

  // Paint the operator's chosen presentation theme. Reads from
  // prefs.theme; flips `<html data-theme>` whenever the operator
  // changes Appearance in Settings. Pre-unlock surfaces (login,
  // AuthGate) stay Classic — they render outside this provider.
  // Resolved value is threaded through WalletContext so Fresh-aware
  // components can gate their rendering without re-running effects.
  const resolvedTheme = useTheme(prefs.theme);

  const value = useMemo<WalletContextValue | null>(() => {
    if (phase.kind !== 'unlocked') return null;
    if (!passphrase) return null;
    return {
      wallet: phase.wallet,
      ownerId: ownerId ?? '',
      passphrase,
      holdings,
      identity: findIdentity(holdings, phase.wallet.identity),
      prefs,
      anchorWorker,
      inboxEnvelopes,
      dismissInboxEnvelope,
      relayStatus,
      transport,
      sendEnvelope,
      publishPublicNote,
      syncEnvelope,
      save,
      updatePrefs,
      refresh,
      adoptKey,
      unholdEnvelope,
      removePeerConnection, blockChatSender: blockSender,
      resolvedTheme,
      chatThreadsByPeer,
      sendChatMessage,
      announcementOutboxWorker,
    };
  }, [
    phase,
    holdings,
    ownerId,
    prefs,
    save,
    updatePrefs,
    refresh,
    adoptKey,
    unholdEnvelope,
    removePeerConnection, blockSender,
    anchorWorker,
    passphrase,
    inboxEnvelopes,
    dismissInboxEnvelope,
    relayStatus,
    transport,
    sendEnvelope,
    publishPublicNote,
    syncEnvelope,
    resolvedTheme,
    chatThreadsByPeer,
    sendChatMessage,
    announcementOutboxWorker,
  ]);

  if (!ownerId || phase.kind === 'checking') return <WalletLoadingSplash />;

  if (phase.kind === 'first-login') {
    return (
      <PassphrasePrompt
        onSubmit={onCreate}
        onImport={onImport}
        ownerId={ownerId}
        onRecovered={onRecovered}
      />
    );
  }

  if (phase.kind === 'onboarding-setup') return <WalletOnboardingSplash />;

  if (phase.kind === 'locked') {
    return (
      <UnlockPrompt
        onSubmit={onUnlock}
        ownerId={ownerId}
        storedBlob={phase.stored.blob}
        relays={prefs.nostrRelays}
        onRecovered={onRecovered}
      />
    );
  }

  if (phase.kind === 'needs-identity') {
    return (
      <IdentityCeremony
        walletPubkey={phase.wallet.publicKey}
        onComplete={onCreateIdentity}
      />
    );
  }

  // Post-setup secure-your-wallet step. Shows once, right after the
  // identity ceremony, when the operator has not yet established a
  // recovery key — the one reliable moment to get a nontechnical user to
  // write down a way back in before they forget the wallet needs one.
  const needsSecureStep =
    phase.kind === 'unlocked' && justCreatedIdentity && !prefs.recoveryKeySeen;
  if (needsSecureStep && passphrase && ownerId) {
    return (
      <SecureWalletPrompt
        ownerId={ownerId}
        passphrase={passphrase}
        onDone={(secured) => {
          setJustCreatedIdentity(false);
          if (secured) void updatePrefs({ recoveryKeySeen: true });
        }}
      />
    );
  }

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}
