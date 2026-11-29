<script lang="ts">
  import TrackCover from "@/components/ludra-music/track-cover.svelte";
  import type { Conversation } from "@/protocol/ludra/v1/models_pb";
  import {
    buildMusicInstanceEmblemSvg,
    groupCallService,
    prefetchMusicLink,
    preloadSpotifyIframeApi,
    preloadYouTubeIframeApi,
    primeBrowserAudio,
    type MusicRepeatMode,
  } from "@/services/ludra-music";
  import { chat } from "@/stores/chat.svelte";
  import { ludraMusicStore } from "@/stores/ludra-music.svelte";

  let {
    mode = "group",
    group = null,
    compact = false,
    onclose = undefined,
  }: {
    mode?: "group";
    group?: Conversation | null;
    compact?: boolean;
    onclose?: () => void;
  } = $props();

  let linkInput = $state("");
  let submitting = $state(false);
  let feedback = $state<{ kind: "err" | "voice"; text: string } | null>(null);
  let pendingLink = $state("");
  let pendingPlayNext = $state(false);
  let botTick = $state(0);

  $effect(() => {
    return groupCallService.subscribe(() => {
      botTick += 1;
    });
  });

  const userId = $derived(chat.user?.id ?? "local-preview");

  $effect(() => {
    preloadYouTubeIframeApi();
    preloadSpotifyIframeApi();
    if (mode === "group" && group) {
      ludraMusicStore.ensureGroupInstalled(group.id, group.name, userId);
    }
  });

  $effect(() => {
    const raw = linkInput.trim();
    if (/^(https?:\/\/|spotify:)/i.test(raw)) {
      prefetchMusicLink(raw);
    }
  });

  const session = $derived.by(() => {
    if (mode === "group" && group) {
      return ludraMusicStore.getGroupSession(group.id);
    }
    return null;
  });

  const currentTrack = $derived(session ? (session.queue[session.currentIndex] ?? null) : null);
  const isPaused = $derived(session ? session.pausedAtMs !== null : false);
  const inVoice = $derived.by(() => {
    void botTick;
    if (mode === "group" && group) {
      return groupCallService.isUserInGroupCall(group.id);
    }
    return false;
  });

  const activeVoiceLabel = $derived.by(() => {
    if (mode === "group" && group) {
      return `chamada de ${group.name}`;
    }
    return "chamada";
  });

  const statusText = $derived.by(() => {
    if (currentTrack && session) {
      return isPaused ? `Pausado em ${activeVoiceLabel}` : `Tocando em ${activeVoiceLabel}`;
    }
    if (session) {
      return `Na call (${activeVoiceLabel}) · ocioso`;
    }
    return "Cole o link de uma música abaixo para tocar";
  });

  const repeatLabel: Record<MusicRepeatMode, string> = {
    nada: "Repetir: desligado",
    faixa: "Repetir: faixa atual",
    fila: "Repetir: fila toda",
  };

  function cycleRepeat() {
    if (!session) return;
    const order: MusicRepeatMode[] = ["nada", "faixa", "fila"];
    const next = order[(order.indexOf(session.repeat) + 1) % order.length];
    ludraMusicStore.setRepeatSession(session.id, next);
  }

  async function submitLink(rawOverride?: string, opts?: { playNext?: boolean; autoJoinCall?: boolean }) {
    const raw = (rawOverride ?? linkInput).trim();
    if (!raw || submitting) return;
    primeBrowserAudio();
    ludraMusicStore.unlockListening();
    submitting = true;
    feedback = null;

    try {
      if (mode === "group" && group) {
        const res = await ludraMusicStore.playLinkInGroup({
          groupId: group.id,
          groupName: group.name,
          userId,
          rawLink: raw,
          autoJoinCall: opts?.autoJoinCall,
          playNext: opts?.playNext,
        });
        if (!res.ok) {
          if (res.needsCall) {
            pendingLink = raw;
            pendingPlayNext = Boolean(opts?.playNext);
            feedback = { kind: "voice", text: res.error || "Entre na chamada do grupo para tocar." };
          } else {
            feedback = { kind: "err", text: res.error || "Não foi possível carregar este link." };
          }
          return;
        }
        linkInput = "";
        pendingLink = "";
        feedback = null;
      }
    } finally {
      submitting = false;
    }
  }

  function handleFormSubmit(event: SubmitEvent) {
    event.preventDefault();
    void submitLink();
  }
</script>

<section class="mc" class:mc--compact={compact} aria-label="Ludra Música">
  <header class="mc__head">
    <img class="mc__av" src={buildMusicInstanceEmblemSvg(0)} alt="" width="36" height="36" />
    <div class="mc__head-info">
      <div class="mc__title-row">
        <h2 class="mc__title">Ludra Música</h2>
        <span class="mc__tag">BOT</span>
        {#if currentTrack && !isPaused}
          <span class="mc__live">TOCANDO</span>
        {/if}
      </div>
      <p class="mc__sub">{statusText}</p>
    </div>
    {#if onclose}
      <button type="button" class="mc__close" aria-label="Fechar Ludra Música" onclick={onclose}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    {/if}
  </header>

  <div class="mc__body">
    <form class="mc__link-box" onsubmit={handleFormSubmit}>
      <label class="mc__label" for="ludra-music-link-input">LINK DA MÚSICA</label>
      <div class="mc__input-row">
        <span class="mc__link-icon" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
        </span>
        <input
          id="ludra-music-link-input"
          class="mc__input"
          type="text"
          inputmode="url"
          autocomplete="off"
          spellcheck="false"
          placeholder="Cole o link da música do YouTube..."
          bind:value={linkInput}
          disabled={submitting}
          data-testid="music-corner-link-input"
          onpaste={(e) => {
            const pasted = e.clipboardData?.getData("text")?.trim();
            if (pasted && /^(https?:\/\/|spotify:)/i.test(pasted)) {
              prefetchMusicLink(pasted);
            }
          }}
        />
        {#if linkInput}
          <button type="button" class="mc__clear" aria-label="Limpar link" onclick={() => (linkInput = "")}>×</button>
        {/if}
      </div>

      <div class="mc__submit-row">
        <button
          type="submit"
          class="mc__primary"
          disabled={!linkInput.trim() || submitting}
          data-testid="music-corner-play-btn"
        >
          {submitting ? "Carregando…" : currentTrack ? "Adicionar e tocar" : "Tocar música"}
        </button>
        {#if currentTrack}
          <button
            type="button"
            class="mc__ghost"
            disabled={!linkInput.trim() || submitting}
            onclick={() => void submitLink(undefined, { playNext: true })}
          >
            Tocar a seguir
          </button>
        {/if}
      </div>

      {#if feedback}
        <div
          class="mc__feedback"
          class:mc__feedback--err={feedback.kind === "err"}
          class:mc__feedback--voice={feedback.kind === "voice"}
          role="status"
        >
          <p>{feedback.text}</p>
          {#if feedback.kind === "voice" && pendingLink}
            <div class="mc__voice-picks">
              {#if mode === "group"}
                <button
                  type="button"
                  class="mc__primary mc__primary--sm"
                  onclick={() =>
                    void submitLink(pendingLink, {
                      playNext: pendingPlayNext,
                      autoJoinCall: true,
                    })}
                >
                  Entrar na chamada e tocar
                </button>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </form>

    {#if !inVoice && !currentTrack}
      <div class="mc__hint-bar">
        {#if mode === "group" && group}
          <span>Entre na chamada do grupo para ouvir música junto com o pessoal.</span>
          <button
            type="button"
            class="mc__ghost mc__ghost--sm"
            onclick={() => {
              if (group) void groupCallService.startOrJoinGroupCall(group.id, userId);
            }}
          >
            Entrar na chamada
          </button>
        {/if}
      </div>
    {/if}

    {#if session && currentTrack}
      <section class="mc__now" aria-label="Tocando agora">
        <span class="mc__label">TOCANDO AGORA</span>
        <div class="mc__now-row">
          <TrackCover trackRef={currentTrack} size={64} rounded={6} />
          <div class="mc__now-meta">
            <strong class="mc__now-title">{currentTrack.title}</strong>
            <span class="mc__now-artist">{currentTrack.artist}</span>
            <span class="mc__now-src">
              {currentTrack.providerLabel} · pedido por {currentTrack.requestedByName}
            </span>
          </div>
        </div>

        <div class="mc__controls">
          <button
            type="button"
            class="mc__ctrl"
            aria-label="Faixa anterior"
            data-tooltip="Anterior"
            onclick={() => ludraMusicStore.previousSession(session.id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
              <polygon points="19 20 9 12 19 4 19 20" />
              <line x1="5" y1="19" x2="5" y2="5" />
            </svg>
          </button>
          <button
            type="button"
            class="mc__ctrl mc__ctrl--play"
            aria-label={isPaused ? "Continuar" : "Pausar"}
            data-tooltip={isPaused ? "Continuar" : "Pausar"}
            onclick={() => ludraMusicStore.togglePauseSession(session.id)}
          >
            {#if isPaused}
              <svg viewBox="0 0 24 24" fill="currentColor">
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
            {:else}
              <svg viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            {/if}
          </button>
          <button
            type="button"
            class="mc__ctrl"
            aria-label="Pular faixa"
            data-tooltip="Pular"
            onclick={() => ludraMusicStore.skipSession(session.id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
              <polygon points="5 4 15 12 5 20 5 4" />
              <line x1="19" y1="5" x2="19" y2="19" />
            </svg>
          </button>
          <button
            type="button"
            class="mc__ctrl"
            class:mc__ctrl--on={session.repeat !== "nada"}
            data-testid="music-repeat-btn"
            data-repeat={session.repeat}
            aria-label={repeatLabel[session.repeat]}
            aria-pressed={session.repeat !== "nada"}
            data-tooltip={repeatLabel[session.repeat]}
            onclick={cycleRepeat}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
              <polyline points="17 1 21 5 17 9" />
              <path d="M3 11V9a4 4 0 0 1 4-4h14" />
              <polyline points="7 23 3 19 7 15" />
              <path d="M21 13v2a4 4 0 0 1-4 4H3" />
            </svg>
            {#if session.repeat === "faixa"}
              <span class="mc__ctrl-badge" aria-hidden="true">1</span>
            {/if}
          </button>
          <button
            type="button"
            class="mc__ctrl"
            class:mc__ctrl--on={session.shuffle}
            data-testid="music-shuffle-btn"
            data-shuffle={session.shuffle ? "true" : "false"}
            aria-label={session.shuffle ? "Embaralhar: ligado" : "Embaralhar: desligado"}
            aria-pressed={session.shuffle}
            data-tooltip={session.shuffle ? "Embaralhar: ligado" : "Embaralhar: desligado"}
            onclick={() => ludraMusicStore.toggleShuffleSession(session.id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
              <polyline points="16 3 21 3 21 8" />
              <line x1="4" y1="20" x2="21" y2="3" />
              <polyline points="21 16 21 21 16 21" />
              <line x1="15" y1="15" x2="21" y2="21" />
              <line x1="4" y1="4" x2="9" y2="9" />
            </svg>
          </button>
          <button
            type="button"
            class="mc__ctrl mc__ctrl--danger"
            aria-label="Sair da chamada"
            data-tooltip="Parar e sair da chamada"
            onclick={() => ludraMusicStore.endSession(session.id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
        </div>
      </section>

      <section class="mc__queue" aria-label="Fila de reprodução">
        <div class="mc__queue-head">
          <span class="mc__label">
            FILA — {session.queue.length}{session.shuffle ? " · ALEATÓRIO" : ""}{session.repeat === "faixa"
              ? " · REPETIR FAIXA"
              : session.repeat === "fila"
                ? " · REPETIR FILA"
                : ""}
          </span>
          {#if session.queue.length > 1}
            <button type="button" class="mc__text-btn" onclick={() => ludraMusicStore.clearUpcomingQueue(session.id)}>
              Limpar próximas
            </button>
          {/if}
        </div>
        <ul class="mc__qlist">
          {#each session.queue as item, idx (item.queueItemId)}
            {@const isCurrent = idx === session.currentIndex}
            <li class="mc__qitem" class:mc__qitem--on={isCurrent}>
              <TrackCover trackRef={item} size={32} rounded={4} decorative />
              <div class="mc__qmeta">
                <strong>{item.title}</strong>
                <span>{item.artist} · {item.providerLabel}</span>
              </div>
              {#if isCurrent}
                <span class="mc__qtag">AGORA</span>
              {:else}
                <div class="mc__qacts">
                  <button
                    type="button"
                    class="mc__qbtn"
                    aria-label={`Tocar ${item.title} agora`}
                    data-tooltip="Tocar agora"
                    onclick={() => ludraMusicStore.jumpToQueueItem(session.id, idx)}
                  >
                    ▶
                  </button>
                  <button
                    type="button"
                    class="mc__qbtn"
                    aria-label={`Remover ${item.title}`}
                    data-tooltip="Remover"
                    onclick={() => ludraMusicStore.removeQueueItem(session.id, idx)}
                  >
                    ×
                  </button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {:else}
      <div class="mc__empty">
        <p>
          Este canto é exclusivo para música: basta colar o link acima que o <strong>Ludra Música</strong> entra na chamada
          automaticamente e toca para todos.
        </p>
        <p class="mc__empty-note">
          Se você sair da chamada, o som para para você; o bot termina a faixa e sai sozinho após 3 min de inatividade.
        </p>
        <div class="mc__presets">
          <button
            type="button"
            class="mc__ghost mc__ghost--sm"
            disabled={submitting}
            onclick={() => void submitLink("radio:lofi", { autoJoinCall: mode === "group" })}
          >
            Testar com Rádio Lo-Fi
          </button>
          <button
            type="button"
            class="mc__ghost mc__ghost--sm"
            disabled={submitting}
            onclick={() => void submitLink("test:lofi-1", { autoJoinCall: mode === "group" })}
          >
            Testar faixa CC0
          </button>
        </div>
      </div>
    {/if}
  </div>
</section>

<style>
  .mc {
    min-width: 0;
    min-height: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    background: var(--background-color, #121212);
    color: var(--muted-color, #f0f1f7);
  }

  .mc--compact {
    width: 320px;
    flex: none;
    border-left: 1px solid var(--border-color, rgba(255, 255, 255, 0.08));
  }

  .mc__head {
    padding: 12px 16px;
    border-bottom: 1px solid var(--border-color, rgba(255, 255, 255, 0.08));
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
  }

  .mc__av {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    object-fit: cover;
    flex: none;
  }

  .mc__head-info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .mc__title-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .mc__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .mc__tag {
    padding: 1px 5px;
    border-radius: 3px;
    background: rgba(199, 125, 255, 0.16);
    color: var(--brand-color, #c77dff);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 9px;
    font-weight: 700;
  }

  .mc__live {
    padding: 1px 5px;
    border-radius: 3px;
    background: rgba(28, 151, 73, 0.2);
    color: #4ade80;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 9px;
    font-weight: 700;
  }

  .mc__sub {
    margin: 0;
    font-size: var(--small-font-size, 12px);
    color: var(--subtle-color, #8e919b);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mc__close {
    width: 30px;
    height: 30px;
    padding: 7px;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
  }

  .mc__close:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .mc__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    max-width: 760px;
    width: 100%;
    margin: 0 auto;
  }

  .mc--compact .mc__body {
    max-width: none;
    margin: 0;
    padding: 12px;
  }

  .mc__link-box {
    padding: 14px;
    border-radius: 8px;
    background: var(--dark-background-color, #0d0d0d);
    border: 1px solid var(--border-color, rgba(255, 255, 255, 0.08));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .mc__label {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--subtle-color, #8e919b);
  }

  .mc__input-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    height: 40px;
    border-radius: 6px;
    background: var(--background-color, #121212);
    border: 1px solid var(--border-color, rgba(255, 255, 255, 0.12));
  }

  .mc__input-row:focus-within {
    border-color: var(--brand-color, #c77dff);
  }

  .mc__link-icon {
    width: 16px;
    height: 16px;
    color: var(--subtle-color);
    flex: none;
    display: grid;
    place-items: center;
  }

  .mc__input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--hint-font-size, 13px);
  }

  .mc__clear {
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    font-size: 16px;
    padding: 2px 4px;
  }

  .mc__clear:hover {
    color: var(--muted-color);
  }

  .mc__submit-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: nowrap;
  }

  .mc__submit-row .mc__primary,
  .mc__submit-row .mc__ghost {
    white-space: nowrap;
  }

  .mc--compact .mc__submit-row .mc__primary,
  .mc--compact .mc__submit-row .mc__ghost {
    flex: 1 1 0;
    min-width: 0;
    padding: 0 10px;
    font-size: 12.5px;
    text-align: center;
  }

  .mc__primary {
    height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: 6px;
    background: var(--brand-color, #c77dff);
    color: var(--dark-background-color, #0d0d0d);
    font-size: var(--hint-font-size, 13px);
    font-weight: 700;
  }

  .mc__primary--sm {
    height: 30px;
    padding: 0 10px;
    font-size: var(--small-font-size, 12px);
  }

  .mc__primary:disabled {
    opacity: 0.45;
  }

  .mc__ghost {
    height: 36px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid var(--border-color, rgba(255, 255, 255, 0.12));
    background: var(--surface-color, rgba(255, 255, 255, 0.04));
    color: var(--muted-color);
    font-size: var(--hint-font-size, 13px);
    font-weight: 600;
  }

  .mc__ghost--sm {
    height: 30px;
    padding: 0 10px;
    font-size: var(--small-font-size, 12px);
  }

  .mc__ghost:hover:not(:disabled) {
    background: var(--active-color);
  }

  .mc__feedback {
    padding: 9px 11px;
    border-radius: 6px;
    border: 1px solid var(--border-color);
    font-size: var(--small-font-size, 12px);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mc__feedback p {
    margin: 0;
  }

  .mc__feedback--err {
    border-color: rgba(225, 29, 72, 0.45);
    background: rgba(225, 29, 72, 0.12);
    color: #fecdd3;
  }

  .mc__feedback--voice {
    border-color: rgba(199, 125, 255, 0.4);
    background: rgba(199, 125, 255, 0.1);
    color: var(--muted-color);
  }

  .mc__voice-picks {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .mc__hint-bar {
    padding: 10px 12px;
    border-radius: 6px;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    font-size: var(--small-font-size, 12px);
    color: var(--subtle-color);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mc__now {
    padding: 14px;
    border-radius: 8px;
    background: var(--dark-background-color, #0d0d0d);
    border: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .mc__now-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .mc__now-meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .mc__now-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--muted-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mc__now-artist {
    font-size: var(--small-font-size, 12px);
    color: var(--body-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mc__now-src {
    font-size: var(--tiny-font-size, 11px);
    color: var(--subtle-color);
  }

  .mc__controls {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .mc__ctrl {
    position: relative;
    width: 34px;
    height: 34px;
    padding: 8px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    border: 1px solid var(--border-color);
    background: var(--surface-color);
    color: var(--muted-color);
  }

  .mc__ctrl-badge {
    position: absolute;
    right: 2px;
    bottom: 2px;
    min-width: 12px;
    height: 12px;
    padding: 0 2px;
    border-radius: 3px;
    background: var(--brand-color, #c77dff);
    color: var(--dark-background-color, #0d0d0d);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 8.5px;
    font-weight: 800;
    line-height: 12px;
    text-align: center;
    pointer-events: none;
  }

  .mc__ctrl:hover {
    background: var(--active-color);
  }

  .mc__ctrl--play {
    background: var(--brand-color, #c77dff);
    border-color: var(--brand-color, #c77dff);
    color: var(--dark-background-color, #0d0d0d);
  }

  .mc__ctrl--play:hover {
    opacity: 0.9;
    background: var(--brand-color, #c77dff);
  }

  .mc__ctrl--on {
    border-color: var(--brand-color, #c77dff);
    color: var(--brand-color, #c77dff);
  }

  .mc__ctrl--danger {
    margin-left: auto;
    color: #f6746b;
  }

  .mc__ctrl--danger:hover {
    background: rgba(246, 116, 107, 0.14);
  }

  .mc__queue {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mc__queue-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .mc__text-btn {
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--tiny-font-size, 11px);
    font-weight: 600;
  }

  .mc__text-btn:hover {
    color: var(--muted-color);
  }

  .mc__qlist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .mc__qitem {
    padding: 6px 8px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: var(--surface-color);
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .mc__qitem--on {
    border-color: rgba(199, 125, 255, 0.4);
    background: rgba(199, 125, 255, 0.08);
  }

  .mc__qmeta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .mc__qmeta strong {
    font-size: var(--small-font-size, 12px);
    color: var(--muted-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mc__qmeta span {
    font-size: var(--tiny-font-size, 11px);
    color: var(--subtle-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mc__qtag {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 9px;
    font-weight: 700;
    color: var(--brand-color, #c77dff);
  }

  .mc__qacts {
    display: flex;
    gap: 4px;
  }

  .mc__qbtn {
    width: 24px;
    height: 24px;
    border: 1px solid var(--border-color);
    border-radius: 4px;
    background: transparent;
    color: var(--subtle-color);
    font-size: 11px;
    display: grid;
    place-items: center;
  }

  .mc__qbtn:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .mc__empty {
    padding: 16px;
    border-radius: 8px;
    background: var(--surface-color);
    border: 1px dashed var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mc__empty p {
    margin: 0;
    font-size: var(--small-font-size, 12px);
    color: var(--body-color);
    line-height: 1.5;
  }

  .mc__empty-note {
    color: var(--subtle-color) !important;
  }

  .mc__presets {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 4px;
  }
</style>
