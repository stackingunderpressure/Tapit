import { useState } from 'react';
import { QrShow } from '../qr/QrShow.tsx';
import { loadBackupKey } from './loadBackupKey.ts';
import type { Wallet } from 'tapit-attest';
import { freshAccount, moneyKeyPublic, type MoneyKeyPublic } from './moneyKey.ts';
import { makeJoinCode } from './joinCode.ts';

const seenKey = (ownerId: string) => `tapit/money-key-fingerprint/${ownerId}`;

/**
 * "Your Bitcoin signing key": the public half of the money key, to join a
 * vault with. It comes from your 24 recovery words, so there is nothing new
 * to write down. The fingerprint is remembered on this phone (it is public)
 * so that if the key ever came out different, the screen says so loudly
 * instead of a vault seat being quietly orphaned.
 */
export function MoneyKeySection({ wallet, ownerId, passphrase }: { wallet: Wallet; ownerId: string; passphrase: string }) {
  const [key, setKey] = useState<MoneyKeyPublic | null>(null);
  const [join, setJoin] = useState('');
  const [changed, setChanged] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'join' | 'all' | 'xpub' | null>(null);
  const [showQr, setShowQr] = useState(false);

  async function show() {
    setError(null);
    const kData = await loadBackupKey(ownerId, passphrase);
    if (!kData) {
      setError('This wallet has no recovery words yet. Set them up under "Recovery key" first -- the signing key comes from them.');
      return;
    }
    // A fresh branch each time (moneyKey.ts): one code, one vault, so no
    // two vaults share a key. The fingerprint below is the 24 words' and
    // stays the same for every branch.
    const k = moneyKeyPublic(kData, 'bitcoin', freshAccount());
    try {
      const before = localStorage.getItem(seenKey(ownerId));
      if (before && before !== k.fingerprint) setChanged(before);
      else localStorage.setItem(seenKey(ownerId), k.fingerprint);
    } catch {
      /* the check is a convenience; the key itself does not depend on it */
    }
    setKey(k);
    setJoin(makeJoinCode(wallet, k));
  }

  async function copy(what: 'join' | 'all' | 'xpub') {
    if (!key) return;
    await navigator.clipboard.writeText(what === 'join' ? join : what === 'all' ? key.descriptorKey : key.xpub);
    setCopied(what);
    setTimeout(() => setCopied(null), 1600);
  }

  return (
    <section className="mt-4 rounded-2xl bg-white border border-ink/10 p-5 shadow-sm">
      <div className="font-medium">Your Bitcoin signing key</div>
      <p className="mt-1 text-sm text-muted">
        Use this to join a family vault. It is a separate key from your Tapit identity, so the coins it signs for are never linked to who you are here.
        It comes from your 24 recovery words -- nothing new to write down -- and it never leaves this phone. What you share below is only its public half.
      </p>
      {!key ? (
        <button
          type="button"
          onClick={() => void show()}
          className="mt-3 min-h-11 rounded-md border border-ink/15 px-4 py-2 text-sm font-medium hover:bg-ink/5"
        >
          Show my signing key
        </button>
      ) : (
        <>
          {changed && (
            <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
              This key is different from the one this phone showed before (fingerprint {changed}). A vault that holds the old one can no longer be signed from
              here. Restore the wallet from the 24 words you wrote down before using it with a vault.
            </p>
          )}
          <p className="mt-3 text-sm font-medium">To join a family vault</p>
          <p className="mt-1 text-sm text-muted">
            In DynastyTrust, when it asks for a key, tap &ldquo;From Tapit&rdquo; and scan this code, or copy it and paste it there. It hands over your
            signing key and tells DynastyTrust where to reach your Tapit -- nothing else.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowQr((v) => !v)}
              className="min-h-11 rounded-md bg-ink px-4 py-2 text-sm font-medium text-paper"
            >
              {showQr ? 'Hide code' : 'Show code to scan'}
            </button>
            <button type="button" onClick={() => void copy('join')} className="min-h-11 rounded-md border border-ink/15 px-4 py-2 text-sm font-medium hover:bg-ink/5">
              {copied === 'join' ? 'Copied' : 'Copy join code'}
            </button>
          </div>
          {showQr && <QrShow text={join} label="Scan with DynastyTrust's From Tapit" />}
          <p className="mt-2 text-xs text-muted">Share this code with the vault app only, never in public: it ties your signing key to your Tapit.</p>
          <p className="mt-2 text-xs text-muted">
            Use this code for one vault. Each vault gets its own key from your same 24 words, so two vaults never share a key on the blockchain.
          </p>
          <button
            type="button"
            onClick={() => { setShowQr(false); setCopied(null); void show(); }}
            className="mt-2 min-h-11 rounded-md border border-ink/15 px-4 py-2 text-sm font-medium hover:bg-ink/5"
          >
            New code for another vault
          </button>
          <details className="mt-4">
            <summary className="min-h-11 cursor-pointer text-sm text-muted">The key itself, for other wallets</summary>
            <dl className="mt-2 text-sm">
              <dt className="text-xs text-muted">Fingerprint</dt>
              <dd className="font-mono">{key.fingerprint}</dd>
              <dt className="mt-2 text-xs text-muted">Path</dt>
              <dd className="font-mono">{key.path}</dd>
            </dl>
            <div className="mt-3 rounded-md border border-ink/15 bg-paper px-3 py-2 font-mono text-xs break-all">{key.descriptorKey}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void copy('all')} className="min-h-11 rounded-md border border-ink/15 px-4 py-2 text-sm font-medium hover:bg-ink/5">
                {copied === 'all' ? 'Copied' : 'Copy'}
              </button>
              <button type="button" onClick={() => void copy('xpub')} className="min-h-11 rounded-md border border-ink/15 px-4 py-2 text-sm font-medium hover:bg-ink/5">
                {copied === 'xpub' ? 'Copied' : 'Copy xpub'}
              </button>
            </div>
          </details>
        </>
      )}
      {error && (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
