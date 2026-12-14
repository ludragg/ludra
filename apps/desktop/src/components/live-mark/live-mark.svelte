<script lang="ts">
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
</script>

<span class="live-mark" role="img" aria-label={t("screen.live")} data-tooltip={t("screen.live")}>
  <CallIcon name="live" />
</span>

<style>
  .live-mark {
    width: 14px;
    height: 14px;
    flex: none;
    display: grid;
    color: var(--error-color);
  }
</style>
