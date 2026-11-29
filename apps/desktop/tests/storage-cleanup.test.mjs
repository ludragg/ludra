import assert from "node:assert/strict";
import { runLegacyStorageCleanup } from "../src/services/storage-cleanup.ts";

class MemoryStorage {
  #map = new Map();
  get length() {
    return this.#map.size;
  }
  key(index) {
    return Array.from(this.#map.keys())[index] ?? null;
  }
  getItem(k) {
    return this.#map.has(k) ? this.#map.get(k) : null;
  }
  setItem(k, v) {
    this.#map.set(k, String(v));
  }
  removeItem(k) {
    this.#map.delete(k);
  }
}

const ls = new MemoryStorage();
const ss = new MemoryStorage();

ls.setItem("ludra:bot-platform:v1", JSON.stringify({ installations: [{ botId: "bot-music" }] }));
ls.setItem("ludra:music:c1:ch1", JSON.stringify({ queue: [] }));
ls.setItem("ludra:music:settings:v1", JSON.stringify({}));
ls.setItem("ludra:installations:v1", JSON.stringify([]));
ss.setItem("ludra:pending-bot-auth:v1", "/bots/bot-music/adicionar");
ls.setItem("ludra:roles:corrupted", "{not-valid-json");

ls.setItem(
  "ludra:communities",
  JSON.stringify({
    version: 2,
    communities: [{ id: "c1", name: "Minha Comunidade", ownerId: "u1" }],
    roles: [
      {
        id: "r-everyone",
        communityId: "c1",
        name: "@todos",
        isDefault: true,
        isManaged: false,
        permissions: ["sendMessages", "useCommands", "useMusicControls"],
      },
      {
        id: "r-mod",
        communityId: "c1",
        name: "Moderador",
        isDefault: false,
        isManaged: false,
        permissions: ["kickMembers", "manageBots"],
      },
      {
        id: "role_bot_1",
        communityId: "c1",
        name: "Ludra Música",
        isDefault: false,
        isManaged: true,
        permissions: ["sendMessages"],
      },
      {
        id: "role_dj_1",
        communityId: "c1",
        name: "DJ",
        isDefault: false,
        isManaged: false,
        permissions: ["useMusicControls"],
      },
    ],
    members: [
      { userId: "u1", communityId: "c1", roleIds: ["r-mod", "role_dj_1"], nickname: "Dono" },
      { userId: "bot-music", communityId: "c1", roleIds: ["role_bot_1"], nickname: "Ludra Música" },
    ],
    overrides: [
      {
        channelId: "ch1",
        targetType: "role",
        targetId: "r-everyone",
        allow: ["sendMessages", "useCommands"],
        deny: ["useMusicControls"],
      },
      { channelId: "ch1", targetType: "role", targetId: "role_bot_1", allow: ["sendMessages"], deny: [] },
    ],
    messages: [
      { id: "m1", channelId: "ch1", authorId: "u1", content: "Oi pessoal!", createdAt: 1 },
      {
        id: "m2",
        channelId: "ch1",
        authorId: "sistema",
        content: "Ludra Música foi adicionado por Dono.",
        createdAt: 2,
      },
      { id: "m3", channelId: "ch1", authorId: "bot-polls", content: "Enquete criada", createdAt: 3 },
    ],
    auditLogs: [
      {
        id: "a1",
        communityId: "c1",
        actorId: "u1",
        action: "role_created",
        target: "Moderador",
        details: "Criou cargo",
        createdAt: 1,
      },
      {
        id: "a2",
        communityId: "c1",
        actorId: "u1",
        action: "bot_installed",
        target: "Ludra Música",
        details: "Instalou",
        createdAt: 2,
      },
    ],
    unreadByChannel: { ch1: 1 },
  }),
);

const firstRun = runLegacyStorageCleanup(ls, ss);
assert.equal(firstRun.ran, true);
assert.equal(ls.getItem("ludra:bot-platform:v1"), null);
assert.equal(ls.getItem("ludra:music:c1:ch1"), null);
assert.equal(ls.getItem("ludra:music:settings:v1"), null);
assert.equal(ls.getItem("ludra:installations:v1"), null);
assert.equal(ss.getItem("ludra:pending-bot-auth:v1"), null);

const cleaned = JSON.parse(ls.getItem("ludra:communities"));
assert.equal(cleaned.roles.length, 2);
assert.deepEqual(cleaned.roles[0].permissions, ["sendMessages"]);
assert.deepEqual(cleaned.roles[1].permissions, ["kickMembers"]);
assert.equal(cleaned.members.length, 1);
assert.deepEqual(cleaned.members[0].roleIds, ["r-mod"]);
assert.equal(cleaned.overrides.length, 1);
assert.deepEqual(cleaned.overrides[0].allow, ["sendMessages"]);
assert.deepEqual(cleaned.overrides[0].deny, []);
assert.equal(cleaned.messages.length, 1);
assert.equal(cleaned.messages[0].id, "m1");
assert.equal(cleaned.auditLogs.length, 1);
assert.equal(cleaned.auditLogs[0].action, "role_created");
assert.equal(cleaned.unreadByChannel.ch1, 1);

const secondRun = runLegacyStorageCleanup(ls, ss);
assert.equal(secondRun.ran, false);

console.log("Todos os testes de migração e limpeza de dados legados passaram com sucesso!");
