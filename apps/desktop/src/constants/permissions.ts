export type PermissionCategory = "Gerais" | "Membros e moderação" | "Texto" | "Voz" | "Administrador";

export type PermissionKey =
  | "viewChannels"
  | "manageCommunity"
  | "manageChannels"
  | "manageRoles"
  | "manageMusic"
  | "manageEvents"
  | "viewAuditLog"
  | "createInvite"
  | "manageInvites"
  | "changeNickname"
  | "manageNicknames"
  | "kickMembers"
  | "banMembers"
  | "timeoutMembers"
  | "approveJoinRequests"
  | "sendMessages"
  | "embedLinks"
  | "attachFiles"
  | "addReactions"
  | "mentionEveryone"
  | "manageMessages"
  | "readHistory"
  | "useLfg"
  | "connectVoice"
  | "speak"
  | "useMusic"
  | "useMusicControls"
  | "muteMembers"
  | "deafenMembers"
  | "moveMembers"
  | "useVoiceActivity"
  | "stream"
  | "administrator";

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  description: string;
  category: PermissionCategory;
  channelScope: "both" | "text" | "voice" | "none";
  dangerous?: boolean;
  dangerWarning?: string;
}

export const PERMISSION_CATEGORIES: PermissionCategory[] = [
  "Gerais",
  "Membros e moderação",
  "Texto",
  "Voz",
  "Administrador",
];

export const PERMISSION_CATALOG: PermissionMeta[] = [
  {
    key: "viewChannels",
    label: "Ver canais",
    description: "Permite visualizar canais de texto, LFG e voz.",
    category: "Gerais",
    channelScope: "both",
  },
  {
    key: "manageCommunity",
    label: "Gerenciar comunidade",
    description: "Alterar nome, ícone, banner, cor, descrição e privacidade.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "manageChannels",
    label: "Gerenciar canais",
    description: "Criar, editar, excluir, reordenar e configurar permissões de canais.",
    category: "Gerais",
    channelScope: "both",
  },
  {
    key: "manageRoles",
    label: "Gerenciar cargos",
    description: "Criar, editar e atribuir cargos abaixo do próprio cargo mais alto.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "manageMusic",
    label: "Gerenciar Ludra Música",
    description: "Configurar prefixo, instâncias, limites, DJ e painel do Ludra Música.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "manageEvents",
    label: "Gerenciar eventos",
    description: "Criar, editar e remover eventos da comunidade.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "viewAuditLog",
    label: "Ver registro de atividades",
    description: "Consultar o histórico de ações administrativas e de moderação.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "createInvite",
    label: "Criar convites",
    description: "Gerar links de convite para novos membros.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "manageInvites",
    label: "Gerenciar convites",
    description: "Visualizar todos os convites ativos e revogar links.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "changeNickname",
    label: "Alterar o próprio apelido",
    description: "Definir um apelido personalizado nesta comunidade.",
    category: "Gerais",
    channelScope: "none",
  },
  {
    key: "manageNicknames",
    label: "Alterar apelido de outros",
    description: "Modificar o apelido de membros abaixo na hierarquia.",
    category: "Gerais",
    channelScope: "none",
  },

  {
    key: "kickMembers",
    label: "Expulsar",
    description: "Remover membros abaixo na hierarquia da comunidade.",
    category: "Membros e moderação",
    channelScope: "none",
  },
  {
    key: "banMembers",
    label: "Banir",
    description: "Banir permanentemente membros abaixo na hierarquia e gerenciar banidos.",
    category: "Membros e moderação",
    channelScope: "none",
  },
  {
    key: "timeoutMembers",
    label: "Silenciar temporariamente (timeout)",
    description: "Impedir temporariamente que um membro envie mensagens, reaja ou entre em voz.",
    category: "Membros e moderação",
    channelScope: "none",
  },
  {
    key: "approveJoinRequests",
    label: "Aprovar pedidos de entrada",
    description: "Aceitar ou recusar solicitações em comunidades mediante aprovação.",
    category: "Membros e moderação",
    channelScope: "none",
  },

  {
    key: "sendMessages",
    label: "Enviar mensagens",
    description: "Escrever mensagens em canais de texto e no chat de canais de voz.",
    category: "Texto",
    channelScope: "both",
  },
  {
    key: "embedLinks",
    label: "Enviar links com pré-visualização",
    description: "Exibir prévia de links enviados no chat.",
    category: "Texto",
    channelScope: "text",
  },
  {
    key: "attachFiles",
    label: "Enviar arquivos e imagens",
    description: "Anexar imagens e arquivos nas mensagens.",
    category: "Texto",
    channelScope: "text",
  },
  {
    key: "addReactions",
    label: "Reagir",
    description: "Adicionar reações às mensagens dos canais.",
    category: "Texto",
    channelScope: "text",
  },
  {
    key: "mentionEveryone",
    label: "Mencionar @todos",
    description: "Notificar todos os membros de um canal com @todos.",
    category: "Texto",
    channelScope: "text",
  },
  {
    key: "manageMessages",
    label: "Gerenciar mensagens",
    description: "Apagar mensagens de outros membros, fixar e ignorar modo lento.",
    category: "Texto",
    channelScope: "text",
  },
  {
    key: "readHistory",
    label: "Ler histórico",
    description: "Visualizar mensagens enviadas anteriormente no canal.",
    category: "Texto",
    channelScope: "both",
  },
  {
    key: "useLfg",
    label: 'Publicar no "Procurando grupo"',
    description: "Criar e participar de anúncios no quadro LFG.",
    category: "Texto",
    channelScope: "text",
  },

  {
    key: "connectVoice",
    label: "Conectar",
    description: "Entrar em canais de voz da comunidade.",
    category: "Voz",
    channelScope: "voice",
  },
  {
    key: "speak",
    label: "Falar",
    description: "Ativar microfone e falar em canais de voz.",
    category: "Voz",
    channelScope: "voice",
  },
  {
    key: "useMusic",
    label: "Usar comandos do Ludra Música",
    description: "Pedir faixas, ver fila, favoritar, jogar Adivinhe a música e votar para pular.",
    category: "Voz",
    channelScope: "both",
  },
  {
    key: "useMusicControls",
    label: "Controlar música (DJ)",
    description: "Pausar, pular sem votação, mover, limpar fila e encerrar sessões de música.",
    category: "Voz",
    channelScope: "both",
  },
  {
    key: "muteMembers",
    label: "Silenciar outros na call",
    description: "Mutar microfone de membros abaixo na hierarquia.",
    category: "Voz",
    channelScope: "voice",
  },
  {
    key: "deafenMembers",
    label: "Ensurdecer outros",
    description: "Ensurdecer membros abaixo na hierarquia em canais de voz.",
    category: "Voz",
    channelScope: "voice",
  },
  {
    key: "moveMembers",
    label: "Mover membros entre canais de voz",
    description: "Deslocar participantes entre salas de voz.",
    category: "Voz",
    channelScope: "voice",
  },
  {
    key: "useVoiceActivity",
    label: "Usar detecção de voz",
    description: "Detectar fala automaticamente pelo volume do microfone.",
    category: "Voz",
    channelScope: "voice",
  },
  {
    key: "stream",
    label: "Transmitir tela/câmera",
    description: "Compartilhar tela ou câmera nas salas de voz (reservado para fase futura).",
    category: "Voz",
    channelScope: "voice",
  },

  {
    key: "administrator",
    label: "Administrador",
    description: "Concede todas as permissões e ignora restrições de canal.",
    category: "Administrador",
    channelScope: "none",
    dangerous: true,
    dangerWarning: "Quem tiver este cargo pode fazer tudo, exceto excluir a comunidade ou transferir a posse.",
  },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_CATALOG.map((p) => p.key);

export const TIMEOUT_BLOCKED_PERMISSIONS = new Set<PermissionKey>([
  "sendMessages",
  "addReactions",
  "useMusic",
  "useMusicControls",
  "speak",
  "connectVoice",
  "useLfg",
]);

export const DEFAULT_EVERYONE_PERMISSIONS: PermissionKey[] = [
  "viewChannels",
  "createInvite",
  "changeNickname",
  "sendMessages",
  "embedLinks",
  "attachFiles",
  "addReactions",
  "readHistory",
  "useLfg",
  "connectVoice",
  "speak",
  "useMusic",
  "useVoiceActivity",
];

export const MODERATOR_PERMISSIONS: PermissionKey[] = [
  ...DEFAULT_EVERYONE_PERMISSIONS,
  "manageMusic",
  "useMusicControls",
  "manageNicknames",
  "kickMembers",
  "banMembers",
  "timeoutMembers",
  "approveJoinRequests",
  "manageMessages",
  "manageInvites",
  "manageEvents",
  "viewAuditLog",
  "muteMembers",
  "deafenMembers",
  "moveMembers",
];

export const ROLE_COLOR_PALETTE = [
  "#8b5cf6",
  "#a855f7",
  "#c084fc",
  "#6366f1",
  "#3b82f6",
  "#38bdf8",
  "#06b6d4",
  "#14b8a6",
  "#22c55e",
  "#84cc16",
  "#eab308",
  "#f59e0b",
  "#f97316",
  "#ef4444",
  "#f43f5e",
  "#ec4899",
];

export type RolePresetId = "moderator" | "admin" | "guest" | "player" | "blank";

export const ROLE_PRESETS: {
  id: RolePresetId;
  label: string;
  name: string;
  color: string;
  emoji: string;
  displaySeparately: boolean;
  permissions: PermissionKey[];
}[] = [
  {
    id: "moderator",
    label: "Moderador",
    name: "Moderador",
    color: "#38bdf8",
    emoji: "🛡️",
    displaySeparately: true,
    permissions: MODERATOR_PERMISSIONS,
  },
  {
    id: "admin",
    label: "Administrador",
    name: "Administrador",
    color: "#8b5cf6",
    emoji: "⚡",
    displaySeparately: true,
    permissions: ["administrator"],
  },
  {
    id: "guest",
    label: "Convidado (somente leitura)",
    name: "Convidado",
    color: "#9ca3af",
    emoji: "👀",
    displaySeparately: false,
    permissions: ["viewChannels", "readHistory"],
  },
  {
    id: "player",
    label: "Jogador",
    name: "Jogador",
    color: "#22c55e",
    emoji: "🎮",
    displaySeparately: true,
    permissions: [...DEFAULT_EVERYONE_PERMISSIONS, "stream"],
  },
  {
    id: "blank",
    label: "Em branco",
    name: "Novo cargo",
    color: "#a855f7",
    emoji: "",
    displaySeparately: false,
    permissions: [],
  },
];

export const TIMEOUT_DURATIONS: { label: string; ms: number }[] = [
  { label: "1 minuto", ms: 60_000 },
  { label: "10 minutos", ms: 600_000 },
  { label: "1 hora", ms: 3_600_000 },
  { label: "1 dia", ms: 86_400_000 },
  { label: "1 semana", ms: 604_800_000 },
];

export const SLOWMODE_PRESETS: { label: string; seconds: number }[] = [
  { label: "Desativado", seconds: 0 },
  { label: "5 segundos", seconds: 5 },
  { label: "10 segundos", seconds: 10 },
  { label: "30 segundos", seconds: 30 },
  { label: "1 minuto", seconds: 60 },
  { label: "5 minutos", seconds: 300 },
  { label: "15 minutos", seconds: 900 },
  { label: "1 hora", seconds: 3600 },
  { label: "6 horas", seconds: 21600 },
];

const LEGACY_MAP: Record<string, PermissionKey[]> = {
  manage_community: ["manageCommunity", "viewAuditLog"],
  manage_channels: ["manageChannels"],
  manage_roles: ["manageRoles"],
  kick_members: ["kickMembers", "timeoutMembers"],
  ban_members: ["banMembers"],
  create_invites: ["createInvite"],
  send_messages: ["viewChannels", "sendMessages", "readHistory", "addReactions", "useLfg", "embedLinks", "attachFiles"],
  manage_messages: ["manageMessages", "manageNicknames"],
  connect_voice: ["connectVoice", "speak", "useVoiceActivity"],
};

const VALID_KEYS = new Set<string>(ALL_PERMISSION_KEYS);

export function migrateLegacyPermissions(raw: string[]): PermissionKey[] {
  const out = new Set<PermissionKey>();
  for (const key of raw) {
    if (VALID_KEYS.has(key)) {
      out.add(key as PermissionKey);
    } else if (LEGACY_MAP[key]) {
      for (const mapped of LEGACY_MAP[key]) out.add(mapped);
    }
  }
  return Array.from(out);
}
