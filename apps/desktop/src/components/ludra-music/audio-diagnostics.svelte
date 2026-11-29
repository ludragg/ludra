<script lang="ts">
  import { ludraMusicStore } from "@/stores/ludra-music.svelte";

  const isDev = import.meta.env.DEV;
  let open = $state(false);
  let snapshot = $state<{
    measuredAt: string;
    iframeFound: boolean;
    src: string;
    allow: string;
    sandbox: string;
    hiddenCss: string;
    iframeRect: string;
    containerRect: string;
    containerOverflow: string;
    cspMeta: string;
    spotifyApiLoaded: boolean;
    controllerReady: boolean;
    isPaused: boolean | null;
    isBuffering: boolean | null;
    positionMs: number | null;
    durationMs: number | null;
    positionAdvancing: boolean;
    controllingOtherTab: boolean;
    audioTestResult: string;
  } | null>(null);

  export function toggle() {
    open = !open;
    if (open) runMeasurement();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!isDev) return;
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      toggle();
    } else if (e.key === "Escape" && open) {
      open = false;
    }
  }

  $effect(() => {
    if (!isDev) return;
    const handler = () => {
      open = true;
      runMeasurement();
    };
    window.addEventListener("ludra:open-audio-diagnostics", handler);
    return () => window.removeEventListener("ludra:open-audio-diagnostics", handler);
  });

  function runMeasurement() {
    const iframe = document.querySelector<HTMLIFrameElement>(
      ".mhost__widget iframe, iframe[src*='open.spotify.com'], iframe[src*='music.apple.com'], iframe[src*='soundcloud.com']",
    );
    const container = iframe?.parentElement ?? document.querySelector<HTMLElement>(".mhost__widget");
    const iframeStyle = iframe ? window.getComputedStyle(iframe) : null;
    const containerStyle = container ? window.getComputedStyle(container) : null;
    const ir = iframe?.getBoundingClientRect();
    const cr = container?.getBoundingClientRect();
    const cspEl = document.querySelector('meta[http-equiv="Content-Security-Policy"]');

    const hiddenFlags: string[] = [];
    if (iframeStyle) {
      if (iframeStyle.display === "none") hiddenFlags.push("display:none");
      if (iframeStyle.visibility === "hidden") hiddenFlags.push("visibility:hidden");
      if (Number(iframeStyle.opacity) === 0) hiddenFlags.push("opacity:0");
      if (iframeStyle.transform !== "none") hiddenFlags.push(`transform:${iframeStyle.transform}`);
    }

    const win = window as unknown as {
      __ludraSpotifyApiReady?: boolean;
      __ludraSpotifyTelemetry?: {
        controllerReady: boolean;
        isPaused: boolean | null;
        isBuffering: boolean | null;
        positionMs: number | null;
        durationMs: number | null;
        positionAdvancing: boolean;
      };
    };
    const tel = win.__ludraSpotifyTelemetry;

    const data = {
      measuredAt: new Date().toLocaleTimeString("pt-BR"),
      iframeFound: Boolean(iframe),
      src: iframe?.src ?? "nenhum iframe montado",
      allow: iframe?.getAttribute("allow") ?? "(ausente)",
      sandbox: iframe?.getAttribute("sandbox") ?? "(sem sandbox)",
      hiddenCss: hiddenFlags.length ? hiddenFlags.join(", ") : "visível (sem ocultação)",
      iframeRect: ir ? `${Math.round(ir.width)}x${Math.round(ir.height)}px` : "—",
      containerRect: cr ? `${Math.round(cr.width)}x${Math.round(cr.height)}px` : "—",
      containerOverflow: containerStyle ? containerStyle.overflow : "—",
      cspMeta: cspEl?.getAttribute("content") ?? "nenhuma meta CSP (headers do Vite dev)",
      spotifyApiLoaded: Boolean(win.__ludraSpotifyApiReady),
      controllerReady: Boolean(tel?.controllerReady),
      isPaused: tel?.isPaused ?? null,
      isBuffering: tel?.isBuffering ?? null,
      positionMs: tel?.positionMs ?? null,
      durationMs: tel?.durationMs ?? null,
      positionAdvancing: Boolean(tel?.positionAdvancing),
      controllingOtherTab: ludraMusicStore.controllingOtherTab,
      audioTestResult: snapshot?.audioTestResult ?? "não testado",
    };

    snapshot = data;
    console.info("[AudioDiagnostics]", data);
  }

  async function runDeviceBeepTest() {
    try {
      const sampleRate = 22050;
      const samples = Math.floor(sampleRate * 0.35);
      const buffer = new ArrayBuffer(44 + samples * 2);
      const view = new DataView(buffer);
      const writeStr = (off: number, s: string) => {
        for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
      };
      writeStr(0, "RIFF");
      view.setUint32(4, 36 + samples * 2, true);
      writeStr(8, "WAVEfmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, "data");
      view.setUint32(40, samples * 2, true);
      for (let i = 0; i < samples; i++) {
        const env = Math.sin((Math.PI * i) / samples);
        const val = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.25 * env;
        view.setInt16(44 + i * 2, Math.round(val * 32767), true);
      }
      const url = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
      const audio = new Audio(url);
      await audio.play();
      audio.onended = () => URL.revokeObjectURL(url);
      if (snapshot) snapshot = { ...snapshot, audioTestResult: "OK (<audio> reproduziu 440Hz)" };
      console.info("[AudioDiagnostics] Teste <audio> OK");
    } catch (err) {
      if (snapshot) snapshot = { ...snapshot, audioTestResult: `FALHOU: ${String(err)}` };
      console.warn("[AudioDiagnostics] Teste <audio> falhou", err);
    }
  }
</script>

<svelte:window onkeydown={onKeyDown} />

{#if isDev && open && snapshot}
  <div class="ad-back" role="presentation" onclick={() => (open = false)}>
    <div
      class="ad-panel"
      role="dialog"
      aria-modal="true"
      aria-label="Diagnóstico de áudio (DEV)"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <header class="ad-head">
        <div>
          <span class="ad-mono">DEV · AUDIO DIAGNOSTICS ({snapshot.measuredAt})</span>
          <h3>Instrumentação de áudio e embed</h3>
        </div>
        <div class="ad-acts">
          <button type="button" class="ad-btn" onclick={runMeasurement}>Medir agora</button>
          <button type="button" class="ad-btn" onclick={() => void runDeviceBeepTest()}>Testar &lt;audio&gt;</button>
          <button type="button" class="ad-btn" onclick={() => (open = false)}>Fechar</button>
        </div>
      </header>

      <dl class="ad-grid">
        <dt>Iframe URL</dt>
        <dd>{snapshot.src}</dd>
        <dt>Atributo allow</dt>
        <dd>{snapshot.allow}</dd>
        <dt>Sandbox</dt>
        <dd>{snapshot.sandbox}</dd>
        <dt>Visibilidade CSS</dt>
        <dd>{snapshot.hiddenCss}</dd>
        <dt>Rect Iframe / Container</dt>
        <dd>{snapshot.iframeRect} / {snapshot.containerRect} (overflow: {snapshot.containerOverflow})</dd>
        <dt>CSP meta</dt>
        <dd>{snapshot.cspMeta}</dd>
        <dt>Spotify iFrame API</dt>
        <dd>
          API: {snapshot.spotifyApiLoaded ? "carregada" : "NÃO carregada"} · Controller: {snapshot.controllerReady
            ? "pronto"
            : "ausente"}
        </dd>
        <dt>playback_update</dt>
        <dd>
          isPaused={String(snapshot.isPaused)} · isBuffering={String(snapshot.isBuffering)} · pos={String(
            snapshot.positionMs,
          )}ms · dur={String(snapshot.durationMs)}ms · avançando={String(snapshot.positionAdvancing)}
        </dd>
        <dt>Outra aba ativa</dt>
        <dd>{snapshot.controllingOtherTab ? "SIM (esta aba pausada)" : "NÃO"}</dd>
        <dt>Teste &lt;audio&gt; CC0</dt>
        <dd>{snapshot.audioTestResult}</dd>
      </dl>
    </div>
  </div>
{/if}

<style>
  .ad-back {
    position: fixed;
    inset: 0;
    z-index: 120;
    background: rgba(7, 7, 11, 0.72);
    display: grid;
    place-items: center;
    padding: 16px;
  }

  .ad-panel {
    width: 100%;
    max-width: 620px;
    padding: 16px;
    border-radius: 8px;
    background: #111118;
    border: 1px solid rgba(139, 92, 246, 0.45);
    color: #e5e7eb;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ad-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }

  .ad-head h3 {
    margin: 2px 0 0;
    font-size: 15px;
    color: #ffffff;
  }

  .ad-mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10px;
    color: #a78bfa;
  }

  .ad-acts {
    display: flex;
    gap: 6px;
  }

  .ad-btn {
    padding: 5px 9px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 4px;
    background: #17171f;
    color: #e5e7eb;
    font-size: 11px;
    cursor: pointer;
  }

  .ad-grid {
    margin: 0;
    display: grid;
    grid-template-columns: 160px 1fr;
    gap: 6px 10px;
    font-size: 11.5px;
  }

  .ad-grid dt {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px;
    color: #9ca3af;
  }

  .ad-grid dd {
    margin: 0;
    word-break: break-all;
    color: #f3f4f6;
  }
</style>
