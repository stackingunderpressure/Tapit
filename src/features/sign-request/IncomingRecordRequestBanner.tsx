import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRecordRequests, type RecordRequestsState } from './useRecordRequests.ts';
import type { InboxRecordRequest, RecordRequest } from './recordRequestChannel.ts';

const PickContactModal = lazy(() =>
  import('../connections/PickContactModal.tsx').then((m) => ({ default: m.PickContactModal })),
);
const VaultJoinRequestModal = lazy(() =>
  import('../money-key/VaultJoinRequestModal.tsx').then((m) => ({ default: m.VaultJoinRequestModal })),
);
const ShareProofRequestModal = lazy(() =>
  import('./ShareProofRequestModal.tsx').then((m) => ({ default: m.ShareProofRequestModal })),
);

// Record requests that arrived over Nostr (recordRequestChannel.ts): an app
// asking this wallet to sign a record, or to confirm one somebody else
// signed. Same Review-hands-off-to-/sign shape as IncomingSignInBanner.tsx,
// and like it, the request's own response_channel is the reply address --
// never rebuilt from the event's sender (see that file's header for the
// bug that came from rebuilding it).
function b64UrlEncode(json: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(json));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function IncomingRecordRequestBanner() {
  const state = useRecordRequests();
  return <IncomingRecordRequestBannerView state={state} />;
}

function describe(r: RecordRequest): string {
  if (r.intent === 'share-proof') return 'asks for a proof from your Journal';
  if (r.intent === 'vault-join') return `invites you to the vault ${r.vault_name}`;
  if (r.intent === 'pick-contact') return 'asks you to pick a person';
  return r.intent === 'cosign-existing' ? 'asks you to confirm a record' : 'asks you to sign a record';
}

export function IncomingRecordRequestBannerView({ state }: { state: RecordRequestsState }) {
  const { requests, dismiss } = state;
  const navigate = useNavigate();
  const [sharing, setSharing] = useState<InboxRecordRequest | null>(null);
  const [joining, setJoining] = useState<InboxRecordRequest | null>(null);
  const [picking, setPicking] = useState<InboxRecordRequest | null>(null);
  const modal = (sharing || joining || picking) && (
    <Suspense fallback={null}>
      {sharing && <ShareProofRequestModal item={sharing} onClose={() => setSharing(null)} />}
      {joining && <VaultJoinRequestModal item={joining} onClose={() => setJoining(null)} />}
      {picking && <PickContactModal item={picking} onClose={() => setPicking(null)} />}
    </Suspense>
  );
  if (requests.length === 0) return modal || null;

  function review(item: InboxRecordRequest) {
    dismiss(item.eventId);
    if (item.request.intent === 'share-proof') setSharing(item);
    else if (item.request.intent === 'vault-join') setJoining(item);
    else if (item.request.intent === 'pick-contact') setPicking(item);
    else navigate(`/sign?req=${b64UrlEncode(item.request)}`);
  }

  return (
    <div className="mx-4 mt-4 rounded-2xl border border-accent/30 bg-accent/[0.06] p-4">
      <div className="font-medium">
        {requests.length} {requests.length === 1 ? 'thing' : 'things'} to sign
      </div>
      <p className="mt-1 text-sm text-muted">
        Sent over the network by an app you use. Review each one -- nothing signs on its own.
      </p>
      <ul className="mt-3 space-y-2">
        {requests.map((r) => (
          <li key={r.eventId} className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted min-w-0">
              <span className="font-medium text-ink">{r.request.origin}</span> {describe(r.request)}
              <div>{new Date(r.receivedAt * 1000).toLocaleTimeString()}</div>
            </div>
            <button
              type="button"
              onClick={() => review(r)}
              className="shrink-0 min-h-11 flex items-center justify-center rounded-md bg-ink px-4 text-paper text-xs font-medium"
            >
              Review
            </button>
          </li>
        ))}
      </ul>
      {modal}
    </div>
  );
}
