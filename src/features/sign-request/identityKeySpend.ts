import { parsePsbt, toHex } from '@dynastytrust/bip341-psbt-signer';

// Operator, 2026-12-01 ("Go, add the warning"), after the first real spend
// Tapit signed: the vault held his Tapit ID key itself (built before the
// money key existed), so Tapit signed the coins with the key that is also his
// Nostr address and his ID -- putting that key on the blockchain next to the
// spend, which is the link the money key exists to prevent. Nothing said so.
//
// True when signing this transaction would use one of this wallet's ID keys:
// some input's leaf script names a key this wallet has held. The same rule
// signPsbtCosign.ts uses to pick the ID key, so the warning and the signer
// cannot disagree. A money-key vault names derived keys, never the ID key,
// so it reads false.
export function spendUsesIdentityKey(psbtHex: string, keyHistory: readonly string[]): boolean {
  const mine = keyHistory.map((k) => k.toLowerCase());
  let parsed;
  try {
    parsed = parsePsbt(psbtHex);
  } catch {
    return false;
  }
  return parsed.inputs.some((inp) =>
    (inp?.tapLeafScript ?? []).some((leaf) => {
      const script = toHex(leaf.script).toLowerCase();
      return mine.some((k) => script.includes(k));
    }),
  );
}
