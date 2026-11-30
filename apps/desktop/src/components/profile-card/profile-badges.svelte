<script lang="ts">
  import { t } from "@/i18n";
  import type { Badge } from "@/protocol/ludra/v1/models_pb";
  import { emblems } from "./emblems";
  import ProfileEmblem from "./profile-emblem.svelte";

  let { badges }: { badges: Badge[] } = $props();

  const shown = $derived(badges.filter((badge) => emblems[badge]));
</script>

{#if shown.length > 0}
  <ul class="profile-badges">
    {#each shown as badge (badge)}
      {@const label = t(emblems[badge]!.label)}
      <li class="profile-badges__badge" aria-label={label} data-tooltip={label}>
        <ProfileEmblem {badge} />
      </li>
    {/each}
  </ul>
{/if}

<style>
  .profile-badges {
    position: absolute;
    top: 10px;
    right: 10px;
    z-index: 1;
    margin: 0;
    padding: 3px 5px;
    display: flex;
    gap: 3px;
    border-radius: 9px;
    background: rgba(13, 13, 13, 0.85);
    list-style: none;
  }

  .profile-badges__badge {
    width: 20px;
    height: 20px;
    padding: 1px;
    display: flex;
  }
</style>
