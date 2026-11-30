import type { Key } from "@/i18n";
import { ErrorCode, GitHubError, type Connections } from "@/protocol/ludra/v1/server_pb";
import { ServerError, type Client } from "@/services/client";

const problems: Partial<Record<GitHubError, Key>> = {
  [GitHubError.EXPIRED]: "github.expired",
  [GitHubError.DENIED]: "github.denied",
  [GitHubError.ALREADY_LINKED]: "github.alreadyLinked",
  [GitHubError.FAILED]: "github.connectFailed",
};

class ConnectionStore {
  current = $state<Connections | null>(null);
  problem = $state<Key | null>(null);
  loadFailed = $state(false);
  busy = $state(false);

  #client: Client | null = null;
  #wanted = false;

  attach(client: Client) {
    this.#client = client;
    client.onConnections = (connections) => this.#apply(connections);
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
    this.current = null;
    this.problem = null;
    this.loadFailed = false;
    this.busy = false;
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
    return this.#run((client) => client.connectGithub(), "github.connectFailed");
  }

  cancel() {
    return this.#run((client) => client.cancelGithub(), "github.connectFailed");
  }

  disconnect() {
    return this.#run((client) => client.disconnectGithub(), "github.disconnectFailed");
  }

  async #run(action: (client: Client) => Promise<Connections>, fallback: Key) {
    const client = this.#client;
    if (!client || this.busy) {
      return;
    }
    this.busy = true;
    this.problem = null;
    try {
      this.#apply(await action(client));
    } catch (cause) {
      this.problem = describe(cause, fallback);
    } finally {
      this.busy = false;
    }
  }

  #apply(connections: Connections) {
    this.current = connections;
    this.problem = problems[connections.githubError] ?? null;
    this.loadFailed = false;
  }
}

function describe(cause: unknown, fallback: Key): Key {
  if (!(cause instanceof ServerError)) {
    return fallback;
  }
  switch (cause.code) {
    case ErrorCode.TOO_MANY_REQUESTS:
      return "common.tooManyRequests";
    case ErrorCode.UNAVAILABLE:
      return "github.unreachable";
    default:
      return fallback;
  }
}

export const connections = new ConnectionStore();
