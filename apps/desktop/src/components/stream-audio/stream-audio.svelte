<script lang="ts">
  import { loudness } from "@/helpers/loudness";
  import { acquireOutput, releaseOutput, useOutputDevice } from "@/services/audio-output";
  import { createLimiter, volumeGain } from "@/services/volume-boost";
  import { preferences } from "@/stores/preferences.svelte";

  let { stream, userId }: { stream: MediaStream | null; userId: string } = $props();

  let output = $state.raw<{ gain: GainNode; limiter: DynamicsCompressorNode } | null>(null);

  const volume = $derived(preferences.values.streamVolumes[userId] ?? 100);

  $effect(() => {
    if (!stream) {
      return;
    }
    const context = acquireOutput();
    const node = context.createGain();
    const limiter = createLimiter(context);
    void useOutputDevice(preferences.values.outputDevice);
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
      stream.removeEventListener("addtrack", attach);
      output = null;
      player.srcObject = null;
      source?.disconnect();
      node.disconnect();
      limiter.disconnect();
      releaseOutput();
    };
  });

  $effect(() => {
    if (!output) {
      return;
    }
    const { gain, limiter } = output;
    const level =
      (preferences.values.outputVolume / 100) * (volume <= 100 ? loudness(volume / 100) : volumeGain(volume));
    gain.gain.value = level;
    gain.disconnect();
    gain.connect(level > 1 ? limiter : gain.context.destination);
  });
</script>
