<script lang="ts">
  import { t } from "@/i18n";
  import type { MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import type { MediaRoom } from "@/stores/media-room.svelte";
  import { video } from "@/stores/video.svelte";
  import GroupMediaCard from "./group-media-card.svelte";

  let { media, current }: { media: MediaRoom; current: MusicTrack } = $props();

  function watch() {
    media.closePopup();
    video.watch();
  }
</script>

<section class="group-media-now" aria-label={t(`${media.kind}.nowPlaying`)}>
  <span class="group-media-now__label">{t(`${media.kind}.nowPlaying`)}</span>
  <GroupMediaCard {media} track={current} onwatch={media.kind === "video" && !video.watching ? watch : undefined} />
</section>

<style>
  .group-media-now {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-media-now__label {
    font-size: var(--tiny-font-size);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }
</style>
