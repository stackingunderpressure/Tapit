import { envelopeId, type Attestation } from 'tapit-attest';
import { leafIndex } from '../disclosure/leafIndex.ts';

/**
 * "What's in this record" (operator, 2026-11-30: "more info of the envelope
 * your signing or viewing"). Everything the signatures cover, in one fold:
 * the kind, level, when it was made, its ID, who it is about, who has
 * signed, and every field with its value. Long values wrap instead of
 * running off the screen. The plain-English summary stays above it; this is
 * the full record for anyone who wants to check it.
 */
export function RecordDetails({ attestation, myKeys = [], open = false }: { attestation: Attestation; myKeys?: readonly string[]; open?: boolean }) {
  const mine = new Set(myKeys.map((k) => k.toLowerCase()));
  const fields = leafIndex(attestation.claim);
  const row = (label: string, value: string, mono = false) => (
    <div className="py-1.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`text-sm [overflow-wrap:anywhere] whitespace-pre-wrap ${mono ? 'font-mono text-xs' : ''}`}>{value}</dd>
    </div>
  );
  const looksLikeKey = (v: string) => /^[0-9a-f]{40,}$/i.test(v) || v.startsWith('[') || v.startsWith('{');
  return (
    <details open={open} className="rounded-md border border-ink/15 bg-paper px-4 py-2">
      <summary className="min-h-11 cursor-pointer text-sm font-medium flex items-center">What&rsquo;s in this record</summary>
      <dl className="pb-2">
        {row('Kind', attestation.kind)}
        {row('Level', attestation.tier.replace('_', ' '))}
        {row('Made', new Date(attestation.issuedAt).toLocaleString())}
        {row('Record ID', envelopeId(attestation), true)}
        {row('About', attestation.subject, true)}
        {row(
          `Signed by (${attestation.signatures.length})`,
          attestation.signatures.map((s) => `${s.signer.slice(0, 12)}…${mine.has(s.signer.toLowerCase()) ? ' (you)' : ''}`).join('\n') || 'Nobody yet',
          true,
        )}
        <div className="mt-2 border-t border-ink/10 pt-2 text-xs uppercase tracking-wide text-muted">Fields ({fields.length})</div>
        {fields.map((f) => {
          const v = typeof f.value === 'string' ? f.value : JSON.stringify(f.value);
          return <div key={f.path}>{row(f.name, v, looksLikeKey(v))}</div>;
        })}
      </dl>
    </details>
  );
}
