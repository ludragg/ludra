<script lang="ts">
  import VolumeMenu from "@/components/volume-menu/volume-menu.svelte";
  import { t } from "@/i18n";
  import type { User } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall } from "@/stores/group-call.svelte";
  import { profiles } from "@/stores/profiles.svelte";

  let { user, x, y, onclose }: { user: User; x: number; y: number; onclose: () => void } = $props();

  const latency = $derived.by(() => {
    if (user.id === chat.user?.id) {
      return undefined;
    }
    return groupCall.latencies[user.id] ?? null;
  });

  function view() {
    profiles.showAt(user, x, y);
    onclose();
  }

  function change(percent: number) {
    groupCall.setPeerVolume(user.id, percent);
  }
</script>

<VolumeMenu
  id="user-volume"
  label={t("call.userVolume", { name: user.username })}
  value={groupCall.peerVolume(user.id)}
  {latency}
  {x}
  {y}
  onchange={change}
  onprofile={view}
  {onclose}
/>
