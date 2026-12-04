import { useState } from 'react';
import { useWallet } from '../wallet-core/useWallet.ts';
import { confirmFaceId } from '../face-unlock/confirm.ts';
import { summarizePublish } from '../transport/publishStatus.ts';
import { sendJoinCodeOverNostr } from '../sign-request/recordResponseChannel.ts';
import type { InboxRecordRequest } from '../sign-request/recordRequestChannel.ts';
import type { VaultJoinSignRequest } from '../sign-request/types.ts';
import { loadBackupKey } from './loadBackupKey.ts';
import { freshAccount, moneyKeyPublic } from './moneyKey.ts';
import { makeJoinCode } from './joinCode.ts';

/**
 * Answer a vault invite (operator, 2026-11-30). The person sees who invites
 * them, to which vault, as whom, and exactly what goes back: the public half
 * of their Bitcoin signing key and where to reach this Tapit. Face ID, then
 * the signed join code goes to the inviter over Nostr. Nothing private leaves.
 */
export function VaultJoinRequestModal({ item, onClose }: { item: InboxRecordRequest; onClose: () => void }) {
  const request = item.request as VaultJoinSignRequest;
  const { wallet, ownerId, transport, passphrase } = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function join() {
    if (!wallet || !ownerId) return;
    if (!transport) {
      setError('Tapit is not connected to the network right now. Try again in a moment.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await confirmFaceId(ownerId);
      const kData = await loadBackupKey(ownerId, passphrase);
      if (!kData) throw new Error('This wallet has no recovery words yet. Set them up in Settings, "Recovery key", then open the invite again.');
      // A fresh branch for this vault, so no two vaults share a key (moneyKey.ts).
      const code = makeJoinCode(wallet, moneyKeyPublic(kData, request.network, freshAccount()));
      const publish = await sendJoinCodeOverNostr(transport, wallet, code, request.nonce, request.response_channel.requester_pubkey);
      const summary = summarizePublish(publish);
      if (summary.tone === 'fail') setError(summary.detail);
      else setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send your key.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 flex items-end sm:items-center justify-center p-4">
      <div className="w-full max-w-md bg-paper rounded-2xl p-5 shadow-xl max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Vault invite</h2>
          <button type="button" onClick={onClose} className="min-h-11 text-sm text-muted hover:text-ink">
            Close
          </button>
        </div>
        {sent ? (
          <>
            <p className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-900">
              Sent to {request.origin}. They will read your key&rsquo;s fingerprint back to you before it counts.
            </p>
            <button type="button" onClick={onClose} className="mt-3 w-full min-h-11 rounded-md bg-ink py-3 text-sm font-medium text-paper">
              Done
            </button>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm">
              <span className="font-medium">{request.origin}</span> invites you to the vault <span className="font-medium">{request.vault_name}</span> as{' '}
              <span className="font-medium">{request.as_label}</span>.
            </p>
            <p className="mt-3 text-sm text-muted">
              Joining sends the public half of your Bitcoin signing key, and where to reach this Tapit. It moves no money and nothing private
              leaves this phone. Your Tapit identity is never put in the vault, so the coins are not linked to you on the network.
            </p>
            <button
              type="button"
              onClick={() => void join()}
              disabled={busy}
              className="mt-4 w-full min-h-11 rounded-md bg-ink py-3 text-sm font-medium text-paper disabled:opacity-40"
            >
              {busy ? 'Sending…' : 'Join and send my key'}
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
