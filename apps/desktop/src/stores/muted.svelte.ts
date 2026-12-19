import { preferences } from "@/stores/preferences.svelte";

export const bellOffIcon = [
  "M13.73 21a2 2 0 0 1-3.46 0",
  "M18.63 13A17.89 17.89 0 0 1 18 8",
  "M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14",
  "M18 8a6 6 0 0 0-9.33-5",
  "M1 1l22 22",
];

export const bellIcon = ["M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9", "M13.73 21a2 2 0 0 1-3.46 0"];

export const muted = {
  has(conversationId: string): boolean {
    return preferences.values.mutedConversations.includes(conversationId);
  },
  toggle(conversationId: string) {
    const list = preferences.values.mutedConversations;
    preferences.set(
      "mutedConversations",
      list.includes(conversationId) ? list.filter((id) => id !== conversationId) : [...list, conversationId],
    );
  },
};
