<script lang="ts">
  import { onDestroy } from "svelte";
  import { playDeviceAudioTest, SpotifyEmbedProvider, type PlayerAdapter } from "@/services/ludra-music";
  import { ludraMusicStore } from "@/stores/ludra-music.svelte";

  let deviceStatus = $state<"idle" | "ok" | "error">("idle");
  let deviceMsg = $state("");
  let spotifyStatus = $state<"idle" | "testing" | "ok" | "not-started">("idle");
  let spotifyMsg = $state("");
  let spotifyHost = $state<HTMLElement>();
  let adapter: PlayerAdapter | null = null;
  let verifyTimer: number | undefined;

  onDestroy(() => {
    cleanupSpotify();
  });

  function cleanupSpotify() {
    if (verifyTimer !== undefined) window.clearTimeout(verifyTimer);
    verifyTimer = undefined;
    adapter?.destroy();
    adapter = null;
  }

  function close() {
    cleanupSpotify();
    ludraMusicStore.soundTestOpen = false;
  }

  async function runDeviceTest() {
    const res = await playDeviceAudioTest();
    if (res.ok) {
      deviceStatus = "ok";
      deviceMsg = "O áudio do seu aparelho funciona.";
    } else {
      deviceStatus = "error";
      deviceMsg = `Não foi possível reproduzir som local (${res.error ?? "erro desconhecido"}).`;
    }
  }

  function runSpotifyTest() {
    if (!spotifyHost || !SpotifyEmbedProvider.createPlayer) return;
    cleanupSpotify();
    spotifyStatus = "testing";
    spotifyMsg = "Carregando widget oficial do Spotify e verificando avanço de posição...";

    let advanced = false;
    let prevPos = 0;
    adapter = SpotifyEmbedProvider.createPlayer(spotifyHost, {
      onReady: () => {
        adapter?.play();
      },
      onProgress: ({ positionMs, isPaused }) => {
        if (!isPaused && positionMs > prevPos) {
          advanced = true;
          spotifyStatus = "ok";
          spotifyMsg = "O widget do Spotify iniciou e está reproduzindo normalmente.";
        }
        prevPos = positionMs;
      },
      onError: () => {
        spotifyStatus = "not-started";
        spotifyMsg = "O Spotify não iniciou: veja Como resolver.";
      },
    });
    adapter.load("https://open.spotify.com/embed/track/4cOdK2wGLETKBW3PvgPWqT?theme=0", 0);

    verifyTimer = window.setTimeout(() => {
      if (!advanced) {
        spotifyStatus = "not-started";
        spotifyMsg = "O Spotify não iniciou automaticamente: clique no Play do widget ou veja Como resolver.";
      }
    }, 3500);
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (ludraMusicStore.soundTestOpen && e.key === "Escape") close();
  }}
/>

{#if ludraMusicStore.soundTestOpen}
  <div class="st-back" role="presentation" onclick={close}>
    <div
      class="st-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="st-title"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <header class="st-head">
        <div>
          <span class="st-mono">LUDRA MÚSICA · TESTE DE SOM</span>
          <h2 id="st-title">Testar saída de áudio e Spotify</h2>
        </div>
        <button type="button" class="st-ghost" onclick={close}>Fechar</button>
      </header>

      <div class="st-step">
        <div class="st-row">
          <div>
            <strong>1. Áudio do seu aparelho (CC0 via &lt;audio&gt;)</strong>
            <p>Confirma se o navegador e a saída de som do sistema estão funcionando.</p>
          </div>
          <button type="button" class="st-primary" onclick={() => void runDeviceTest()}>Testar aparelho</button>
        </div>
        {#if deviceMsg}
          <p class="st-res" class:st-res--ok={deviceStatus === "ok"} class:st-res--err={deviceStatus === "error"}>
            {deviceMsg}
          </p>
        {/if}
      </div>

      <div class="st-step">
        <div class="st-row">
          <div>
            <strong>2. Widget oficial do Spotify</strong>
            <p>Testa o carregamento do widget oficial e verifica se a reprodução avança.</p>
          </div>
          <button type="button" class="st-ghost" onclick={runSpotifyTest}>Testar Spotify</button>
        </div>
        <div class="st-host" bind:this={spotifyHost}></div>
        {#if spotifyMsg}
          <p
            class="st-res"
            class:st-res--ok={spotifyStatus === "ok"}
            class:st-res--err={spotifyStatus === "not-started"}
          >
            {spotifyMsg}
          </p>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .st-back {
    position: fixed;
    inset: 0;
    z-index: 115;
    background: rgba(7, 7, 11, 0.74);
    display: grid;
    place-items: center;
    padding: 16px;
  }

  .st-modal {
    width: 100%;
    max-width: 520px;
    padding: 18px;
    border-radius: 8px;
    background: #12121a;
    border: 1px solid rgba(139, 92, 246, 0.45);
    display: flex;
    flex-direction: column;
    gap: 14px;
    color: #e5e7eb;
  }

  .st-head,
  .st-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .st-head h2 {
    margin: 2px 0 0;
    font-size: 16px;
    color: #ffffff;
  }

  .st-mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10px;
    color: #a78bfa;
  }

  .st-step {
    padding: 12px;
    border-radius: 6px;
    background: #17171f;
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .st-step p {
    margin: 2px 0 0;
    font-size: 11.5px;
    color: #9ca3af;
  }

  .st-host {
    width: 100%;
    min-width: 300px;
  }

  .st-res {
    margin: 0;
    font-size: 12px;
    color: #d1d5db;
  }

  .st-res--ok {
    color: #4ade80 !important;
  }

  .st-res--err {
    color: #fcd34d !important;
  }

  .st-primary {
    padding: 7px 14px;
    border: 0;
    background: #8b5cf6;
    color: #ffffff;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    clip-path: polygon(0 0, calc(100% - 7px) 0, 100% 7px, 100% 100%, 0 100%);
    flex: none;
  }

  .st-ghost {
    padding: 6px 11px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 4px;
    background: transparent;
    color: #e5e7eb;
    font-size: 11.5px;
    cursor: pointer;
    flex: none;
  }
</style>
