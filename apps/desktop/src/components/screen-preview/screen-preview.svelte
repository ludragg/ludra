<script lang="ts">
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import ViewerBadge from "@/components/viewer-badge/viewer-badge.svelte";
  import { t } from "@/i18n";

  let {
    image,
    name,
    width,
    own = false,
    disabled = false,
    locked = false,
    viewers = [],
    label,
    onwatch,
  }: {
    image: string | null;
    name: string;
    width: number;
    own?: boolean;
    disabled?: boolean;
    locked?: boolean;
    viewers?: string[];
    label?: string;
    onwatch?: () => void;
  } = $props();
</script>

{#if own || onwatch}
  <div
    class="screen-preview"
    class:screen-preview--own={own}
    style:width="{width}px"
    role={own ? "group" : undefined}
    aria-label={own ? t("screen.yourScreen") : undefined}
  >
    {#if own}
      {#if image}
        <img class="screen-preview__image" src={image} alt="" />
      {/if}
      <span class="screen-preview__label">
        <span class="screen-preview__idle">{t("screen.watchShort")}</span>
        <span class="screen-preview__hover">{t("screen.yourScreen")}</span>
      </span>
    {:else}
      <button
        class="screen-preview__watch"
        class:screen-preview__watch--locked={locked}
        aria-label={label ?? (locked ? t("screen.locked", { name }) : t("screen.watch", { name }))}
        aria-disabled={locked}
        data-tooltip={label ? name : locked ? t("screen.locked", { name }) : undefined}
        {disabled}
        onclick={() => {
          if (!locked) {
            onwatch?.();
          }
        }}
      >
        {#if image}
          <img class="screen-preview__image" src={image} alt="" />
        {/if}
        <span class="screen-preview__label">
          {#if locked}
            <svg
              class="screen-preview__lock"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          {/if}
          {locked ? t("screen.lockedShort") : t("screen.watchShort")}
        </span>
        {#if label}
          <span class="screen-preview__mark">
            <CallIcon name="video" />
          </span>
        {/if}
      </button>
    {/if}
    {#if viewers.length}
      <span class="screen-preview__viewers">
        <ViewerBadge names={viewers} counted={false} />
      </span>
    {/if}
  </div>
{/if}

<style>
  .screen-preview {
    container-type: inline-size;
    position: relative;
    flex: none;
    aspect-ratio: 16 / 9;
    display: grid;
    place-items: center;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: #000000;
    transition: width ease 0.15s;
  }

  .screen-preview:hover {
    z-index: 1;
  }

  .screen-preview__watch {
    position: absolute;
    inset: 0;
    padding: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    border: 0;
    border-radius: 7px;
    background: transparent;
  }

  .screen-preview__image {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 7px;
    filter: brightness(0.55);
    transition: filter ease 0.15s;
  }

  .screen-preview--own {
    cursor: not-allowed;
  }

  .screen-preview__viewers,
  .screen-preview__mark {
    position: absolute;
    left: 4px;
    display: flex;
  }

  .screen-preview__viewers {
    top: 4px;
  }

  .screen-preview__viewers :global(.viewer-badge__count),
  .screen-preview__mark {
    width: 18px;
    height: 14px;
    padding: 0;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.65);
  }

  .screen-preview__viewers :global(.viewer-badge__count svg),
  .screen-preview__mark :global(svg) {
    width: 12px;
    height: 12px;
  }

  .screen-preview__watch--locked {
    cursor: default;
  }

  .screen-preview__lock {
    width: clamp(10px, 8.4cqw, 12px);
    height: clamp(10px, 8.4cqw, 12px);
    margin-right: clamp(3px, 3.5cqw, 5px);
    vertical-align: -1.5px;
  }

  .screen-preview__watch:hover:not(:disabled):not(.screen-preview__watch--locked) .screen-preview__image {
    filter: brightness(0.75);
  }

  .screen-preview__watch:disabled {
    cursor: progress;
  }

  .screen-preview__hover,
  .screen-preview--own:hover .screen-preview__idle {
    display: none;
  }

  .screen-preview--own:hover .screen-preview__hover {
    display: inline;
  }

  .screen-preview__mark {
    bottom: 4px;
    color: #ffffff;
  }

  @container (max-width: 99px) {
    .screen-preview__viewers,
    .screen-preview__mark {
      left: 2px;
    }

    .screen-preview__viewers {
      top: 2px;
    }

    .screen-preview__mark {
      bottom: 2px;
    }

    .screen-preview__viewers :global(.viewer-badge__count),
    .screen-preview__mark {
      width: 13px;
      height: 10px;
      border-radius: 3px;
    }

    .screen-preview__viewers :global(.viewer-badge__count svg),
    .screen-preview__mark :global(svg) {
      width: 9px;
      height: 9px;
    }

    .screen-preview__mark :global(svg) {
      translate: 0 0.5px;
    }
  }

  @container (max-width: 79px) {
    .screen-preview__viewers,
    .screen-preview__mark,
    .screen-preview__lock {
      display: none;
    }
  }

  .screen-preview__label {
    position: relative;
    padding: clamp(4px, 4.2cqw, 6px) clamp(5px, 7cqw, 10px);
    border-radius: clamp(4px, 4.2cqw, 6px);
    background: rgba(0, 0, 0, 0.65);
    color: #ffffff;
    font-size: clamp(10px, 8.4cqw, 12px);
    line-height: 1;
    font-weight: 600;
    text-box: trim-both cap alphabetic;
    white-space: nowrap;
  }
</style>
