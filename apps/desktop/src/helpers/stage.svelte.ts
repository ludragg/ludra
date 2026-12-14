import { untrack } from "svelte";
import { stageTransition } from "./transition";

type StageContent = "" | "video" | "screen" | "both";

export class Stage {
  content = $state<StageContent>("");

  constructor(read: () => StageContent, conversation: () => string) {
    this.content = untrack(read);
    let shownFor = untrack(conversation);
    let pending = false;
    $effect(() => {
      const next = read();
      const current = conversation();
      untrack(() => {
        const sameConversation = current === shownFor;
        shownFor = current;
        if (!sameConversation || this.content === next) {
          this.content = next;
        } else if (!pending) {
          pending = true;
          stageTransition(() => {
            pending = false;
            this.content = read();
          });
        }
      });
    });
  }
}

export function stageContent(video: boolean, screen: boolean): StageContent {
  if (video) {
    return screen ? "both" : "video";
  }
  return screen ? "screen" : "";
}

export function lastShown<T>(read: () => T | null) {
  let last: T | null = null;
  const value = $derived.by(() => (last = read() ?? last));
  return {
    get value() {
      return value;
    },
  };
}
