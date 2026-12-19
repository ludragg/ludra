<script lang="ts">
  import { weaponImageOf } from "./cs2-weapons";

  let { kind, id }: { kind: "map" | "weapon" | "stat"; id: string } = $props();

  const weaponImage = $derived(kind === "weapon" ? weaponImageOf(id) : null);
</script>

{#if kind === "stat"}
  {#if id === "hs"}
    <svg class="cs2-icon__glyph" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
      <path
        d="M8.8 2.4C11.7 2.4 13.7 4 14.2 6.1H18.4C18.5 5 18.8 3.9 19.6 3.5C20.2 3.2 20.6 3.8 20.6 4.4C21.3 4.1 22.1 4.4 22.1 5.1C22.1 5.6 21.7 6 21.3 6.2C22.1 6.4 22.8 6.9 22.7 7.6C22.6 8.3 21.8 8.6 21 8.4C21.2 9.1 21 10 20.3 10.2C19.6 10.4 18.9 9.7 18.7 8.9C18.4 8.5 18.4 8.1 18.4 7.7H14.5C14.6 8.5 14.5 9.3 14.3 10.1L15.1 11.7C15.3 12.1 15.1 12.6 14.6 12.8L14.2 13C14.3 14.1 14 15.2 13.5 16.1L13.1 16.8C12.9 18 12.2 19.3 11.2 20.2C10.5 20.8 9.6 21.1 8.7 20.9C7.4 20.6 6.3 19.5 5.4 18.1C4.5 16.8 4.2 15.2 4 13.4C3.9 12.1 3.2 10.9 3.2 9.3C3.2 5.4 5.5 2.4 8.8 2.4ZM7.7 4.7A2.1 2.1 0 1 0 7.7 8.9A2.1 2.1 0 1 0 7.7 4.7ZM10.7 9.6C10 9.6 9.4 10 9.4 10.6C9.4 11.2 10 11.6 10.7 11.6C11.4 11.6 12 11.2 12 10.6C12 10 11.4 9.6 10.7 9.6ZM13.5 9.8C13.1 9.8 12.8 10.1 12.8 10.6C12.8 11.1 13.1 11.4 13.5 11.4C13.9 11.4 14.2 11.1 14.2 10.6C14.2 10.1 13.9 9.8 13.5 9.8ZM12 14C11.1 14 10.5 14.4 10.6 15.1C10.7 15.9 11.3 16.5 12.1 16.4C12.8 16.4 13.4 15.8 13.4 15C13.4 14.3 12.8 14 12 14Z"
      />
    </svg>
  {:else}
    <svg
      class="cs2-icon__glyph"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {#if id === "kd"}
        <path d="M14.5 17.5 3 6V3h3l11.5 11.5" />
        <path d="M13 19l6-6" />
        <path d="M16 16l4 4" />
        <path d="M19 21l2-2" />
        <path d="M14.5 6.5 18 3h3v3l-3.5 3.5" />
        <path d="M5 14l4 4" />
        <path d="M7 17l-3 3" />
        <path d="M3 19l2 2" />
      {:else if id === "win"}
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      {:else if id === "adr"}
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      {:else}
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15 14" />
      {/if}
    </svg>
  {/if}
{:else if kind === "map"}
  <svg
    class="cs2-icon__glyph"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if id === "de_dust2"}
      <circle cx="12" cy="8" r="3" />
      <path d="M4 20h16" />
      <path d="M6 20v-6a6 6 0 0 1 12 0v6" />
      <path d="M10 20v-4a2 2 0 0 1 4 0v4" />
    {:else if id === "de_inferno"}
      <path d="M12 3c2.5 3 5 5.2 5 9a5 5 0 0 1-10 0c0-1.9.9-3.6 2-5 .3 1.4 1.1 2.2 2 2.5C11.4 7.4 11.4 5 12 3Z" />
      <path d="M6 21h12" />
    {:else if id === "de_nuke"}
      <circle cx="12" cy="12" r="2.2" />
      <path d="M12 4a8 8 0 0 1 6.9 4l-3.4 2a4 4 0 0 0-3.5-2V4Z" />
      <path d="M18.9 16A8 8 0 0 1 12 20v-4a4 4 0 0 0 3.5-2l3.4 2Z" />
      <path d="M5.1 16l3.4-2A4 4 0 0 0 12 16v4a8 8 0 0 1-6.9-4Z" />
    {:else if id === "de_vertigo"}
      <path d="M4 20h16" />
      <path d="M7 20V5l5-2 5 2v15" />
      <path d="M10 9h4M10 13h4M10 17h4" />
    {:else if id === "de_train"}
      <rect x="6" y="4" width="12" height="12" rx="2" />
      <path d="M6 11h12" />
      <circle cx="9.5" cy="13.5" r="0.8" fill="currentColor" />
      <circle cx="14.5" cy="13.5" r="0.8" fill="currentColor" />
      <path d="M8 16l-2 4M16 16l2 4M7 19h10" />
    {:else if id === "de_cbble"}
      <path d="M4 20h16" />
      <path d="M6 20V8h2v2h2V8h4v2h2V8h2v12" />
      <path d="M10 20v-5a2 2 0 0 1 4 0v5" />
    {:else}
      <polygon points="12 3 20 8 20 16 12 21 4 16 4 8" />
      <circle cx="12" cy="12" r="2.5" />
    {/if}
  </svg>
{:else if weaponImage}
  <img class="cs2-icon__img" src={weaponImage} alt="" aria-hidden="true" draggable="false" />
{:else}
  <svg
    class="cs2-icon__svg"
    viewBox="0 0 120 44"
    preserveAspectRatio="xMidYMid meet"
    fill="currentColor"
    fill-rule="evenodd"
    aria-hidden="true"
  >
    {#if id === "p250" || id === "fiveseven"}
      <path d="M38 10.5h43.5v7.6H67v2.4h-6.6v6H49.2l-3.8 10.2h-10l5.4-16.2-3.4-2.2.6-7.8Zm11.4 10v4.2h8.8v-4.2h-8.8Z" />
    {:else if id === "elite"}
      <path
        d="M14 13.5h33.5v5.6h-11v1.8h-5v4.8h-8l-3 8.2h-7.6l4.2-12.6-3.6-2.4.5-5.4Zm9.6 7.4v3.2h6.6v-3.2h-6.6Zm46.4-7.4h33.5v5.6h-11v1.8h-5v4.8h-8l-3 8.2h-7.6l4.2-12.6-3.6-2.4.5-5.4Zm9.6 7.4v3.2h6.6v-3.2h-6.6Z"
      />
    {:else if id === "tec9"}
      <path
        d="M24 14.6h45.6v2.2h24.4v3.4H69.6v3.2h-8.4l-3.2 14.8h-6.2l3-14.8H44.4l-5.2 12.4h-8.4l4.8-12.8h-7.8l-3.8-3.4v-5Z"
      />
    {:else if id === "famas"}
      <path
        d="M15 17.8h15l4.4-7.2h46.2l4.4 7.2h9.2v2h15.2v2.4H94.2v2.4H81.6l-2.4 2.8h-9.8l-2.4 8.8h-6.4l2.2-8.8H48.6l-2.4 9.8H39l2.4-9.8H26.4l-2.2 2.4H15V17.8Zm22.2-4.2-2.6 4.2h43.2l-2.6-4.2H37.2Z"
      />
    {:else if id === "galilar"}
      <path
        d="M10 19h23.8l2.8-3.2h37.2l2.6 2.4h14.4l2-4.6h2.2l1.2 4.6h13.8v2.8H95.4v1.8H75.2l-2.4 2.4h-5l3.8 11.4-6 1.8-4-12.2h-8.8l-3.2 9.4h-5.8l2.8-9.4h-8.6l-14.4 6.2H10V19Zm4.8 3.2v6.6l13.2-5.4v-1.2H14.8Z"
      />
    {:else if id === "aug" || id === "sg556"}
      <path
        d="M14 19.6h21.6l2.4-2.2h8.8v-4.2h-4.4v-3h26v3h-4.4v4.2h20.4l1.6 1.6h23.6v2.6H86v2h-6.2l-2.2 8.2h-5.4l2-8.2H54.4l-2.4 9.2h-6l2.4-9.2H39l-2.8 11.2H29l2.6-11.2h-9.4l-3.6 6.8H14V19.6Zm36.8-6.4h8.8v4.2h-8.8v-4.2Z"
      />
    {:else if id === "ssg08" || id === "scar20" || id === "g3sg1"}
      <path
        d="M6 21.4 26 18.6h14.4l1.8-2.2h22.4l1.6 2h47.8v2.6H66.2l-1.4 2.2H51.4l-1.8 8.4h-5.6l1.6-8.4h-9.8l-3.6 7.4h-6l2.4-6.4L9.2 29.8 6 21.4Zm28.8-9.2h23.2l2.2-1.2h3.8v5.4h-3.8l-2.2-1.2H37.8l-2 1h-2.8v-5h2.8l-1 1Z"
      />
    {:else if id === "mp9"}
      <path
        d="M12 14.6h29.8v-2h34.4v3.4h13.4v3.2h-9.4v2.8h-9.6l-1.4 13.6h-6.4l1.4-13.6h-9.8l-3 10.6h-6.2l2.6-10.6h-8.2v-4.2H16.4l-1.6 10.6h-3.4l.6-13.8Z"
      />
    {:else if id === "ump45"}
      <path
        d="M10 17.8h29.2l2.8-2.6h44.6l2.8-4.4h2.6l1.4 4.4h12.6v3.6H92v3.6H76.4l-2.6 13.4h-6.4l2.4-13.4H56.6l-3.2 10.6h-6.2l2.8-10.6H37.8l-22.2 6.8L10 17.8Zm6.6 2.8 1.6 4.4 15.2-4.4H16.6Z"
      />
    {:else if id === "p90"}
      <path
        d="M19 16.4h35.8v-4h18.4l2 4h11.6v2.2h8.4v3.4h-8.4v2.8H75l-4.2 6.6H53.4l-3.4-3.4h-8.4l-3 3.4H22.4l-3.4-5.4v-9.6Zm11.2 4.6v6.2h9.2l2.8-3.4h7.4l2.6 3.4h12.6l3.2-6.2H30.2Z"
      />
    {:else if id === "mp7" || id === "mac10" || id === "bizon"}
      <path
        d="M17 16.2h56.2v2.4h18.4v3.2H73.2v3h-9.8l-2.6 13.4h-6.4l2.6-13.4H42.6l-3.2 10.6h-6.2l2.8-10.6h-9.4v3.6h-6.2v-7.4H17v-4.8Z"
      />
    {:else if id === "xm1014" || id === "nova"}
      <path
        d="M6 21.8 29 17.4h15.6l2.4-2.2h23.8l1.6 1.8h40.4v3.2H72.4v2.6h31.2v2.6H51.4l-4.2 9.4h-6.6l3.6-9.4h-12l-20.4 6.6L6 21.8Z"
      />
    {:else if id === "mag7"}
      <path d="M21 15.4h64.4l2.2 2.4h15.6v3.2H87.6v3H70.4l-2.2 2.6H52.8l-5.8 11.2h-9.6l5.4-11.4H33.4l-12.4-4.4v-6.6Z" />
    {:else if id === "negev" || id === "m249"}
      <path
        d="M8 18.4h25.4l3-2.4h36.4l2.2 2h38v3H75v2.2h3.4v12.2h-3.4V23.2H65.4v10.8H51.8v-10.8h-6.4l-3.2 9.8h-6l2.8-9.8h-7.8l-16 6.8L8 18.4Zm6.2 3.2v5l11.6-5H14.2Z"
      />
    {:else if id === "knife"}
      <path
        d="M14 27.6 34.4 23.4 89.2 11c5.8-1.4 11.4-.4 15.6 2.2-11.2 7.2-28.4 13.8-54.2 16l-14.4 1.2-20 4.4L14 27.6Z"
      />
    {:else}
      <path d="M10 19.6h22l3-3h36l3-2h34v3.6H74l-2.8 3.2H57.6l3.2 10.6h-6.4l-3.4-10.6h-12l-3 9.4h-6l2.4-9.4H10v-1.8Z" />
    {/if}
  </svg>
{/if}

<style>
  .cs2-icon__glyph,
  .cs2-icon__svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .cs2-icon__img {
    max-width: 100%;
    max-height: 100%;
    width: auto;
    height: auto;
    display: block;
    object-fit: contain;
    opacity: 0.9;
    pointer-events: none;
    user-select: none;
  }
</style>
