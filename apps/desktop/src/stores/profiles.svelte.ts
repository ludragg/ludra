import type { Profile } from "@/protocol/ludra/v1/models_pb";
import { chat } from "@/stores/chat.svelte";

export type Person = { id: string; username: string; avatar?: string };

export type GamesTab = "wall" | "stats";

type Anchor = { element: Element | null; left: number; right: number; top: number };

class ProfileStore {
  open = $state<{ person: Person; anchor: Anchor } | null>(null);
  statsFor = $state<Person | null>(null);
  gamesTab = $state<GamesTab>("wall");
  gamesStatsId = $state<string | null>(null);
  gamesEditing = $state(false);
  loaded = $state<Record<string, Profile>>({});
  failed = $state<string | null>(null);

  toggle(person: Person, element: Element) {
    if (this.open?.anchor.element === element) {
      this.close();
      return;
    }
    const { left, right, top } = element.getBoundingClientRect();
    this.#show(person, { element, left, right, top });
  }

  showBeside(person: Person, { left, right, top }: DOMRect) {
    this.#show(person, { element: null, left, right, top });
  }

  showAt(person: Person, x: number, y: number) {
    this.#show(person, { element: null, left: x, right: x, top: y });
  }

  openGames(person: Person, tab: GamesTab = "wall", edit = false, statsGameId: string | null = null) {
    if (!person.id || person.username === "?") {
      return;
    }
    this.open = null;
    this.gamesTab = tab;
    this.gamesStatsId = statsGameId;
    this.gamesEditing = edit;
    this.statsFor = person;
    void this.refresh(person.id);
  }

  openStats(person: Person, statsGameId: string | null = null) {
    this.openGames(person, "stats", false, statsGameId);
  }

  closeStats() {
    this.statsFor = null;
    this.gamesStatsId = null;
    this.gamesEditing = false;
  }

  close() {
    this.open = null;
  }

  async refresh(userId: string) {
    this.failed = null;
    try {
      this.keep(await chat.profile(userId));
    } catch {
      this.failed = userId;
    }
  }

  keep(profile: Profile) {
    this.loaded[profile.user!.id] = profile;
  }

  reset() {
    this.open = null;
    this.statsFor = null;
    this.gamesStatsId = null;
    this.gamesEditing = false;
    this.loaded = {};
    this.failed = null;
  }

  #show(person: Person, anchor: Anchor) {
    if (!person.id || person.username === "?") {
      return;
    }
    this.open = { person, anchor };
    void this.refresh(person.id);
  }
}

export const profiles = new ProfileStore();
