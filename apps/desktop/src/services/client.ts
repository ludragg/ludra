import { create, fromBinary, toBinary, type MessageInitShape } from "@bufbuild/protobuf";
import { timestampMs } from "@bufbuild/protobuf/wkt";
import type { Area } from "@/helpers/crop";
import { splitKey } from "@/helpers/files";
import { t } from "@/i18n";
import { ClientFrameSchema, type CodePurpose } from "@/protocol/ludra/v1/client_pb";
import {
  FileSignalKind,
  type CallSignal,
  type Conversation,
  type FileSignal,
  type Friend,
  type GameDetails,
  type GameEntry,
  type GameWallSchema,
  type GroupCall,
  type Message,
  type MusicAction,
  MusicMedia,
  type MusicRoomState,
  type MusicSearchResult,
  type Presence,
  type Profile,
  type ProfileImageKind,
  type SignalKind,
  type User,
  type Visibility,
} from "@/protocol/ludra/v1/models_pb";
import {
  ErrorCode,
  GameLibraryStatus,
  ServerFrameSchema,
  type Connections,
  type GameTrailerData,
  type GroupCallJoined,
  type ServerFrame,
} from "@/protocol/ludra/v1/server_pb";
import { restoreAway } from "./away";

type Request = MessageInitShape<typeof ClientFrameSchema>["payload"];
type Reply = ServerFrame["payload"];
type Replies = { [R in Reply as R extends { case: infer K extends string } ? K : never]: R["value"] };
type ReplyCase = Exclude<keyof Replies, "error">;
type Settle = (reply: Reply | null) => void;

const pingEvery = 10_000;
const pingTimeout = 30_000;
const requestTimeout = 120_000;
const uploadChunk = 512 * 1024;

export type Account = {
  user: User;
  token: string;
  email: string;
  twoFactor: boolean;
  renamedAt: number | null;
  connectionsVisibility: Visibility;
  activityVisibility: Visibility;
};

export type SignIn = { account: Account } | { pendingEmail: string } | { twoFactorEmail: string };

export class ServerError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export class Client {
  onMessage: (message: Message) => void = () => {};
  onMessageUpdated: (message: Message) => void = () => {};
  onMessageDeleted: (conversationId: string, messageId: string, last: Message | undefined) => void = () => {};
  onPresence: (userId: string, presence: Presence) => void = () => {};
  onActivity: (userId: string, name: string, icon: Uint8Array) => void = () => {};
  onFriend: (friend: Friend) => void = () => {};
  onFriendRemoved: (userId: string) => void = () => {};
  onUserUpdated: (user: User) => void = () => {};
  onTwoFactorChanged: (enabled: boolean) => void = () => {};
  onCallSignal: (signal: CallSignal) => void = () => {};
  onFileSignal: (signal: FileSignal) => void = () => {};
  onConversationUpdated: (conversation: Conversation) => void = () => {};
  onBlocked: (users: User[]) => void = () => {};
  onConversationRemoved: (conversationId: string) => void = () => {};
  onGroupCallUpdated: (conversationId: string, call: GroupCall | undefined) => void = () => {};
  onGroupCallRinging: (conversationId: string, starter: User) => void = () => {};
  onUpdateAvailable: (version: string) => void = () => {};
  onConnections: (connections: Connections) => void = () => {};
  onEmailChanged: (email: string) => void = () => {};
  onVisibilityChanged: (visibility: Visibility) => void = () => {};
  onActivityVisibilityChanged: (visibility: Visibility) => void = () => {};
  onStreamPreview: (conversationId: string, userId: string, image: string) => void = () => {};
  onMusicState: (state: MusicRoomState) => void = () => {};
  onVideoState: (state: MusicRoomState) => void = () => {};
  onClose: () => void = () => {};

  #socket: WebSocket;
  #nextId = 1;
  #pending = new Map<number, Settle>();
  #heartbeat: number;
  #heardAt = Date.now();

  static connect(url: string): Promise<Client> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.binaryType = "arraybuffer";
      socket.onopen = () => resolve(new Client(socket));
      socket.onerror = () => reject(new Error(t("common.connectionFailed")));
    });
  }

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.onerror = null;
    socket.onmessage = (event) => this.#receive(event.data);
    socket.onclose = () => this.#closed();
    this.#heartbeat = window.setInterval(() => this.#ping(), pingEvery);
  }

  register(email: string, username: string, password: string, locale: string): Promise<SignIn> {
    return this.#signIn({ case: "register", value: { email, username, password, locale } });
  }

  login(login: string, password: string, locale: string): Promise<SignIn> {
    return this.#signIn({ case: "login", value: { login, password, locale } });
  }

  verifyEmail(email: string, code: string): Promise<SignIn> {
    return this.#signIn({ case: "verifyEmail", value: { email, code } });
  }

  verifyTwoFactor(code: string): Promise<SignIn> {
    return this.#signIn({ case: "verifyTwoFactor", value: { code } });
  }

  resetPassword(email: string, code: string, password: string): Promise<SignIn> {
    return this.#signIn({ case: "resetPassword", value: { email, code, password } });
  }

  resume(token: string): Promise<SignIn> {
    return this.#signIn({ case: "resume", value: { token } });
  }

  async sendCode(email: string, purpose: CodePurpose, locale: string) {
    await this.#request({ case: "sendCode", value: { email, purpose, locale } }, "codeSent");
  }

  async resendTwoFactor(locale: string) {
    await this.#request({ case: "resendTwoFactor", value: { locale } }, "codeSent");
  }

  async logout() {
    await this.#request({ case: "logout", value: {} }, "loggedOut");
  }

  async listConversations(): Promise<Conversation[]> {
    const { conversations } = await this.#request({ case: "listConversations", value: {} }, "conversationList");
    return conversations;
  }

  async openConversation(username: string): Promise<Conversation> {
    const { conversation } = await this.#request(
      { case: "openConversation", value: { username } },
      "conversationOpened",
    );
    return conversation!;
  }

  loadMessages(conversationId: string, beforeId = "") {
    return this.#request({ case: "loadMessages", value: { conversationId, beforeId } }, "messageHistory");
  }

  async sendMessage(conversationId: string, content: string, replyToId = ""): Promise<Message> {
    const { message } = await this.#request(
      { case: "sendMessage", value: { conversationId, content, replyToId } },
      "messageCreated",
    );
    return message!;
  }

  async editMessage(messageId: string, content: string): Promise<Message> {
    const { message } = await this.#request({ case: "editMessage", value: { messageId, content } }, "messageUpdated");
    return message!;
  }

  getImage(id: string, offset: number) {
    return this.#request({ case: "getImage", value: { id, offset } }, "imageData");
  }

  async sendDirectFiles(
    conversationId: string,
    files: { name: string; size: number; mime: string; censored: boolean }[],
    content = "",
    replyToId = "",
  ): Promise<Message> {
    const [first, ...extra] = files;
    const { message } = await this.#request(
      {
        case: "sendDirectFile",
        value: {
          conversationId,
          name: first.name,
          size: BigInt(first.size),
          mime: first.mime,
          censored: first.censored,
          extra: extra.map((file) => ({ ...file, size: BigInt(file.size) })),
          content,
          replyToId,
        },
      },
      "messageCreated",
    );
    return message!;
  }

  requestFile(key: string, transferId: string, direct: boolean, offset = 0, length = 0) {
    const { messageId, index } = splitKey(key);
    return this.#request(
      {
        case: "fileSignal",
        value: {
          messageId,
          fileIndex: index,
          transferId,
          direct,
          offset: BigInt(offset),
          length: BigInt(length),
          kind: FileSignalKind.REQUEST,
        },
      },
      "fileTransfer",
    );
  }

  async fileSignal(
    key: string,
    transferId: string,
    peerId: string,
    kind: FileSignalKind,
    payload = "",
    ranged = false,
  ) {
    const { messageId } = splitKey(key);
    await this.#request({ case: "fileSignal", value: { messageId, transferId, peerId, kind, payload, ranged } }, "ack");
  }

  searchGifs(query: string, pos: string, locale: string) {
    return this.#request({ case: "searchGifs", value: { query, pos, locale } }, "gifResults");
  }

  gifPreview(id: string) {
    return this.#request({ case: "getGifPreview", value: { id } }, "imageData");
  }

  async sendGif(conversationId: string, id: string, replyToId = ""): Promise<Message> {
    const { message } = await this.#request(
      { case: "sendGif", value: { conversationId, id, replyToId } },
      "messageCreated",
    );
    return message!;
  }

  async removePreview(messageId: string): Promise<Message> {
    const { message } = await this.#request({ case: "removePreview", value: { messageId } }, "messageUpdated");
    return message!;
  }

  deleteMessage(messageId: string) {
    return this.#request({ case: "deleteMessage", value: { messageId } }, "messageDeleted");
  }

  async setUsername(username: string): Promise<User> {
    const { user } = await this.#request({ case: "setUsername", value: { username } }, "userUpdated");
    return user!;
  }

  async listFriends(): Promise<Friend[]> {
    const { friends } = await this.#request({ case: "listFriends", value: {} }, "friendList");
    return friends;
  }

  async listBlocked(): Promise<User[]> {
    const { users } = await this.#request({ case: "listBlocked", value: {} }, "blockedList");
    return users;
  }

  async blockUser(userId: string): Promise<User[]> {
    const { users } = await this.#request({ case: "blockUser", value: { userId } }, "blockedList");
    return users;
  }

  async unblockUser(userId: string): Promise<User[]> {
    const { users } = await this.#request({ case: "unblockUser", value: { userId } }, "blockedList");
    return users;
  }

  async addFriend(username: string): Promise<Friend> {
    const { friend } = await this.#request({ case: "addFriend", value: { username } }, "friendUpdated");
    return friend!;
  }

  async acceptFriend(userId: string): Promise<Friend> {
    const { friend } = await this.#request({ case: "acceptFriend", value: { userId } }, "friendUpdated");
    return friend!;
  }

  async removeFriend(userId: string) {
    await this.#request({ case: "removeFriend", value: { userId } }, "friendRemoved");
  }

  async setPresence(presence: Presence) {
    await this.#request({ case: "setPresence", value: { presence } }, "presenceChanged");
  }

  async setActivity(name: string, icon: Uint8Array = new Uint8Array()): Promise<{ name: string; icon: Uint8Array }> {
    const reply = await this.#request({ case: "setActivity", value: { name, icon } }, "activityChanged");
    return { name: reply.name, icon: reply.icon };
  }

  async changePassword(currentPassword: string, newPassword: string) {
    await this.#request({ case: "changePassword", value: { currentPassword, newPassword } }, "passwordChanged");
  }

  async setTwoFactor(enabled: boolean, password: string) {
    await this.#request({ case: "setTwoFactor", value: { enabled, password } }, "twoFactorChanged");
  }

  async setIdentityKey(key: string) {
    await this.#request({ case: "setIdentityKey", value: { key } }, "ack");
  }

  async listIdentityKeys(userIds: string[]): Promise<Record<string, string>> {
    const { keys } = await this.#request({ case: "listIdentityKeys", value: { userIds } }, "identityKeys");
    return keys;
  }

  async setAvatar(image: Uint8Array): Promise<User> {
    const { user } = await this.#request({ case: "setAvatar", value: { image } }, "userUpdated");
    return user!;
  }

  async removeAvatar(): Promise<User> {
    const { user } = await this.#request({ case: "removeAvatar", value: {} }, "userUpdated");
    return user!;
  }

  async getProfile(userId: string): Promise<Profile> {
    const { profile } = await this.#request({ case: "getProfile", value: { userId } }, "profileData");
    return profile!;
  }

  async setBio(bio: string): Promise<Profile> {
    const { profile } = await this.#request({ case: "setBio", value: { bio } }, "profileData");
    return profile!;
  }

  async searchGames(query: string): Promise<{ games: GameEntry[]; status: GameLibraryStatus }> {
    const reply = await this.#request({ case: "searchGames", value: { query } }, "gameResults");
    return { games: reply.games, status: reply.status };
  }

  async setGameWall(wall: MessageInitShape<typeof GameWallSchema>): Promise<Profile> {
    const { profile } = await this.#request({ case: "setGameWall", value: { wall } }, "profileData");
    return profile!;
  }

  async getGameDetails(id: string, locale: string): Promise<GameDetails> {
    const { details } = await this.#request({ case: "getGameDetails", value: { id, locale } }, "gameDetailsData");
    return details!;
  }

  async getGameTrailer(id: string, index: number, track = "", segment = 0): Promise<GameTrailerData> {
    return this.#request({ case: "getGameTrailer", value: { id, index, track, segment } }, "gameTrailerData");
  }

  async uploadProfileImage(
    kind: ProfileImageKind,
    data: Uint8Array,
    still: Uint8Array = new Uint8Array(),
    crop?: Area,
  ): Promise<Profile> {
    const total = data.length;
    const chunk = (offset: number) => ({
      kind,
      data: data.subarray(offset, offset + uploadChunk),
      offset,
      total,
      still: offset === 0 ? still : new Uint8Array(),
      crop: offset === 0 ? crop : undefined,
    });
    let offset = 0;
    for (; offset + uploadChunk < total; offset += uploadChunk) {
      await this.#request({ case: "setProfileImage", value: chunk(offset) }, "ack");
    }
    const { profile } = await this.#request({ case: "setProfileImage", value: chunk(offset) }, "profileData");
    return profile!;
  }

  async removeBanner(): Promise<Profile> {
    const { profile } = await this.#request({ case: "removeBanner", value: {} }, "profileData");
    return profile!;
  }

  async startEmailChange(email: string, password: string, locale: string) {
    await this.#request({ case: "startEmailChange", value: { email, password, locale } }, "codeSent");
  }

  async confirmEmailChange(code: string, locale: string): Promise<string> {
    const { email } = await this.#request({ case: "confirmEmailChange", value: { code, locale } }, "emailChanged");
    return email;
  }

  async setConnectionsVisibility(visibility: Visibility): Promise<Visibility> {
    const reply = await this.#request(
      { case: "setConnectionsVisibility", value: { visibility } },
      "connectionsVisibilityChanged",
    );
    return reply.visibility;
  }

  async setActivityVisibility(visibility: Visibility, onlyIfUnset = false): Promise<Visibility> {
    const reply = await this.#request(
      { case: "setActivityVisibility", value: { visibility, onlyIfUnset } },
      "activityVisibilityChanged",
    );
    return reply.visibility;
  }

  getConnections() {
    return this.#request({ case: "getConnections", value: {} }, "connections");
  }

  connectGithub() {
    return this.#request({ case: "connectGithub", value: {} }, "connections");
  }

  cancelGithub() {
    return this.#request({ case: "cancelGithub", value: {} }, "connections");
  }

  disconnectGithub() {
    return this.#request({ case: "disconnectGithub", value: {} }, "connections");
  }

  connectSteam() {
    return this.#request({ case: "connectSteam", value: {} }, "connections");
  }

  cancelSteam() {
    return this.#request({ case: "cancelSteam", value: {} }, "connections");
  }

  disconnectSteam() {
    return this.#request({ case: "disconnectSteam", value: {} }, "connections");
  }

  async sendSignal(callId: string, kind: SignalKind, payload: string, peerId: string) {
    await this.#request({ case: "callSignal", value: { callId, kind, payload, peerId } }, "ack");
  }

  async createGroup(name: string, memberIds: string[]): Promise<Conversation> {
    const { conversation } = await this.#request(
      { case: "createGroup", value: { name, memberIds } },
      "conversationUpdated",
    );
    return conversation!;
  }

  async addGroupMembers(conversationId: string, userIds: string[]): Promise<Conversation> {
    const { conversation } = await this.#request(
      { case: "addGroupMembers", value: { conversationId, userIds } },
      "conversationUpdated",
    );
    return conversation!;
  }

  async removeGroupMember(conversationId: string, userId: string): Promise<Conversation> {
    const { conversation } = await this.#request(
      { case: "removeGroupMember", value: { conversationId, userId } },
      "conversationUpdated",
    );
    return conversation!;
  }

  async leaveGroup(conversationId: string) {
    await this.#request({ case: "leaveGroup", value: { conversationId } }, "conversationRemoved");
  }

  joinGroupCall(conversationId: string, direct: boolean): Promise<GroupCallJoined> {
    return this.#request({ case: "joinGroupCall", value: { conversationId, direct } }, "groupCallJoined");
  }

  async transferGroup(conversationId: string, userId: string): Promise<Conversation> {
    const { conversation } = await this.#request(
      { case: "transferGroup", value: { conversationId, userId } },
      "conversationUpdated",
    );
    return conversation!;
  }

  async renameGroup(conversationId: string, name: string): Promise<Conversation> {
    const { conversation } = await this.#request(
      { case: "renameGroup", value: { conversationId, name } },
      "conversationUpdated",
    );
    return conversation!;
  }

  async setGroupAvatar(conversationId: string, image: Uint8Array): Promise<Conversation> {
    const { conversation } = await this.#request(
      { case: "setGroupAvatar", value: { conversationId, image } },
      "conversationUpdated",
    );
    return conversation!;
  }

  async deleteGroup(conversationId: string) {
    await this.#request({ case: "deleteGroup", value: { conversationId } }, "conversationRemoved");
  }

  async declineGroupCall(conversationId: string) {
    await this.#request({ case: "declineGroupCall", value: { conversationId } }, "ack");
  }

  async leaveGroupCall(callId: string) {
    await this.#request({ case: "leaveGroupCall", value: { callId } }, "ack");
  }

  searchMusic(query: string, media: MusicMedia) {
    return this.#request({ case: "musicSearch", value: { query, media } }, "musicResults");
  }

  addMusicList(conversationId: string, link: string, media: MusicMedia): Promise<MusicRoomState> {
    return this.#room({ case: "musicAddList", value: { conversationId, link, media } }, media);
  }

  musicHistory(media: MusicMedia) {
    return this.#request({ case: "musicHistory", value: { media } }, "musicHistoryData");
  }

  musicLyrics(conversationId: string, itemId: string) {
    return this.#request({ case: "musicLyrics", value: { conversationId, itemId } }, "musicLyricsData");
  }

  musicThumb(videoId: string) {
    return this.#request({ case: "musicThumb", value: { videoId } }, "musicThumbData");
  }

  addMusic(conversationId: string, videoId: string, media: MusicMedia): Promise<MusicRoomState> {
    return this.#room({ case: "musicAdd", value: { conversationId, videoId, media } }, media);
  }

  removeMusic(conversationId: string, itemId: string, media: MusicMedia): Promise<MusicRoomState> {
    return this.#room({ case: "musicRemove", value: { conversationId, itemId, media } }, media);
  }

  clearMusic(conversationId: string, media: MusicMedia): Promise<MusicRoomState> {
    return this.#room({ case: "musicRemove", value: { conversationId, all: true, media } }, media);
  }

  controlMusic(
    conversationId: string,
    action: MusicAction,
    media: MusicMedia,
    itemId = "",
    position = 0,
  ): Promise<MusicRoomState> {
    return this.#room({ case: "musicControl", value: { conversationId, action, itemId, position, media } }, media);
  }

  setMusicListening(conversationId: string, listening: boolean, media: MusicMedia): Promise<MusicRoomState> {
    return this.#room({ case: "musicListen", value: { conversationId, listening, media } }, media);
  }

  async readyMusic(conversationId: string, itemId: string, media: MusicMedia): Promise<MusicRoomState | null> {
    const reply = await this.#send({ case: "musicReady", value: { conversationId, itemId, media } });
    if (reply.case === "musicState" || reply.case === "videoState") {
      return reply.value.state ?? null;
    }
    if (reply.case === "ack") {
      return null;
    }
    throw new Error(t("common.unexpectedReply"));
  }

  async measureClockOffset(): Promise<{ rtt: number; offsetMs: number } | null> {
    const t0 = Date.now();
    try {
      const reply = await this.#request({ case: "ping", value: { clientTimeMs: BigInt(t0) } }, "ack");
      const t1 = Date.now();
      if (reply.serverTimeMs <= 0n) {
        return null;
      }
      const rtt = Math.max(0, t1 - t0);
      const offsetMs = Number(reply.serverTimeMs) - (t0 + t1) / 2;
      return { rtt, offsetMs };
    } catch {
      return null;
    }
  }

  close() {
    this.onClose = () => {};
    this.#socket.close();
  }

  async #ping() {
    let timer = 0;
    const arm = () => {
      timer = window.setTimeout(
        () => (this.#socket.bufferedAmount > 0 || Date.now() - this.#heardAt < pingTimeout ? arm() : this.#drop()),
        pingTimeout,
      );
    };
    arm();
    await this.#send({ case: "ping", value: {} }).catch(() => undefined);
    window.clearTimeout(timer);
  }

  #drop() {
    this.#socket.onclose = null;
    this.#socket.onmessage = null;
    this.#socket.close();
    this.#closed();
  }

  #closed() {
    window.clearInterval(this.#heartbeat);
    this.#pending.forEach((settle) => settle(null));
    this.#pending.clear();
    this.onClose();
  }

  async #signIn(payload: Request): Promise<SignIn> {
    const reply = await this.#send(payload);

    switch (reply.case) {
      case "loggedIn": {
        const { user, token, email, twoFactor, usernameChangedAt, connectionsVisibility, activityVisibility } =
          reply.value;
        const renamedAt = usernameChangedAt ? timestampMs(usernameChangedAt) : null;
        return {
          account: { user: user!, token, email, twoFactor, renamedAt, connectionsVisibility, activityVisibility },
        };
      }
      case "verificationRequired":
        return { pendingEmail: reply.value.email };
      case "twoFactorRequired":
        return { twoFactorEmail: reply.value.email };
      default:
        throw new Error(t("common.unexpectedReply"));
    }
  }

  async #room(payload: Request, media: MusicMedia): Promise<MusicRoomState> {
    const expected = media === MusicMedia.VIDEO ? "videoState" : "musicState";
    const { state } = await this.#request(payload, expected);
    return state!;
  }

  async #request<C extends ReplyCase>(payload: Request, expected: C): Promise<Replies[C]> {
    const reply = await this.#send(payload);
    if (reply.case !== expected) {
      throw new Error(t("common.unexpectedReply"));
    }
    return reply.value as Replies[C];
  }

  #send(payload: Request): Promise<Reply> {
    const requestId = this.#nextId++;

    return new Promise((resolve, reject) => {
      if (this.#socket.readyState !== WebSocket.OPEN) {
        reject(new Error(t("common.connectionLost")));
        return;
      }
      const timer = window.setTimeout(() => {
        this.#pending.delete(requestId);
        reject(new Error(t("common.connectionLost")));
      }, requestTimeout);
      this.#pending.set(requestId, (reply) => {
        window.clearTimeout(timer);
        if (!reply) {
          reject(new Error(t("common.connectionLost")));
        } else if (reply.case === "error") {
          reject(new ServerError(reply.value.code, reply.value.message));
        } else {
          resolve(reply);
        }
      });

      this.#socket.send(toBinary(ClientFrameSchema, create(ClientFrameSchema, { requestId, payload })));
    });
  }

  #receive(data: ArrayBuffer) {
    this.#heardAt = Date.now();
    const frame = fromBinary(ServerFrameSchema, new Uint8Array(data));
    restoreAway(frame.payload);

    if (frame.requestId === 0) {
      this.#event(frame.payload);
      return;
    }

    this.#pending.get(frame.requestId)?.(frame.payload);
    this.#pending.delete(frame.requestId);
  }

  #event(payload: Reply) {
    switch (payload.case) {
      case "messageCreated":
        if (payload.value.message) {
          this.onMessage(payload.value.message);
        }
        break;
      case "messageUpdated":
        if (payload.value.message) {
          this.onMessageUpdated(payload.value.message);
        }
        break;
      case "messageDeleted":
        this.onMessageDeleted(payload.value.conversationId, payload.value.messageId, payload.value.lastMessage);
        break;
      case "presenceChanged":
        this.onPresence(payload.value.userId, payload.value.presence);
        break;
      case "activityChanged":
        this.onActivity(payload.value.userId, payload.value.name, payload.value.icon);
        break;
      case "friendUpdated":
        if (payload.value.friend) {
          this.onFriend(payload.value.friend);
        }
        break;
      case "friendRemoved":
        this.onFriendRemoved(payload.value.userId);
        break;
      case "userUpdated":
        if (payload.value.user) {
          this.onUserUpdated(payload.value.user);
        }
        break;
      case "twoFactorChanged":
        this.onTwoFactorChanged(payload.value.enabled);
        break;
      case "callSignal":
        this.onCallSignal(payload.value);
        break;
      case "fileSignal":
        this.onFileSignal(payload.value);
        break;
      case "conversationUpdated":
        if (payload.value.conversation) {
          this.onConversationUpdated(payload.value.conversation);
        }
        break;
      case "blockedList":
        this.onBlocked(payload.value.users);
        break;
      case "conversationRemoved":
        this.onConversationRemoved(payload.value.conversationId);
        break;
      case "groupCallUpdated":
        this.onGroupCallUpdated(payload.value.conversationId, payload.value.call);
        break;
      case "groupCallRinging":
        if (payload.value.starter) {
          this.onGroupCallRinging(payload.value.conversationId, payload.value.starter);
        }
        break;
      case "updateAvailable":
        this.onUpdateAvailable(payload.value.version);
        break;
      case "connections":
        this.onConnections(payload.value);
        break;
      case "emailChanged":
        this.onEmailChanged(payload.value.email);
        break;
      case "connectionsVisibilityChanged":
        this.onVisibilityChanged(payload.value.visibility);
        break;
      case "activityVisibilityChanged":
        this.onActivityVisibilityChanged(payload.value.visibility);
        break;
      case "streamPreview":
        this.onStreamPreview(payload.value.conversationId, payload.value.userId, payload.value.image);
        break;
      case "musicState":
        if (payload.value.state) {
          this.onMusicState(payload.value.state);
        }
        break;
      case "videoState":
        if (payload.value.state) {
          this.onVideoState(payload.value.state);
        }
        break;
    }
  }
}
