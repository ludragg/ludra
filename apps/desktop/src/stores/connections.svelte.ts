import { openExternalUrl } from "@/helpers/external";
import type { Key } from "@/i18n";
import { ErrorCode, GitHubError, SteamError, type Connections } from "@/protocol/ludra/v1/server_pb";
import { ServerError, type Client } from "@/services/client";
import { bringToFront } from "@/services/desktop";

const githubProblems: Partial<Record<GitHubError, Key>> = {
  [GitHubError.EXPIRED]: "github.expired",
  [GitHubError.DENIED]: "github.denied",
  [GitHubError.ALREADY_LINKED]: "github.alreadyLinked",
  [GitHubError.FAILED]: "github.connectFailed",
};

const steamProblems: Partial<Record<SteamError, Key>> = {
  [SteamError.EXPIRED]: "steam.expired",
  [SteamError.DENIED]: "steam.denied",
  [SteamError.ALREADY_LINKED]: "steam.alreadyLinked",
  [SteamError.FAILED]: "steam.connectFailed",
};

class ConnectionStore {
  current = $state<Connections | null>(null);
  problem = $state<Key | null>(null);
  steamProblem = $state<Key | null>(null);
  loadFailed = $state(false);
  busy = $state(false);
  steamBusy = $state(false);

  #client: Client | null = null;
  #wanted = false;
  #steamOpened = false;

  attach(client: Client) {
    this.#client = client;
    client.onConnections = (connections) => {
      this.#apply(connections);
      this.#returnFromSteam(connections);
    };
    if (this.#wanted) {
      void this.load();
    }
  }

  detach() {
    this.#client = null;
  }

  reset() {
    this.detach();
    this.#wanted = false;
    this.#steamOpened = false;
    this.current = null;
    this.problem = null;
    this.steamProblem = null;
    this.loadFailed = false;
    this.busy = false;
    this.steamBusy = false;
  }

  async load() {
    this.#wanted = true;
    this.loadFailed = false;
    const client = this.#client;
    if (!client) {
      return;
    }
    try {
      this.#apply(await client.getConnections());
    } catch {
      this.loadFailed = !this.current;
    }
  }

  connect() {
    return this.#runGithub((client) => client.connectGithub(), "github.connectFailed");
  }

  cancel() {
    return this.#runGithub((client) => client.cancelGithub(), "github.connectFailed");
  }

  disconnect() {
    return this.#runGithub((client) => client.disconnectGithub(), "github.disconnectFailed");
  }

  async connectSteam() {
    const result = await this.#runSteam((client) => client.connectSteam(), "steam.connectFailed");
    if (result?.steamPending?.authUrl) {
      this.#steamOpened = true;
      openExternalUrl(result.steamPending.authUrl);
    }
  }

  cancelSteam() {
    this.#steamOpened = false;
    return this.#runSteam((client) => client.cancelSteam(), "steam.connectFailed");
  }

  disconnectSteam() {
    return this.#runSteam((client) => client.disconnectSteam(), "steam.disconnectFailed");
  }

  async #runGithub(action: (client: Client) => Promise<Connections>, fallback: Key) {
    const client = this.#client;
    if (!client || this.busy) {
      return;
    }
    this.busy = true;
    this.problem = null;
    try {
      this.#apply(await action(client));
    } catch (cause) {
      this.problem = describe(cause, "github.unreachable", fallback);
    } finally {
      this.busy = false;
    }
  }

  async #runSteam(action: (client: Client) => Promise<Connections>, fallback: Key): Promise<Connections | null> {
    const client = this.#client;
    if (!client || this.steamBusy) {
      return null;
    }
    this.steamBusy = true;
    this.steamProblem = null;
    try {
      const next = await action(client);
      this.#apply(next);
      return next;
    } catch (cause) {
      this.steamProblem = describe(cause, "steam.unreachable", fallback);
      return null;
    } finally {
      this.steamBusy = false;
    }
  }

  #returnFromSteam(connections: Connections) {
    if (!this.#steamOpened || connections.steamPending) {
      return;
    }
    this.#steamOpened = false;
    if (connections.steamError !== SteamError.EXPIRED) {
      bringToFront();
    }
  }

  #apply(connections: Connections) {
    this.current = connections;
    this.problem = githubProblems[connections.githubError] ?? null;
    this.steamProblem = steamProblems[connections.steamError] ?? null;
    this.loadFailed = false;
  }
}

function describe(cause: unknown, unreachable: Key, fallback: Key): Key {
  if (!(cause instanceof ServerError)) {
    return fallback;
  }
  switch (cause.code) {
    case ErrorCode.TOO_MANY_REQUESTS:
      return "common.tooManyRequests";
    case ErrorCode.UNAVAILABLE:
      return unreachable;
    default:
      return fallback;
  }
}

export const connections = new ConnectionStore();
