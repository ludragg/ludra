<script lang="ts">
  import { onDeviceChange, route } from "@/services/audio-devices";
  import { createLimiter, volumeGain } from "@/services/volume-boost";
  import { preferences } from "@/stores/preferences.svelte";

  let { stream, userId }: { stream: MediaStream | null; userId: string } = $props();

  let output = $state.raw<{ gain: GainNode; limiter: DynamicsCompressorNode } | null>(null);

  const volume = $derived(preferences.values.streamVolumes[userId] ?? 100);

  $effect(() => {
    if (!stream) {
      return;
    }
    const context = new AudioContext();
    const node = context.createGain();
    const limiter = createLimiter(context);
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
    output = { gain: node, limiter };
    return () => {
      unwatch();
      stream.removeEventListener("addtrack", attach);
      output = null;
      player.srcObject = null;
      context.close().catch(() => undefined);
    };
  });

  $effect(() => {
    if (!output) {
      return;
    }
    const { gain, limiter } = output;
    const level = (preferences.values.outputVolume / 100) * volumeGain(volume);
    gain.gain.value = level;
    gain.disconnect();
    gain.connect(level > 1 ? limiter : gain.context.destination);
  });
</script>
