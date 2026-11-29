<script lang="ts">
  import { getGame } from "@/services/activity-providers";

  let {
    gameId = "",
    src = "",
    name = "",
    size = 40,
    radius = 6,
    decorative = false,
    isCustom = false,
  }: {
    gameId?: string;
    src?: string;
    name?: string;
    size?: number;
    radius?: number;
    decorative?: boolean;
    isCustom?: boolean;
  } = $props();

  const catalogGame = $derived((gameId ? getGame(gameId) : undefined) ?? (name ? getGame(name) : undefined));
  const displayName = $derived(name || catalogGame?.name || gameId || "Jogo");
  const accentColor = $derived(catalogGame?.accent ?? "#8b5cf6");

  const monogram = $derived.by(() => {
    if (catalogGame?.monogram) return catalogGame.monogram;
    const words = displayName.trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return displayName.trim().slice(0, 2).toUpperCase() || "?";
  });

  const primaryImgSrc = $derived(src || catalogGame?.iconUrl || "");
  const isCoverArt = $derived(
    Boolean(primaryImgSrc) && (primaryImgSrc.includes("cover=1") || primaryImgSrc.includes("#cover")),
  );

  let failedKey = $state<string | null>(null);
  let loadedKey = $state<string | null>(null);

  const sourceKey = $derived(primaryImgSrc ? `img:${primaryImgSrc}` : "");
  const showImage = $derived(Boolean(sourceKey) && failedKey !== sourceKey);
  const isLoaded = $derived(loadedKey === sourceKey);
  const showGenericPad = $derived(isCustom && !catalogGame && !primaryImgSrc);

  const monoFontSize = $derived.by(() => {
    const len = monogram.length;
    const base = Math.round(size * (len >= 3 ? 0.34 : len === 2 ? 0.42 : 0.5));
    return Math.max(8, Math.min(20, base));
  });

  function handleLoad() {
    loadedKey = sourceKey;
  }

  function handleError() {
    if (failedKey === sourceKey) return;
    failedKey = sourceKey;
    if (import.meta.env.DEV) {
      console.warn(`[GameIcon] Falha ao carregar ícone de "${displayName}" (${sourceKey}). Usando monograma.`);
    }
  }
</script>

{#if showImage}
  <span
    class="game-icon game-icon--frame"
    class:game-icon--loading={!isLoaded}
    style:width="{size}px"
    style:height="{size}px"
    style:border-radius="{radius}px"
    aria-hidden={decorative ? "true" : undefined}
  >
    <img
      class="game-icon__img"
      class:game-icon__img--cover={isCoverArt}
      src={primaryImgSrc}
      alt={decorative ? "" : displayName}
      width={size}
      height={size}
      loading="eager"
      decoding="async"
      draggable="false"
      onload={handleLoad}
      onerror={handleError}
    />
  </span>
{:else if showGenericPad}
  <span
    class="game-icon game-icon--custom"
    role={decorative ? undefined : "img"}
    aria-label={decorative ? undefined : displayName}
    aria-hidden={decorative ? "true" : undefined}
    title={decorative ? undefined : displayName}
    style:width="{size}px"
    style:height="{size}px"
    style:border-radius="{radius}px"
  >
    <svg
      class="game-icon__pad"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <line x1="6" y1="11" x2="10" y2="11" />
      <line x1="8" y1="9" x2="8" y2="13" />
      <line x1="15" y1="12" x2="15.01" y2="12" />
      <line x1="18" y1="10" x2="18.01" y2="10" />
      <path
        d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"
      />
    </svg>
  </span>
{:else}
  <span
    class="game-icon game-icon--monogram"
    role={decorative ? undefined : "img"}
    aria-label={decorative ? undefined : displayName}
    aria-hidden={decorative ? "true" : undefined}
    title={decorative ? undefined : displayName}
    style:--gi-accent={accentColor}
    style:width="{size}px"
    style:height="{size}px"
    style:border-radius="{radius}px"
    style:font-size="{monoFontSize}px"
  >
    {monogram}
  </span>
{/if}

<style>
  .game-icon {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    vertical-align: middle;
    user-select: none;
  }

  .game-icon--frame {
    position: relative;
    background: transparent;
  }

  .game-icon--loading {
    background: var(--d-surface-2, #1a1a24);
  }

  .game-icon__img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: contain;
  }

  .game-icon__img--cover {
    object-fit: cover;
    object-position: center 22%;
  }

  .game-icon--monogram {
    background: color-mix(in srgb, var(--gi-accent, #8b5cf6) 20%, #111118);
    border: 1px solid var(--gi-accent, #8b5cf6);
    color: #f3f3f6;
    font-family: var(--d-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1;
  }

  .game-icon--custom {
    background: var(--d-surface-2, #181822);
    border: 1px solid var(--d-border-strong, rgba(255, 255, 255, 0.14));
    color: var(--d-text-muted, #9a9aa6);
  }

  .game-icon__pad {
    width: 62%;
    height: 62%;
  }
</style>
