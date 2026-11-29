<script lang="ts">
  import { ludraMusicStore } from "@/stores/ludra-music.svelte";

  const pending = $derived(ludraMusicStore.pendingConsentService);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape" && pending) {
      ludraMusicStore.declineServiceConsent();
    }
  }
</script>

<svelte:window onkeydown={onKeyDown} />

{#if pending}
  <div class="mc-back" role="presentation">
    <div class="mc-modal" role="dialog" aria-modal="true" aria-labelledby="mc-title">
      <span class="mc-mono">OUVINDO JUNTO · {pending.label}</span>
      <h2 id="mc-title">Usar sua conta do {pending.label}</h2>
      <p class="mc-body">
        Para ouvir {pending.label} aqui, você precisa estar logado nele neste navegador. Com Premium, a faixa toca inteira.
        Sem Premium, você ouve prévias de 30 segundos.
      </p>
      <p class="mc-note">
        O Ludra nunca pede sua senha nem guarda tokens — o login acontece direto no player oficial do {pending.label}.
      </p>
      <div class="mc-acts">
        <button type="button" class="mc-outline" onclick={() => ludraMusicStore.declineServiceConsent()}>
          Agora não
        </button>
        <button type="button" class="mc-primary" onclick={() => ludraMusicStore.confirmServiceConsent(pending.id)}>
          Entendi, ouvir junto
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .mc-back {
    position: fixed;
    inset: 0;
    z-index: 110;
    background: rgba(7, 7, 11, 0.72);
    display: grid;
    place-items: center;
    padding: 16px;
  }

  .mc-modal {
    width: 100%;
    max-width: 440px;
    padding: 20px;
    border-radius: 8px;
    background: #12121a;
    border: 1px solid rgba(139, 92, 246, 0.4);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.8);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .mc-mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px;
    letter-spacing: 0.08em;
    color: #a78bfa;
  }

  .mc-modal h2 {
    margin: 0;
    font-size: 17px;
    color: #ffffff;
  }

  .mc-body {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: #e5e7eb;
  }

  .mc-note {
    margin: 0;
    font-size: 11.5px;
    color: #9ca3af;
  }

  .mc-acts {
    margin-top: 6px;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .mc-outline {
    padding: 8px 14px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 5px;
    background: transparent;
    color: #d1d5db;
    font-size: 12.5px;
    cursor: pointer;
  }

  .mc-primary {
    padding: 8px 16px;
    border: 0;
    background: #8b5cf6;
    color: #ffffff;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    clip-path: polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 0 100%);
  }
</style>
