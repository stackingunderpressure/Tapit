import type { ThreadMessage } from './threadMessage.ts';

// Unread chat counts (fix list item 10, 2026-11-29). When a thread is open,
// the newest message's time is remembered per peer on this device; the
// inbox counts the peer's messages newer than that. Device-only, like
// read receipts that are never sent: nobody else learns what you read.

const KEY = (owner: string) => `tapit.chatSeen.${owner}`;

export function readSeen(owner: string): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(owner)) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function markSeen(owner: string, peer: string, ts: number): void {
  try {
    const all = readSeen(owner);
    if ((all[peer.toLowerCase()] ?? 0) >= ts) return;
    all[peer.toLowerCase()] = ts;
    localStorage.setItem(KEY(owner), JSON.stringify(all));
  } catch {
    // storage blocked: counts just stay as they were
  }
}

/** Messages from the peer newer than the last time the thread was open. */
export function unreadCount(messages: readonly ThreadMessage[], seenTs: number | undefined): number {
  return messages.filter((m) => m.direction === 'in' && m.ts > (seenTs ?? 0)).length;
}
