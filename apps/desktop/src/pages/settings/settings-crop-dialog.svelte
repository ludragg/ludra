<script lang="ts">
  import { untrack } from "svelte";
  import Button from "@/components/button/button.svelte";
  import { centered, cropArea, type Area } from "@/helpers/crop";
  import type { ImageKind, ImageSource } from "@/helpers/profile-image";
  import { t } from "@/i18n";
  import SettingsCropPreview from "./settings-crop-preview.svelte";
  import SettingsCropStage from "./settings-crop-stage.svelte";

  let { kind, source, onclose }: { kind: ImageKind; source: ImageSource; onclose: (area: Area | null) => void } =
    $props();

  const aspects: Record<ImageKind, number> = { photo: 1, banner: 280 / 170 };

  let framing = $state(untrack(() => centered(source.size)));

  const aspect = $derived(aspects[kind]);
  const area = $derived(cropArea(source.size, aspect, framing));

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onclose(null);
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="crop-dialog">
  <div class="crop-dialog__card" role="dialog" aria-modal="true" aria-labelledby="crop-dialog-title">
    <div class="crop-dialog__heading">
      <h2 id="crop-dialog-title" class="crop-dialog__title">
        {t(kind === "photo" ? "profile.cropPhoto" : "profile.cropBanner")}
      </h2>
      <span class="crop-dialog__hint">{t("profile.cropHint")}</span>
    </div>
    <div class="crop-dialog__body">
      <SettingsCropStage {kind} {source} {aspect} bind:framing />
      <SettingsCropPreview {kind} {source} {area} />
    </div>
    <div class="crop-dialog__actions">
      <Button theme="outline" size="small" onclick={() => onclose(null)}>{t("common.cancel")}</Button>
      <Button size="small" onclick={() => onclose(area)}>{t("profile.cropSave")}</Button>
    </div>
  </div>
</div>

<style>
  .crop-dialog {
    position: fixed;
    inset: 32px 0 0;
    z-index: 10;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.6);
  }

  .crop-dialog__card {
    width: 752px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    border: 1px solid var(--border-color);
    border-radius: 12px;
    background: var(--background-color);
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
  }

  .crop-dialog__heading {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .crop-dialog__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .crop-dialog__hint {
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
  }

  .crop-dialog__body {
    display: flex;
    align-items: flex-start;
    gap: 24px;
  }

  .crop-dialog__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
