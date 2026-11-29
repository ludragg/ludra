export type MusicCommandCategory =
  | "Reprodução"
  | "Fila"
  | "Autoplay"
  | "Coleções e favoritos"
  | "Adivinhe a música"
  | "Áudio"
  | "Configuração"
  | "Ajuda e status";

export interface MusicCommandDef {
  name: string;
  aliases: string[];
  category: MusicCommandCategory;
  usage: string;
  description: string;
  permission: "useMusic" | "useMusicControls" | "manageMusic";
}

export interface ParsedMusicCommand {
  command: string;
  args: string[];
  rawArgText: string;
  targetInstanceIndex: number | null;
  flags: {
    agora: boolean;
    inserir: boolean;
    embaralhar: boolean;
    inverter: boolean;
    selecionar: boolean;
    unico: boolean;
    remover: boolean;
    buscar: boolean;
    ordem: boolean;
    inicio: number | null;
    fim: number | null;
    pagina: number | null;
  };
}

export const MUSIC_COMMAND_CATALOG: MusicCommandDef[] = [
  {
    name: "tocar",
    aliases: ["play", "p"],
    category: "Reprodução",
    usage: "/tocar [link|busca] [--agora|--inserir|--selecionar|--unico]",
    description:
      "Toca música (Spotify, Apple Music, SoundCloud, Deezer, Mixcloud, Bandcamp, rádio ou CC0). Só música, sem vídeos.",
    permission: "useMusic",
  },
  {
    name: "inserir",
    aliases: ["playnext", "pn"],
    category: "Reprodução",
    usage: "/inserir [link|busca]",
    description: "Coloca a faixa logo em seguida na fila.",
    permission: "useMusic",
  },
  {
    name: "tocarsair",
    aliases: ["playleave"],
    category: "Reprodução",
    usage: "/tocarsair [link|busca]",
    description: "Toca uma faixa e encerra a sessão ao terminar.",
    permission: "useMusic",
  },
  {
    name: "pausar",
    aliases: ["pause"],
    category: "Reprodução",
    usage: "/pausar",
    description: "Pausa a sessão para todos os ouvintes.",
    permission: "useMusicControls",
  },
  {
    name: "continuar",
    aliases: ["resume"],
    category: "Reprodução",
    usage: "/continuar",
    description: "Retoma a sessão sincronizada.",
    permission: "useMusicControls",
  },
  {
    name: "parar",
    aliases: ["stop"],
    category: "Reprodução",
    usage: "/parar",
    description: "Para a reprodução e limpa a fila.",
    permission: "useMusicControls",
  },
  {
    name: "sair",
    aliases: ["leave", "dc"],
    category: "Reprodução",
    usage: "/sair",
    description: "Encerra a sessão da instância neste canal de voz.",
    permission: "useMusicControls",
  },
  {
    name: "entrar",
    aliases: ["join"],
    category: "Reprodução",
    usage: "/entrar [link|busca]",
    description: "Faz o bot entrar no seu canal de voz já tocando a música informada (ou uma faixa livre).",
    permission: "useMusic",
  },
  {
    name: "chamar",
    aliases: ["summon", "mover-bot"],
    category: "Reprodução",
    usage: "/chamar",
    description: "Traz o bot da sessão ativa para o seu canal de voz atual mantendo a posição.",
    permission: "useMusic",
  },
  {
    name: "pular",
    aliases: ["skip", "s"],
    category: "Reprodução",
    usage: "/pular",
    description: "Pula a faixa (imediato para DJ, ou inicia votação).",
    permission: "useMusic",
  },
  {
    name: "votar-pular",
    aliases: ["voteskip", "vs"],
    category: "Reprodução",
    usage: "/votar-pular",
    description: "Registra seu voto para pular a faixa atual.",
    permission: "useMusic",
  },
  {
    name: "voltar",
    aliases: ["back", "prev"],
    category: "Reprodução",
    usage: "/voltar",
    description: "Volta para a faixa anterior.",
    permission: "useMusicControls",
  },
  {
    name: "ir",
    aliases: ["seek"],
    category: "Reprodução",
    usage: "/ir [segundos ou mm:ss]",
    description: "Salta para um ponto específico da faixa.",
    permission: "useMusicControls",
  },
  {
    name: "avancar",
    aliases: ["ff", "forward"],
    category: "Reprodução",
    usage: "/avancar [segundos]",
    description: "Avança a faixa em N segundos.",
    permission: "useMusicControls",
  },
  {
    name: "retroceder",
    aliases: ["rw", "rewind"],
    category: "Reprodução",
    usage: "/retroceder [segundos]",
    description: "Retrocede a faixa em N segundos.",
    permission: "useMusicControls",
  },
  {
    name: "agora",
    aliases: ["np", "nowplaying"],
    category: "Reprodução",
    usage: "/agora",
    description: "Mostra o cartão da faixa tocando agora.",
    permission: "useMusic",
  },
  {
    name: "reiniciar",
    aliases: ["replay"],
    category: "Reprodução",
    usage: "/reiniciar",
    description: "Volta a faixa atual para 00:00.",
    permission: "useMusicControls",
  },

  {
    name: "fila",
    aliases: ["queue", "q"],
    category: "Fila",
    usage: "/fila [--pagina N]",
    description: "Exibe a fila paginada da sessão.",
    permission: "useMusic",
  },
  {
    name: "remover",
    aliases: ["remove", "rm"],
    category: "Fila",
    usage: "/remover [posição]",
    description: "Remove uma faixa específica da fila.",
    permission: "useMusicControls",
  },
  {
    name: "mover",
    aliases: ["move", "mv"],
    category: "Fila",
    usage: "/mover [de] [para]",
    description: "Reordena uma faixa na fila.",
    permission: "useMusicControls",
  },
  {
    name: "limpar",
    aliases: ["clear"],
    category: "Fila",
    usage: "/limpar",
    description: "Limpa as próximas faixas da fila.",
    permission: "useMusicControls",
  },
  {
    name: "embaralhar",
    aliases: ["shuffle"],
    category: "Fila",
    usage: "/embaralhar",
    description: "Alterna reprodução aleatória.",
    permission: "useMusicControls",
  },
  {
    name: "inverter",
    aliases: ["reverse"],
    category: "Fila",
    usage: "/inverter",
    description: "Inverte a ordem das próximas faixas da fila.",
    permission: "useMusicControls",
  },
  {
    name: "repetir",
    aliases: ["repeat", "loop"],
    category: "Fila",
    usage: "/repetir [nada|faixa|fila]",
    description: "Define repetição de faixa ou fila.",
    permission: "useMusicControls",
  },
  {
    name: "remover-duplicadas",
    aliases: ["dedupe"],
    category: "Fila",
    usage: "/remover-duplicadas",
    description: "Remove faixas repetidas da fila.",
    permission: "useMusicControls",
  },
  {
    name: "pular-para",
    aliases: ["skipto", "jump"],
    category: "Fila",
    usage: "/pular-para [posição]",
    description: "Salta direto para a faixa na posição informada.",
    permission: "useMusicControls",
  },
  {
    name: "desfazer",
    aliases: ["undo"],
    category: "Fila",
    usage: "/desfazer",
    description: "Desfaz a última alteração feita na fila.",
    permission: "useMusicControls",
  },

  {
    name: "autoplay",
    aliases: ["ap"],
    category: "Autoplay",
    usage: "/autoplay [ligar|desligar]",
    description: "Toca automaticamente faixas dos seus favoritos ao fim da fila.",
    permission: "useMusicControls",
  },

  {
    name: "colecao",
    aliases: ["collection", "col"],
    category: "Coleções e favoritos",
    usage: "/colecao criar|listar|ver|adicionar|remover|tocar|compartilhar|importar [args]",
    description: "Gerencia suas coleções de referências de músicas.",
    permission: "useMusic",
  },
  {
    name: "favoritar",
    aliases: ["fav", "like"],
    category: "Coleções e favoritos",
    usage: "/favoritar",
    description: "Salva a faixa atual nos seus favoritos.",
    permission: "useMusic",
  },
  {
    name: "favoritos",
    aliases: ["favorites", "favs"],
    category: "Coleções e favoritos",
    usage: "/favoritos listar|tocar|remover",
    description: "Lista ou toca suas faixas favoritas.",
    permission: "useMusic",
  },

  {
    name: "adivinhar",
    aliases: ["guess"],
    category: "Adivinhe a música",
    usage: "/adivinhar [rodadas] [tempo] [gênero] | /adivinhar parar",
    description: "Inicia o jogo Adivinhe a música com faixas CC0 e pontuação por velocidade.",
    permission: "useMusic",
  },
  {
    name: "ranking-jogos",
    aliases: ["leaderboard", "rank"],
    category: "Adivinhe a música",
    usage: "/ranking-jogos",
    description: "Exibe o placar do jogo Adivinhe a música na comunidade.",
    permission: "useMusic",
  },

  {
    name: "volume",
    aliases: ["vol"],
    category: "Áudio",
    usage: "/volume [0-100]",
    description: "Ajusta seu volume local no modo Ouvir junto.",
    permission: "useMusic",
  },

  {
    name: "preferidas",
    aliases: ["preferred"],
    category: "Configuração",
    usage: "/preferidas [0 1 2 3]",
    description: "Define sua ordem de preferência de instâncias.",
    permission: "useMusic",
  },
  {
    name: "preferidas-comunidade",
    aliases: ["server-preferred"],
    category: "Configuração",
    usage: "/preferidas-comunidade [0 1 2 3]",
    description: "Define ordem padrão de instâncias da comunidade.",
    permission: "manageMusic",
  },
  {
    name: "prefixo",
    aliases: ["prefix"],
    category: "Configuração",
    usage: "/prefixo [novo]",
    description: "Altera o prefixo de comandos de música (padrão m!).",
    permission: "manageMusic",
  },
  {
    name: "instancias",
    aliases: ["instances"],
    category: "Configuração",
    usage: "/instancias",
    description: "Lista as instâncias instaladas (livres e em uso).",
    permission: "useMusic",
  },

  {
    name: "ajuda",
    aliases: ["help"],
    category: "Ajuda e status",
    usage: "/ajuda [comando|categoria]",
    description: "Mostra ajuda pesquisável e paginada por categoria.",
    permission: "useMusic",
  },
  {
    name: "faq",
    aliases: [],
    category: "Ajuda e status",
    usage: "/faq [busca]",
    description: "Respostas rápidas sobre Ouvir junto, prévia 30 s, DJ e instâncias.",
    permission: "useMusic",
  },
  {
    name: "status",
    aliases: ["ping"],
    category: "Ajuda e status",
    usage: "/status",
    description: "Mostra status do Ludra Música, sessões ativas e latência.",
    permission: "useMusic",
  },
  {
    name: "painel",
    aliases: ["dashboard"],
    category: "Ajuda e status",
    usage: "/painel",
    description: "Abre a página do Ludra Música e o painel da comunidade.",
    permission: "useMusic",
  },
];

const ALIAS_MAP = new Map<string, string>();
for (const def of MUSIC_COMMAND_CATALOG) {
  ALIAS_MAP.set(def.name, def.name);
  for (const a of def.aliases) ALIAS_MAP.set(a, def.name);
}

export function parseTimeToMs(raw: string): number | null {
  const s = raw.trim();
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) return (Number(m[1]) * 60 + Number(m[2])) * 1000;
  return null;
}

export function parseMusicCommandInput(raw: string, prefix = "m!"): ParsedMusicCommand | null {
  let text = raw.trim();
  if (!text) return null;

  let targetInstanceIndex: number | null = null;

  const mentionMatch = /^@Ludra\s+M[úu]sica(?:\s*\((\d)\))?\s+(.+)$/i.exec(text);
  if (mentionMatch) {
    targetInstanceIndex = mentionMatch[1] ? Number(mentionMatch[1]) : 0;
    text = mentionMatch[2].trim();
  } else if (text.startsWith("/")) {
    text = text.slice(1).trim();
  } else if (prefix && text.toLowerCase().startsWith(prefix.toLowerCase())) {
    text = text.slice(prefix.length).trim();
  } else {
    return null;
  }

  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const cmdRaw = tokens[0].toLowerCase();
  const canonical = ALIAS_MAP.get(cmdRaw);
  if (!canonical) return null;

  const flags: ParsedMusicCommand["flags"] = {
    agora: false,
    inserir: false,
    embaralhar: false,
    inverter: false,
    selecionar: false,
    unico: false,
    remover: false,
    buscar: false,
    ordem: false,
    inicio: null,
    fim: null,
    pagina: null,
  };

  const args: string[] = [];
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    const low = tok.toLowerCase();
    if (low === "--agora" || low === "--now") flags.agora = true;
    else if (low === "--inserir" || low === "--insert") flags.inserir = true;
    else if (low === "--embaralhar" || low === "--shuffle") flags.embaralhar = true;
    else if (low === "--inverter" || low === "--reverse") flags.inverter = true;
    else if (low === "--selecionar" || low === "--select") flags.selecionar = true;
    else if (low === "--unico" || low === "--single") flags.unico = true;
    else if (low === "--remover" || low === "--remove") flags.remover = true;
    else if (low === "--buscar" || low === "--search") flags.buscar = true;
    else if (low === "--ordem" || low === "--order") flags.ordem = true;
    else if ((low === "--inicio" || low === "--start") && tokens[i + 1]) {
      flags.inicio = Number.parseInt(tokens[++i], 10) || null;
    } else if ((low === "--fim" || low === "--end") && tokens[i + 1]) {
      flags.fim = Number.parseInt(tokens[++i], 10) || null;
    } else if ((low === "--pagina" || low === "--page") && tokens[i + 1]) {
      flags.pagina = Number.parseInt(tokens[++i], 10) || null;
    } else {
      args.push(tok);
    }
  }

  return {
    command: canonical,
    args,
    rawArgText: args.join(" "),
    targetInstanceIndex,
    flags,
  };
}
