<script lang="ts">
  type CallIconName =
    | "phone"
    | "hangUp"
    | "mic"
    | "micOff"
    | "headphones"
    | "headphonesOff"
    | "signal"
    | "dash"
    | "screen"
    | "camera"
    | "music"
    | "video"
    | "live"
    | "media"
    | "blocked"
    | "speaker"
    | "speakerLoud"
    | "speakerOff";

  let { name }: { name: CallIconName } = $props();

  const phone =
    "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z";
  const headphones = [
    "M3 18v-6a9 9 0 0 1 18 0v6",
    "M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z",
  ];

  const speaker = ["M11 5 6 9H2v6h4l5 4V5z", "M15.54 8.46a5 5 0 0 1 0 7.07"];

  const paths: Record<CallIconName, string[]> = {
    speaker,
    speakerLoud: [...speaker, "M19.07 4.93a10 10 0 0 1 0 14.14"],
    speakerOff: [speaker[0], "m23 9-6 6M17 9l6 6"],
    phone: [phone],
    hangUp: [phone],
    mic: ["M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v4M8 23h8"],
    micOff: [
      "M1 1l22 22",
      "M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6",
      "M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23",
      "M12 19v4M8 23h8",
    ],
    headphones,
    headphonesOff: [...headphones, "M1 1l22 22"],
    signal: ["M2 20h.01", "M7 20v-4", "M12 20v-8", "M17 20V8"],
    dash: ["M5 12h14"],
    screen: ["M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M8 21h8M12 17v4"],
    camera: [
      "m16 13 5.22 3.48a.5.5 0 0 0 .78-.42V7.87a.5.5 0 0 0-.75-.43L16 10.5",
      "M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
    ],
    live: [
      "M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
      "M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4",
      "M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2",
    ],
    media: [
      "M7.5 2.5h9M5 6h14",
      "M5.5 9.5h13a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z",
      "M10.5 13l4 2.5-4 2.5z",
    ],
    blocked: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "m4.93 4.93 14.14 14.14"],
    music: ["M9 18V5l12-2v13", "M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z", "M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"],
    video: [
      "M6 4.5h12a3.5 3.5 0 0 1 3.5 3.5v8a3.5 3.5 0 0 1-3.5 3.5H6A3.5 3.5 0 0 1 2.5 16V8A3.5 3.5 0 0 1 6 4.5z",
      "M10 9l5 3-5 3z",
    ],
  };
</script>

<svg
  class="call-icon"
  class:call-icon--hang-up={name === "hangUp"}
  viewBox={name === "music" ? "1.5 0 24 24" : "0 0 24 24"}
  fill="none"
  stroke="currentColor"
  stroke-width={name === "signal" ? 2.4 : 2}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each paths[name] as path (path)}
    <path d={path} />
  {/each}
</svg>

<style>
  .call-icon {
    display: block;
    width: 100%;
    height: 100%;
  }

  .call-icon--hang-up {
    transform: rotate(135deg);
  }
</style>
