import { useEffect, useMemo, useState } from 'react';
import { envelopeId, multiDisclosureProof, type Attestation } from 'tapit-attest';
import { useWallet } from '../wallet-core/useWallet.ts';
import { leafIndex } from '../disclosure/leafIndex.ts';
import { anchorQueue } from '../anchoring/anchorQueue.ts';
import { deriveVerificationStatus } from '../anchoring/verificationStatus.ts';
import { confirmFaceId } from '../face-unlock/confirm.ts';
import { leafValue } from '../connections/createHandshake.ts';
import { isRecoverySuccession } from '../recovery/createRecoverySuccession.ts';
import { summarizePublish } from '../transport/publishStatus.ts';
import { sendProofResponseOverNostr } from './recordResponseChannel.ts';
import type { InboxRecordRequest } from './recordRequestChannel.ts';
import type { ShareProofSignRequest } from './types.ts';
import { createJournalEntry } from '../journal/createJournalEntry.ts';
import { useAnchorWorker } from '../anchoring/useAnchorWorker.ts';

/**
 * Answer a 'share-proof' request (2026-11-29, operator: proofs are handed in
 * "through qr and scan features", not by Copy and paste). The person picks
 * one of their own Journal entries, sees exactly which fields will show and
 * that everything else stays hidden, and confirms with Face ID (when it is
 * on). The proof goes back over Nostr to the key that asked, with the
 * entry's Bitcoin anchor when it has one. Nothing new is signed.
 */
export function ShareProofRequestModal({ item, onClose }: { item: InboxRecordRequest; onClose: () => void }) {
  const request = item.request as ShareProofSignRequest;
  const { wallet, ownerId, holdings, transport, passphrase, prefs, save, syncEnvelope } = useWallet();
  const worker = useAnchorWorker();
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState<Attestation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const entries = useMemo(() => {
    if (!wallet) return [];
    const mine = new Set(wallet.keyHistory.map((k) => k.toLowerCase()));
    // 'identity': only this wallet's own ID card (Level 3 of the family game:
    // prove your name without handing over the rest).
    const wanted = (a: Attestation) =>
      request.record === 'recovery-succession'
        ? isRecoverySuccession(a)
        : request.record === 'identity'
          ? a.kind === 'identity' && a.subject === wallet.identity
          : a.kind === 'journal';
    const own = holdings.filter((a) => wanted(a) && a.signatures.some((s) => mine.has(s.signer.toLowerCase())));
    const titled = (a: Attestation) => !!request.title && leafValue(a, 'title').trim().toLowerCase() === request.title.toLowerCase();
    return [...own].sort((a, b) => Number(titled(b)) - Number(titled(a)) || Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
  }, [holdings, wallet, request.title, request.record]);

  // Only one entry fits (one with the asked title, or the only recovery
  // record): skip the list and show it straight away.
  useEffect(() => {
    if (picked || request.compose) return;
    const fits = request.title
      ? entries.filter((a) => leafValue(a, 'title').trim().toLowerCase() === request.title!.toLowerCase())
      : request.record === 'recovery-succession'
        ? entries
        : request.record === 'identity'
          ? entries.slice(0, 1)
          : [];
    if (fits.length === 1) setPicked(fits[0]!);
  }, [entries, picked, request.compose, request.title, request.record]);

  const shown = picked ? leafIndex(picked.claim).filter((l) => request.fields.includes(l.name)) : [];
  const missing = picked ? request.fields.filter((f) => !shown.some((l) => l.name === f)) : [];

  async function sendProof(att: Attestation, paths: string[]) {
    if (!wallet || !ownerId || !transport) return;
    const bundle = multiDisclosureProof(att, paths);
    const row = await anchorQueue.get(ownerId, envelopeId(att));
    const anchor = deriveVerificationStatus(att, row).anchor;
    const shared = anchor ? { ...bundle, anchor } : bundle;
    const publish = await sendProofResponseOverNostr(transport, wallet, shared, request.nonce, request.response_channel.requester_pubkey);
    const summary = summarizePublish(publish);
    if (summary.tone === 'fail') setError(summary.detail);
    else setSent(`Sent to ${request.origin}.`);
  }

  /** Compose mode: write the entry here, sign it, and send its proof at once. */
  async function writeAndSend() {
    const c = request.compose;
    if (!wallet || !ownerId || !c || !note.trim()) return;
    if (!transport) {
      setError('Tapit is not connected to the network right now. Try again in a moment.');
      return;
    }
    if (!passphrase) {
      setError('Tapit is locked. Unlock it and try again.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await confirmFaceId(ownerId);
      const made = await createJournalEntry(
        wallet,
        ownerId,
        passphrase,
        worker,
        { title: c.title, text: note.trim(), category: c.category ?? 'Diary', subject: wallet.identity },
        prefs.cloudSync,
      );
      await save();
      void syncEnvelope(made.attestation).catch(() => undefined);
      const paths = leafIndex(made.attestation.claim).filter((l) => request.fields.includes(l.name)).map((l) => l.path);
      await sendProof(made.attestation, paths);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save and send.');
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!wallet || !ownerId || !picked || missing.length) return;
    if (!transport) {
      setError('Tapit is not connected to the network right now. Try again in a moment.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await confirmFaceId(ownerId);
      await sendProof(picked, shown.map((l) => l.path));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the proof.');
    } finally {
      setBusy(false);
    }
  }

  const label = (a: Attestation) =>
    isRecoverySuccession(a)
      ? `Got back in with helpers, ${new Date(leafValue(a, 'recovered_at')).toLocaleString()}`
      : a.kind === 'identity'
        ? 'Your ID card'
      : leafValue(a, 'title') || leafValue(a, 'text').slice(0, 60) || 'Untitled entry';

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 flex items-end sm:items-center justify-center p-4">
      <div className="w-full max-w-md bg-paper rounded-2xl p-5 shadow-xl max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Share a proof</h2>
          <button type="button" onClick={onClose} className="text-sm text-muted hover:text-ink">
            Close
          </button>
        </div>
        <p className="mt-2 text-sm">
          <span className="font-medium">{request.origin}</span> asks: {request.purpose}
        </p>

        {sent ? (
          <>
            <p className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-900">{sent}</p>
            <button type="button" onClick={onClose} className="mt-3 w-full rounded-md bg-ink py-3 text-sm font-medium text-paper">
              Done
            </button>
          </>
        ) : request.compose ? (
          <>
            <p className="mt-3 text-sm font-medium">{request.compose.title}</p>
            {request.compose.prompt && <p className="mt-1 text-sm text-muted">{request.compose.prompt}</p>}
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={6}
              className="mt-2 w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-base"
              placeholder="Write it here. It stays in your Tapit."
            />
            <p className="mt-2 text-xs text-muted">
              {request.origin} gets proof this entry exists, showing only: {request.fields.join(', ')}. Everything else stays hidden.
            </p>
            <button
              type="button"
              onClick={() => void writeAndSend()}
              disabled={busy || !note.trim()}
              className="mt-4 w-full rounded-md bg-ink py-3 text-sm font-medium text-paper disabled:opacity-40"
            >
              {busy ? 'Saving and sending…' : 'Sign and send'}
            </button>
          </>
        ) : !picked ? (
          <>
            <p className="mt-3 text-sm text-muted">
              {request.record === 'recovery-succession'
                ? 'Pick the record from when your helpers got you back in.'
                : `Pick the Journal entry${request.title ? ` (it should be titled "${request.title}")` : ''}.`}
            </p>
            {entries.length === 0 && (
              <p className="mt-3 text-sm">
                {request.record === 'recovery-succession'
                  ? 'There is no recovery record on this wallet yet. It is made when you get back in with your helpers.'
                  : 'You have no Journal entries yet. Write one first, then try again.'}
              </p>
            )}
            <div className="mt-3 space-y-2">
              {entries.slice(0, 20).map((a) => (
                <button
                  key={envelopeId(a)}
                  type="button"
                  onClick={() => setPicked(a)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-ink/15 bg-white px-3 py-2 text-left text-sm"
                >
                  <span className="truncate font-medium">{label(a)}</span>
                  <span className="shrink-0 text-xs text-muted">{new Date(a.issuedAt).toLocaleDateString()}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm">
              From <span className="font-medium">{label(picked)}</span>, this proof shows:
            </p>
            <div className="mt-2 space-y-1">
              {shown.map((l) => (
                <div key={l.path} className="rounded-md border border-ink/10 bg-white px-3 py-2 text-sm">
                  <div className="text-xs text-muted">{l.name}</div>
                  <div className="whitespace-pre-wrap break-words">{typeof l.value === 'string' ? l.value : JSON.stringify(l.value)}</div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">
              {picked.kind === 'identity'
                ? `Everything else on your ID card stays hidden (${leafIndex(picked.claim).length - shown.length} other details): they only learn it is really yours.`
                : 'Every other field stays hidden: they get only its fingerprint.'}
            </p>
            {missing.length > 0 && (
              <p className="mt-2 text-sm text-red-700">This entry has no {missing.join(', ')}. Pick a different entry.</p>
            )}
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy || missing.length > 0}
              className="mt-4 w-full rounded-md bg-ink py-3 text-sm font-medium text-paper disabled:opacity-40"
            >
              {busy ? 'Sending…' : 'Send this proof'}
            </button>
            <button type="button" onClick={() => setPicked(null)} className="mt-2 w-full py-2 text-sm text-muted">
              Pick a different entry
            </button>
          </>
        )}
        {error && (
          <p className="mt-3 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
