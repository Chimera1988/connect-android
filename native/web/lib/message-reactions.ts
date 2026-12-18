export const MESSAGE_REACTIONS = ['👍','❤️','😂','🔥','😮','😢'] as const;
export type ReactionEmoji = typeof MESSAGE_REACTIONS[number];
export type ReactionRow = {message_id: string; user_id: string; emoji: string | null};
export type ReactionGroup = {emoji: ReactionEmoji; count: number; mine: boolean};

export function reactionGroups(rows: ReactionRow[], ownId: string): Map<string, ReactionGroup[]> {
  const groups = new Map<string, ReactionGroup[]>();
  for (const {message_id, user_id, emoji} of rows) {
    if (!MESSAGE_REACTIONS.includes(emoji as ReactionEmoji)) continue;
    const entries = groups.get(message_id) ?? [];
    const entry = entries.find(item => item.emoji === emoji);
    if (entry) {
      entry.count++;
      entry.mine ||= user_id === ownId;
    } else entries.push({emoji: emoji as ReactionEmoji, count: 1, mine: user_id === ownId});
    groups.set(message_id, entries);
  }
  for (const entries of groups.values()) entries.sort((a,b) => MESSAGE_REACTIONS.indexOf(a.emoji) - MESSAGE_REACTIONS.indexOf(b.emoji));
  return groups;
}

export function nextReaction(entries: ReactionGroup[] | undefined, emoji: ReactionEmoji): ReactionEmoji | null {
  return entries?.some(entry => entry.emoji === emoji && entry.mine) ? null : emoji;
}
