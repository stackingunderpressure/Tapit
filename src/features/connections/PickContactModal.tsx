import { useMemo, useState } from 'react';
import { useWallet } from '../wallet-core/useWallet.ts';
import { summarizePublish } from '../transport/publishStatus.ts';
import { sendContactOverNostr } from '../sign-request/recordResponseChannel.ts';
import type { InboxRecordRequest } from '../sign-request/recordRequestChannel.ts';
import type { PickContactSignRequest } from '../sign-request/types.ts';
import { peersFromHoldings, type PeerOption } from './peers.ts';

/**
 * Answer a 'pick-contact' request (operator, 2026-11-30: "Build the pick
 * from my Tapit version"): the person picks ONE of the people they have
 * handshaken with, and only that person's name and Tapit key go back. The
 * rest of the list never leaves this phone. No Face ID: nothing is signed
 * that was not already public, and the tap itself is the choice.
 */
export function PickContactModal({ item, onClose }: { item: InboxRecordRequest; onClose: () => void }) {
  const request = item.request as PickContactSignRequest;
  const { wallet, holdings, transport } = useWallet();
  const peers = useMemo(() => (wallet ? peersFromHoldings(holdings, wallet.identity) : []), [holdings, wallet]);
  const [busy, setBusy] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(p: PeerOption) {
    if (!wallet) return;
    if (!transport) {
      setError('Tapit is not connected to the network right now. Try again in a moment.');
      return;
    }
    setBusy(p.pubkey);
    setError(null);
    try {
      const publish = await sendContactOverNostr(transport, wallet, { pubkey: p.pubkey, name: p.name }, request.nonce, request.response_channel.requester_pubkey);
      const summary = summarizePublish(publish);
      if (summary.tone === 'fail') setError(summary.detail);
      else setSent(p.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 flex items-end sm:items-center justify-center p-4">
      <div className="w-full max-w-md bg-paper rounded-2xl p-5 shadow-xl max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Pick a person</h2>
          <button type="button" onClick={onClose} className="min-h-11 text-sm text-muted hover:text-ink">
            Close
          </button>
        </div>
        {sent ? (
          <>
            <p className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-900">
              Sent {sent} to {request.origin}.
            </p>
            <button type="button" onClick={onClose} className="mt-3 w-full min-h-11 rounded-md bg-ink py-3 text-sm font-medium text-paper">
              Done
            </button>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm">
              <span className="font-medium">{request.origin}</span> asks: {request.purpose}
            </p>
            <p className="mt-1 text-xs text-muted">Only the person you tap is sent: their name and their Tapit key. The rest of your people stay on this phone.</p>
            {peers.length === 0 ? (
              <p className="mt-4 text-sm">You have not done a handshake with anyone yet. Meet them in Tapit first: People, then Handshake.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {peers.map((p) => (
                  <li key={p.pubkey}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void pick(p)}
                      className="flex min-h-12 w-full items-center justify-between gap-2 rounded-md border border-ink/15 bg-paper px-3 py-2 text-left text-sm disabled:opacity-40"
                    >
                      <span className="truncate font-medium">{p.name}</span>
                      <span className="shrink-0 font-mono text-xs text-muted">{busy === p.pubkey ? 'Sending…' : `${p.pubkey.slice(0, 8)}…`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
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
