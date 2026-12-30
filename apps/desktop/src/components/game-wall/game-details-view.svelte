<script lang="ts" module>
  import type { GameDetails } from "@/protocol/ludra/v1/models_pb";

  const detailsCache = new Map<string, GameDetails>();
</script>

<script lang="ts">
  import Button from "@/components/button/button.svelte";
  import SteamMark from "@/components/steam-mark/steam-mark.svelte";
  import { openExternal } from "@/helpers/external";
  import { localeTag, t } from "@/i18n";
  import type { GameLink, GameReviewSummary } from "@/protocol/ludra/v1/models_pb";
  import { gameArtUrl, gameMediaUrl } from "@/services/server";
  import { chat } from "@/stores/chat.svelte";
  import { preferences } from "@/stores/preferences.svelte";
  import GameLinkIcon from "./game-link-icon.svelte";
  import GamePlatformIcon from "./game-platform-icon.svelte";
  import GameTrailerPlayer from "./game-trailer-player.svelte";

  const visibleThumbs = 4;

  type MediaItem =
    { key: string; kind: "trailer"; index: number; name: string } | { key: string; kind: "shot"; index: number };

  let {
    game,
    onselect,
  }: {
    game: { id: string; name: string };
    onselect: (next: { id: string; name: string }) => void;
  } = $props();

  let details = $state<GameDetails | null>(null);
  let loading = $state(true);
  let failed = $state(false);
  let activeMedia = $state(0);
  let thumbOffset = $state(0);
  let expanded = $state(false);
  let descEl = $state<HTMLParagraphElement | null>(null);
  let descOverflows = $state(false);
  let heroFailed = $state(false);
  let failedMedia = $state<Record<string, boolean>>({});
  let retryNonce = $state(0);

  let loadSeq = 0;

  const displayName = $derived(details?.name || game.name);
  const storeUrl = $derived(details?.storeUrl || `https://store.steampowered.com/app/${game.id}/`);
  const hasHero = $derived((details?.hasHero ?? false) && !heroFailed);

  const mediaItems = $derived.by((): MediaItem[] => {
    if (!details) {
      return [];
    }
    const items: MediaItem[] = details.trailers.map((tr, index) => ({
      key: `trailer:${index}`,
      kind: "trailer",
      index,
      name: tr.name,
    }));
    for (let index = 0; index < details.screenshotCount; index += 1) {
      items.push({ key: `shot:${index}`, kind: "shot", index });
    }
    return items;
  });
  const mediaCount = $derived(mediaItems.length);
  const currentMedia = $derived(mediaItems[activeMedia] ?? null);

  const aboutParagraphs = $derived(
    (details?.about ?? "")
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean),
  );
  const hasRichAbout = $derived(
    aboutParagraphs.length > 0 && (details?.about.length ?? 0) > (details?.description.length ?? 0) + 30,
  );
  const summaryText = $derived(details?.description || aboutParagraphs[0] || "");
  const canExpand = $derived(hasRichAbout || descOverflows);

  const detailLinks = $derived.by(() => {
    if (details && details.links.length > 0) {
      return details.links;
    }
    const fallback: Pick<GameLink, "kind" | "url">[] = [];
    if (details?.website) {
      fallback.push({ kind: "website", url: details.website });
    }
    fallback.push({ kind: "steam", url: storeUrl });
    return fallback;
  });

  const hasPlatforms = $derived(
    !!details &&
      (details.windows ||
        details.mac ||
        details.linux ||
        details.xbox ||
        details.playstation ||
        details.nintendoSwitch),
  );

  const visibleThumbIndices = $derived.by(() => {
    const count = Math.min(visibleThumbs, mediaCount);
    const maxStart = Math.max(0, mediaCount - visibleThumbs);
    const start = Math.min(thumbOffset, maxStart);
    return Array.from({ length: count }, (_, idx) => start + idx);
  });

  const hasReviews = $derived(
    !!details && (!!details.reviewsAll || !!details.reviewsLanguage || details.metacriticScore > 0),
  );

  const hasDetailsCard = $derived(
    !!details &&
      (details.genres.length > 0 ||
        details.publishers.length > 0 ||
        details.developers.length > 0 ||
        !!details.releaseDate ||
        hasPlatforms ||
        detailLinks.length > 0),
  );

  const reviewLanguageLabel = $derived(
    details?.reviewLanguage === "pt" ? t("profile.gameOverviewReviewsPt") : t("profile.gameOverviewReviewsEn"),
  );

  $effect(() => {
    const id = game.id;
    const lang = preferences.values.language;
    void retryNonce;

    activeMedia = 0;
    thumbOffset = 0;
    expanded = false;
    descOverflows = false;
    heroFailed = false;
    failedMedia = {};

    const cacheKey = `${id}:${lang}`;
    const cached = detailsCache.get(cacheKey);
    if (cached) {
      details = cached;
      loading = false;
      failed = false;
      return;
    }

    const seq = ++loadSeq;
    details = null;
    loading = true;
    failed = false;

    void chat
      .gameDetails(id, lang)
      .then((result) => {
        if (seq !== loadSeq) {
          return;
        }
        detailsCache.set(cacheKey, result);
        details = result;
        loading = false;
      })
      .catch(() => {
        if (seq !== loadSeq) {
          return;
        }
        loading = false;
        failed = true;
      });
  });

  $effect(() => {
    const el = descEl;
    void summaryText;
    if (!el || expanded) {
      return;
    }
    const measure = () => {
      descOverflows = el.scrollHeight > el.clientHeight + 2;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });

  function formatNumber(value: number): string {
    return new Intl.NumberFormat(localeTag()).format(value);
  }

  function reviewTone(summary: GameReviewSummary): "positive" | "mixed" | "negative" {
    if (summary.score >= 6 || summary.percentPositive >= 70) {
      return "positive";
    }
    if (summary.score === 5 || summary.percentPositive >= 40) {
      return "mixed";
    }
    return "negative";
  }

  function metacriticTone(score: number): "positive" | "mixed" | "negative" {
    if (score >= 75) {
      return "positive";
    }
    if (score >= 50) {
      return "mixed";
    }
    return "negative";
  }

  function linkLabel(kind: string): string {
    switch (kind) {
      case "steam":
        return t("profile.gameOverviewOpenSteam");
      case "website":
        return t("profile.gameOverviewWebsite");
      case "facebook":
        return "Facebook";
      case "x":
        return "X";
      case "instagram":
        return "Instagram";
      case "youtube":
        return "YouTube";
      case "reddit":
        return "Reddit";
      case "twitch":
        return "Twitch";
      case "discord":
        return "Discord";
      case "tiktok":
        return "TikTok";
      default:
        return t("profile.gameOverviewWebsite");
    }
  }

  function selectMedia(index: number) {
    if (mediaCount <= 0) {
      return;
    }
    const next = ((index % mediaCount) + mediaCount) % mediaCount;
    activeMedia = next;
    if (next < thumbOffset) {
      thumbOffset = next;
    } else if (next >= thumbOffset + visibleThumbs) {
      thumbOffset = Math.max(0, next - visibleThumbs + 1);
    }
  }

  function stepThumbs(delta: number) {
    const maxStart = Math.max(0, mediaCount - visibleThumbs);
    thumbOffset = Math.min(maxStart, Math.max(0, thumbOffset + delta));
  }

  function markMediaFailed(key: string) {
    failedMedia = { ...failedMedia, [key]: true };
  }

  function retry() {
    detailsCache.delete(`${game.id}:${preferences.values.language}`);
    retryNonce += 1;
  }
</script>

<div class="game-overview">
  <section class="game-overview__hero">
    {#if hasHero}
      <img
        class="game-overview__hero-bg"
        src={`${gameMediaUrl(game.id, "hero", 0)}?q=2`}
        alt=""
        aria-hidden="true"
        draggable="false"
        onerror={() => (heroFailed = true)}
      />
    {/if}
    <div class="game-overview__hero-scrim" aria-hidden="true"></div>
    <div class="game-overview__hero-inner">
      <div class="game-overview__cover">
        <img src={gameArtUrl(game.id, "default")} alt="" draggable="false" />
      </div>
      <div class="game-overview__heading">
        {#if details && details.currentPlayers > 0}
          <span class="game-overview__live">
            <span class="game-overview__live-dot" aria-hidden="true"></span>
            <span>{t("profile.gameOverviewPlayersNow", { count: formatNumber(details.currentPlayers) })}</span>
          </span>
        {/if}
        <h3 class="game-overview__title">{displayName}</h3>
        {#if details && details.genres.length > 0}
          <p class="game-overview__genres">{details.genres.join(", ")}</p>
        {/if}
      </div>
    </div>
  </section>

  {#if loading}
    <div class="game-overview__grid" aria-busy="true" aria-label={t("profile.gameOverviewLoading")}>
      <div class="game-overview__main">
        <div class="game-overview__skeleton game-overview__skeleton--stage"></div>
        <div class="game-overview__thumbs">
          {#each [0, 1, 2, 3] as idx (idx)}
            <div class="game-overview__skeleton game-overview__skeleton--thumb"></div>
          {/each}
        </div>
        <div class="game-overview__skeleton-lines">
          <div class="game-overview__skeleton game-overview__skeleton--line"></div>
          <div class="game-overview__skeleton game-overview__skeleton--line"></div>
          <div class="game-overview__skeleton game-overview__skeleton--line-short"></div>
        </div>
      </div>
      <div class="game-overview__side">
        <div class="game-overview__skeleton game-overview__skeleton--cta"></div>
        <div class="game-overview__skeleton game-overview__skeleton--card"></div>
        <div class="game-overview__skeleton game-overview__skeleton--card-tall"></div>
      </div>
    </div>
  {:else if failed || !details}
    <div class="game-overview__error">
      <p class="game-overview__error-text">{t("profile.gameOverviewFailed")}</p>
      <div class="game-overview__error-actions">
        <Button size="small" onclick={retry}>{t("profile.gameOverviewRetry")}</Button>
        <a class="game-overview__store-inline" href={storeUrl} target="_blank" rel="noreferrer" onclick={openExternal}>
          <SteamMark />
          <span>{t("profile.gameOverviewOpenSteam")}</span>
        </a>
      </div>
    </div>
  {:else}
    <div class="game-overview__grid">
      <div class="game-overview__main">
        {#if currentMedia}
          <div class="game-overview__gallery">
            <div class="game-overview__stage">
              {#if currentMedia.kind === "trailer"}
                <GameTrailerPlayer gameId={game.id} index={currentMedia.index} name={currentMedia.name} />
              {:else if !failedMedia[currentMedia.key]}
                <img
                  class="game-overview__stage-img"
                  src={gameMediaUrl(game.id, "shot", currentMedia.index)}
                  alt={t("profile.gameOverviewShotLabel", {
                    index: currentMedia.index + 1,
                    total: details.screenshotCount,
                  })}
                  draggable="false"
                  onerror={() => markMediaFailed(currentMedia.key)}
                />
              {:else}
                <div class="game-overview__stage-empty"></div>
              {/if}

              {#if mediaCount > 1}
                <button
                  type="button"
                  class="game-overview__nav game-overview__nav--prev"
                  aria-label={t("profile.gameOverviewPrevShot")}
                  data-tooltip={t("profile.gameOverviewPrevShot")}
                  onclick={() => selectMedia(activeMedia - 1)}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="game-overview__nav game-overview__nav--next"
                  aria-label={t("profile.gameOverviewNextShot")}
                  data-tooltip={t("profile.gameOverviewNextShot")}
                  onclick={() => selectMedia(activeMedia + 1)}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              {/if}
            </div>

            {#if mediaCount > 1}
              <div class="game-overview__thumbs-wrap">
                <div class="game-overview__thumbs">
                  {#each visibleThumbIndices as idx (mediaItems[idx].key)}
                    {@const item = mediaItems[idx]}
                    <button
                      type="button"
                      class="game-overview__thumb"
                      class:game-overview__thumb--active={idx === activeMedia}
                      aria-label={item.kind === "trailer"
                        ? t("profile.gameOverviewTrailerLabel", { name: item.name })
                        : t("profile.gameOverviewShotLabel", {
                            index: item.index + 1,
                            total: details.screenshotCount,
                          })}
                      aria-pressed={idx === activeMedia}
                      onclick={() => selectMedia(idx)}
                    >
                      {#if !failedMedia[item.key]}
                        <img
                          class="game-overview__thumb-img"
                          src={gameMediaUrl(game.id, item.kind, item.index)}
                          alt=""
                          loading="lazy"
                          draggable="false"
                          onerror={() => markMediaFailed(item.key)}
                        />
                      {/if}
                      {#if item.kind === "trailer"}
                        <span class="game-overview__thumb-play" aria-hidden="true">
                          <svg viewBox="0 0 24 24" fill="currentColor">
                            <polygon points="8,5 19,12 8,19" />
                          </svg>
                        </span>
                      {/if}
                    </button>
                  {/each}
                </div>

                {#if mediaCount > visibleThumbs && thumbOffset > 0}
                  <button
                    type="button"
                    class="game-overview__thumb-step game-overview__thumb-step--prev"
                    aria-label={t("profile.gameOverviewPrevShot")}
                    onclick={() => stepThumbs(-1)}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="15 18 9 12 15 6" />
                    </svg>
                  </button>
                {/if}
                {#if mediaCount > visibleThumbs && thumbOffset + visibleThumbs < mediaCount}
                  <button
                    type="button"
                    class="game-overview__thumb-step game-overview__thumb-step--next"
                    aria-label={t("profile.gameOverviewNextShot")}
                    onclick={() => stepThumbs(1)}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        {/if}

        {#if summaryText}
          <div class="game-overview__desc-block">
            {#if expanded && hasRichAbout}
              <div class="game-overview__about">
                {#each aboutParagraphs as paragraph, idx (idx)}
                  <p class="game-overview__desc">{paragraph}</p>
                {/each}
              </div>
            {:else}
              <p bind:this={descEl} class="game-overview__desc" class:game-overview__desc--clamped={!expanded}>
                {summaryText}
              </p>
            {/if}
            {#if canExpand}
              <button
                type="button"
                class="game-overview__more"
                aria-expanded={expanded}
                onclick={() => (expanded = !expanded)}
              >
                {expanded ? t("profile.gameOverviewShowLess") : t("profile.gameOverviewShowMore")}
              </button>
            {/if}
          </div>
        {/if}

        {#if details.similar.length > 0}
          <section class="game-overview__similar" aria-label={t("profile.gameOverviewSimilar")}>
            <h4 class="game-overview__section-title">{t("profile.gameOverviewSimilar")}</h4>
            <ul class="game-overview__similar-grid">
              {#each details.similar as sim (sim.id)}
                <li class="game-overview__similar-item">
                  <button
                    type="button"
                    class="game-overview__similar-btn"
                    aria-label={t("profile.gameOverviewOpen", { name: sim.name })}
                    data-tooltip={sim.name}
                    onclick={() => onselect({ id: sim.id, name: sim.name })}
                  >
                    <img src={gameArtUrl(sim.id, "default")} alt="" loading="lazy" draggable="false" />
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      </div>

      <aside class="game-overview__side">
        <a
          class="game-overview__steam-cta"
          href={storeUrl}
          target="_blank"
          rel="noreferrer"
          data-tooltip={t("profile.gameOverviewOpenSteam")}
          onclick={openExternal}
        >
          <SteamMark />
          <span>{t("profile.gameOverviewSteamStore")}</span>
        </a>

        {#if hasReviews}
          <section class="game-overview__block" aria-label={t("profile.gameOverviewReviews")}>
            <h4 class="game-overview__section-title">{t("profile.gameOverviewReviews")}</h4>
            <div class="game-overview__card">
              {#if details.reviewsAll}
                {@const rev = details.reviewsAll}
                <div
                  class="game-overview__row"
                  data-tooltip={t("profile.gameOverviewReviewsPercent", { percent: rev.percentPositive })}
                >
                  <span class="game-overview__row-key game-overview__row-key--icon">
                    <SteamMark />
                    <span>{t("profile.gameOverviewReviewsAll")}</span>
                  </span>
                  <span class="game-overview__review-val">
                    <span class={`game-overview__tone game-overview__tone--${reviewTone(rev)}`}>{rev.label}</span>
                    <span class="game-overview__review-count">({formatNumber(rev.count)})</span>
                  </span>
                </div>
              {/if}

              {#if details.reviewsLanguage}
                {@const rev = details.reviewsLanguage}
                <div
                  class="game-overview__row"
                  data-tooltip={t("profile.gameOverviewReviewsPercent", { percent: rev.percentPositive })}
                >
                  <span class="game-overview__row-key game-overview__row-key--icon">
                    <SteamMark />
                    <span>{reviewLanguageLabel}</span>
                  </span>
                  <span class="game-overview__review-val">
                    <span class={`game-overview__tone game-overview__tone--${reviewTone(rev)}`}>{rev.label}</span>
                    <span class="game-overview__review-count">({formatNumber(rev.count)})</span>
                  </span>
                </div>
              {/if}

              {#if details.metacriticScore > 0}
                <div class="game-overview__row">
                  <span class="game-overview__row-key">{t("profile.gameOverviewMetacritic")}</span>
                  <span class={`game-overview__score game-overview__score--${metacriticTone(details.metacriticScore)}`}>
                    {details.metacriticScore}
                  </span>
                </div>
              {/if}
            </div>
          </section>
        {/if}

        {#if hasDetailsCard}
          <section class="game-overview__block" aria-label={t("profile.gameOverviewDetails")}>
            <h4 class="game-overview__section-title">{t("profile.gameOverviewDetails")}</h4>
            <dl class="game-overview__card game-overview__dl">
              {#if details.genres.length > 0}
                <div class="game-overview__row">
                  <dt class="game-overview__row-key">{t("profile.gameOverviewGenres")}</dt>
                  <dd class="game-overview__row-val">{details.genres.join(", ")}</dd>
                </div>
              {/if}
              {#if details.publishers.length > 0}
                <div class="game-overview__row">
                  <dt class="game-overview__row-key">{t("profile.gameOverviewPublishers")}</dt>
                  <dd class="game-overview__row-val">{details.publishers.join(", ")}</dd>
                </div>
              {/if}
              {#if details.developers.length > 0}
                <div class="game-overview__row">
                  <dt class="game-overview__row-key">{t("profile.gameOverviewDevelopers")}</dt>
                  <dd class="game-overview__row-val">{details.developers.join(", ")}</dd>
                </div>
              {/if}
              {#if details.releaseDate}
                <div class="game-overview__row">
                  <dt class="game-overview__row-key">{t("profile.gameOverviewRelease")}</dt>
                  <dd class="game-overview__row-val">{details.releaseDate}</dd>
                </div>
              {/if}
              {#if hasPlatforms}
                <div class="game-overview__row">
                  <dt class="game-overview__row-key">{t("profile.gameOverviewPlatforms")}</dt>
                  <dd class="game-overview__icons">
                    {#if details.windows}
                      <span class="game-overview__platform" data-tooltip="Windows" aria-label="Windows">
                        <GamePlatformIcon kind="windows" />
                      </span>
                    {/if}
                    {#if details.mac}
                      <span class="game-overview__platform" data-tooltip="macOS" aria-label="macOS">
                        <GamePlatformIcon kind="mac" />
                      </span>
                    {/if}
                    {#if details.linux}
                      <span class="game-overview__platform" data-tooltip="Linux" aria-label="Linux">
                        <GamePlatformIcon kind="linux" />
                      </span>
                    {/if}
                    {#if details.xbox}
                      <span class="game-overview__platform" data-tooltip="Xbox" aria-label="Xbox">
                        <GamePlatformIcon kind="xbox" />
                      </span>
                    {/if}
                    {#if details.playstation}
                      <span class="game-overview__platform" data-tooltip="PlayStation" aria-label="PlayStation">
                        <GamePlatformIcon kind="playstation" />
                      </span>
                    {/if}
                    {#if details.nintendoSwitch}
                      <span class="game-overview__platform" data-tooltip="Nintendo Switch" aria-label="Nintendo Switch">
                        <GamePlatformIcon kind="switch" />
                      </span>
                    {/if}
                  </dd>
                </div>
              {/if}
              {#if detailLinks.length > 0}
                <div class="game-overview__row game-overview__row--links">
                  <dt class="game-overview__row-key">{t("profile.gameOverviewLinks")}</dt>
                  <dd class="game-overview__links">
                    {#each detailLinks as link (link.kind)}
                      {@const label = linkLabel(link.kind)}
                      <a
                        class="game-overview__link-btn"
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={label}
                        data-tooltip={label}
                        onclick={openExternal}
                      >
                        <GameLinkIcon kind={link.kind} />
                      </a>
                    {/each}
                  </dd>
                </div>
              {/if}
            </dl>
          </section>
        {/if}
      </aside>
    </div>
  {/if}
</div>

<style>
  .game-overview {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    background: var(--dark-background-color);
  }

  .game-overview__hero {
    position: relative;
    min-height: 144px;
    overflow: hidden;
    display: flex;
    align-items: flex-end;
    border-bottom: 1px solid var(--border-color);
    background: var(--background-color);
  }

  .game-overview__hero-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 22%;
    opacity: 0.88;
  }

  .game-overview__hero-scrim {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(90deg, rgba(13, 13, 13, 0.78) 0%, rgba(13, 13, 13, 0.34) 48%, rgba(13, 13, 13, 0.16) 100%),
      linear-gradient(180deg, rgba(13, 13, 13, 0.06) 0%, rgba(13, 13, 13, 0.44) 64%, var(--dark-background-color) 100%);
  }

  .game-overview__hero-inner {
    position: relative;
    z-index: 1;
    width: 100%;
    padding: 16px 20px;
    display: flex;
    align-items: flex-end;
    gap: 16px;
  }

  .game-overview__cover {
    width: 66px;
    height: 66px;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--surface-color);
  }

  .game-overview__cover img,
  .game-overview__similar-btn img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .game-overview__heading {
    min-width: 0;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .game-overview__live {
    width: fit-content;
    padding: 2px 8px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: rgba(13, 13, 13, 0.8);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--body-color);
  }

  .game-overview__live-dot {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: 50%;
    background: var(--success-color);
  }

  .game-overview__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 21px;
    font-weight: 700;
    line-height: 1.15;
    color: var(--muted-color);
    overflow-wrap: anywhere;
  }

  .game-overview__genres {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--body-color);
    line-height: 1.35;
  }

  .game-overview__grid {
    padding: 16px 20px 20px;
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(224px, 1fr);
    gap: 18px;
    align-items: start;
  }

  .game-overview__main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .game-overview__side {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .game-overview__gallery {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .game-overview__stage {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
  }

  .game-overview__stage-img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .game-overview__stage-empty {
    width: 100%;
    height: 100%;
    background: var(--surface-color);
  }

  .game-overview__nav {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 30px;
    height: 30px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 1px solid var(--border-color);
    border-radius: 50%;
    background: rgba(13, 13, 13, 0.78);
    color: var(--muted-color);
    opacity: 0;
    transition:
      opacity ease 0.12s,
      background ease 0.1s;
  }

  .game-overview__stage:hover .game-overview__nav,
  .game-overview__nav:focus-visible {
    opacity: 1;
  }

  .game-overview__nav:hover {
    background: rgba(18, 18, 18, 0.94);
  }

  .game-overview__nav--prev {
    left: 10px;
  }

  .game-overview__nav--next {
    right: 10px;
  }

  .game-overview__nav svg {
    width: 16px;
    height: 16px;
  }

  .game-overview__thumbs-wrap {
    position: relative;
  }

  .game-overview__thumbs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }

  .game-overview__thumb {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    padding: 0;
    overflow: hidden;
    border: 1.5px solid var(--border-color);
    border-radius: 6px;
    background: var(--background-color);
    opacity: 0.72;
    transition:
      opacity ease 0.1s,
      border-color ease 0.1s;
  }

  .game-overview__thumb-play {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 24px;
    height: 24px;
    padding: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: rgba(13, 13, 13, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.22);
    color: var(--muted-color);
    pointer-events: none;
  }

  .game-overview__thumb-play svg {
    width: 11px;
    height: 11px;
  }

  .game-overview__thumb:hover {
    opacity: 0.95;
    border-color: var(--hover-color);
  }

  .game-overview__thumb--active,
  .game-overview__thumb--active:hover {
    opacity: 1;
    border-color: var(--brand-color);
  }

  .game-overview__thumb-img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .game-overview__thumb-step {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 24px;
    height: 24px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 1px solid var(--border-color);
    border-radius: 50%;
    background: rgba(13, 13, 13, 0.86);
    color: var(--muted-color);
    transition: background ease 0.1s;
  }

  .game-overview__thumb-step:hover {
    background: var(--background-color);
  }

  .game-overview__thumb-step--prev {
    left: 4px;
  }

  .game-overview__thumb-step--next {
    right: 4px;
  }

  .game-overview__thumb-step svg {
    width: 13px;
    height: 13px;
  }

  .game-overview__desc-block {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  .game-overview__about {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .game-overview__desc {
    margin: 0;
    font-size: var(--hint-font-size);
    line-height: 1.55;
    color: var(--body-color);
    overflow-wrap: anywhere;
  }

  .game-overview__desc--clamped {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }

  .game-overview__more {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--brand-color);
    font-size: var(--small-font-size);
    font-weight: 600;
  }

  .game-overview__more:hover {
    color: var(--neon-color);
    text-decoration: underline;
  }

  .game-overview__similar {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .game-overview__section-title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .game-overview__similar-grid {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 8px;
  }

  .game-overview__similar-item {
    min-width: 0;
  }

  .game-overview__similar-btn {
    width: 100%;
    aspect-ratio: 1;
    padding: 0;
    display: block;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--surface-color);
  }

  .game-overview__similar-btn:hover {
    border-color: var(--brand-color);
  }

  .game-overview__steam-cta {
    height: 36px;
    padding: 0 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--surface-color);
    color: var(--muted-color);
    font-size: var(--hint-font-size);
    font-weight: 600;
    text-decoration: none;
    transition:
      background ease 0.1s,
      border-color ease 0.1s;
  }

  .game-overview__steam-cta:hover {
    background: var(--active-color);
    border-color: var(--hover-color);
  }

  .game-overview__steam-cta > :global(svg) {
    width: 15px;
    height: 15px;
    flex: none;
  }

  .game-overview__block {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .game-overview__card {
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
    overflow: hidden;
  }

  .game-overview__dl {
    margin: 0;
  }

  .game-overview__row {
    padding: 9px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: var(--small-font-size);
  }

  .game-overview__row + .game-overview__row {
    border-top: 1px solid var(--border-color);
  }

  .game-overview__row-key {
    flex: none;
    color: var(--subtle-color);
    font-weight: 500;
  }

  .game-overview__row-key--icon {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--body-color);
  }

  .game-overview__row-key--icon > :global(svg) {
    width: 13px;
    height: 13px;
    flex: none;
    color: var(--subtle-color);
  }

  .game-overview__row-val {
    margin: 0;
    min-width: 0;
    text-align: right;
    color: var(--muted-color);
    font-weight: 500;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .game-overview__review-val {
    min-width: 0;
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: baseline;
    gap: 4px;
    text-align: right;
  }

  .game-overview__tone {
    font-weight: 600;
  }

  .game-overview__tone--positive {
    color: color-mix(in srgb, var(--success-color) 72%, var(--muted-color));
  }

  .game-overview__tone--mixed {
    color: var(--warning-color);
  }

  .game-overview__tone--negative {
    color: var(--error-color);
  }

  .game-overview__review-count {
    font-variant-numeric: tabular-nums;
    color: var(--subtle-color);
  }

  .game-overview__score {
    min-width: 28px;
    height: 22px;
    padding: 0 7px;
    display: inline-grid;
    place-items: center;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    font-size: var(--small-font-size);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .game-overview__score--positive {
    border-color: color-mix(in srgb, var(--success-color) 45%, transparent);
    background: color-mix(in srgb, var(--success-color) 16%, transparent);
    color: color-mix(in srgb, var(--success-color) 75%, var(--muted-color));
  }

  .game-overview__score--mixed {
    border-color: color-mix(in srgb, var(--warning-color) 40%, transparent);
    background: color-mix(in srgb, var(--warning-color) 14%, transparent);
    color: var(--warning-color);
  }

  .game-overview__score--negative {
    border-color: color-mix(in srgb, var(--error-color) 45%, transparent);
    background: color-mix(in srgb, var(--error-color) 16%, transparent);
    color: var(--error-color);
  }

  .game-overview__icons {
    margin: 0;
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .game-overview__row--links {
    align-items: flex-start;
  }

  .game-overview__row--links .game-overview__row-key {
    line-height: 22px;
  }

  .game-overview__links {
    margin: 0;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .game-overview__platform {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    color: color-mix(in srgb, var(--body-color) 55%, var(--subtle-color));
  }

  .game-overview__link-btn {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: color-mix(in srgb, var(--body-color) 55%, var(--subtle-color));
    text-decoration: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .game-overview__link-btn:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .game-overview__error {
    margin: auto;
    padding: 28px 20px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    text-align: center;
  }

  .game-overview__error-text {
    margin: 0;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
  }

  .game-overview__error-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .game-overview__store-inline {
    height: 30px;
    padding: 0 10px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    text-decoration: none;
    transition: background ease 0.1s;
  }

  .game-overview__store-inline:hover {
    background: var(--active-color);
  }

  .game-overview__store-inline > :global(svg) {
    width: 14px;
    height: 14px;
  }

  .game-overview__skeleton {
    border-radius: 8px;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    animation: game-overview-pulse 1.5s ease-in-out infinite;
  }

  .game-overview__skeleton--stage {
    width: 100%;
    aspect-ratio: 16 / 9;
  }

  .game-overview__skeleton--thumb {
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 6px;
  }

  .game-overview__skeleton-lines {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .game-overview__skeleton--line {
    height: 12px;
    border-radius: 4px;
  }

  .game-overview__skeleton--line-short {
    width: 68%;
    height: 12px;
    border-radius: 4px;
  }

  .game-overview__skeleton--cta {
    height: 36px;
  }

  .game-overview__skeleton--card {
    height: 82px;
  }

  .game-overview__skeleton--card-tall {
    height: 176px;
  }

  @keyframes game-overview-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.85;
    }
  }
</style>
