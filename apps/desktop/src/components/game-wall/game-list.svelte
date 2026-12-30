<script lang="ts">
  import type { ProfileGame } from "@/protocol/ludra/v1/models_pb";
  import { gameImageUrl } from "@/services/server";
  import GameImage from "./game-image.svelte";
  import GameRow from "./game-row.svelte";

  let { games }: { games: ProfileGame[] } = $props();
</script>

<ul class="game-list">
  {#each games as game (game.id)}
    <GameRow
      name={game.name}
      minutes={game.playtimeMinutes}
      done={game.achievementsDone}
      total={game.achievementsTotal}
    >
      {#snippet image()}
        <GameImage src={game.image && gameImageUrl(game.image)} />
      {/snippet}
    </GameRow>
  {/each}
</ul>

<style>
  .game-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
