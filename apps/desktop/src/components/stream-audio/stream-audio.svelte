<script lang="ts">
  import { onDeviceChange, route } from "@/services/audio-devices";
  import { preferences } from "@/stores/preferences.svelte";

  let { stream, userId }: { stream: MediaStream | null; userId: string } = $props();

  let gain = $state<GainNode | null>(null);

  const volume = $derived(preferences.values.streamVolumes[userId] ?? 100);

  $effect(() => {
    if (!stream) {
      return;
    }
    const context = new AudioContext();
    const node = context.createGain();
    node.connect(context.destination);
    route(context, preferences.values.outputDevice);
    const unwatch = onDeviceChange(async () => {
      await route(context, preferences.values.outputDevice, true);
      context.resume().catch(() => undefined);
    });
    const player = new Audio();
    player.muted = true;
    let source: MediaStreamAudioSourceNode | null = null;
    const attach = () => {
      if (!source && stream.getAudioTracks().length > 0) {
        player.srcObject = new MediaStream(stream.getAudioTracks());
        player.play().catch(() => undefined);
        source = context.createMediaStreamSource(stream);
        source.connect(node);
      }
    };
    attach();
    stream.addEventListener("addtrack", attach);
    gain = node;
    return () => {
      unwatch();
      stream.removeEventListener("addtrack", attach);
      gain = null;
      player.srcObject = null;
      context.close().catch(() => undefined);
    };
  });

  $effect(() => {
    if (gain) {
      gain.gain.value = (preferences.values.outputVolume / 100) * (volume / 100);
    }
  });
</script>
