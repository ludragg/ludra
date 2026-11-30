import type { Attachment } from "svelte/attachments";

export class Hover {
  #key = $state<string | null>(null);

  on(key = ""): Attachment<HTMLElement> {
    return (element) => {
      const enter = () => (this.#key = key);
      const leave = () => {
        if (this.#key === key) {
          this.#key = null;
        }
      };

      if (element.matches(":hover")) {
        enter();
      }
      element.addEventListener("pointerenter", enter);
      element.addEventListener("pointerleave", leave);

      return () => {
        element.removeEventListener("pointerenter", enter);
        element.removeEventListener("pointerleave", leave);
        leave();
      };
    };
  }

  is(key = ""): boolean {
    return this.#key === key;
  }
}
