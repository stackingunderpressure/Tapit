import { keyToWords } from './recoveryWords.ts';

/**
 * The recovery key as 24 numbered words. The numbers carry the order, so
 * nobody has to guess whether to read across or down.
 */
export function RecoveryWordsView({ kData }: { kData: Uint8Array }) {
  const words = keyToWords(kData);
  return (
    <ol className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
      {words.map((w, i) => (
        <li key={i} className="flex items-baseline gap-2" style={{ gridRow: (i % 12) + 1, gridColumn: i < 12 ? 1 : 2 }}>
          <span className="w-6 shrink-0 text-right text-xs tabular-nums text-muted">{i + 1}.</span>
          <span className="font-mono font-medium tracking-wide">{w}</span>
        </li>
      ))}
    </ol>
  );
}

export const RECOVERY_WORDS_NOTE =
  'Write the 24 words in order, with their numbers. They unlock your Tapit backup AND your Bitcoin signing key, so guard them like a Bitcoin seed: anyone holding them can open both. Never type them into a website.';
