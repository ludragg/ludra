(() => {
  const params = new URLSearchParams(location.search);
  const mode = params.get("ludra");
  if (
    location.hostname !== "www.youtube-nocookie.com" ||
    !location.pathname.startsWith("/embed/") ||
    (mode !== "watch" && mode !== "music")
  ) {
    return;
  }

  const volume = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume");
  const asked = new WeakMap();
  let volumeScale = 1;
  Object.defineProperty(HTMLMediaElement.prototype, "volume", {
    configurable: true,
    enumerable: true,
    get() {
      return asked.has(this) ? asked.get(this) : volume.get.call(this);
    },
    set(value) {
      asked.set(this, value);
      volume.set.call(this, Math.min(1, Math.max(0, value * volumeScale)));
    },
  });

  function scaleVolume(value) {
    if (!Number.isFinite(value) || value <= 0 || value > 1) {
      return;
    }
    volumeScale = value;
    for (const element of document.querySelectorAll("video, audio")) {
      element.volume = asked.has(element) ? asked.get(element) : 1;
    }
  }

  const routes = new WeakMap();
  let mixer = null;
  let boost = 1;

  function route(element) {
    let gain = routes.get(element);
    if (!gain) {
      mixer ??= new AudioContext();
      const source = mixer.createMediaElementSource(element);
      gain = mixer.createGain();
      const limiter = new DynamicsCompressorNode(mixer, {
        threshold: -3,
        knee: 0,
        ratio: 20,
        attack: 0.003,
        release: 0.25,
      });
      source.connect(gain).connect(limiter).connect(mixer.destination);
      routes.set(element, gain);
    }
    return gain;
  }

  function applyBoost() {
    for (const element of document.querySelectorAll("video, audio")) {
      if (boost > 1 || routes.has(element)) {
        try {
          route(element).gain.value = boost;
        } catch {}
      }
    }
    if (mixer && mixer.state !== "running") {
      mixer.resume().catch(() => {});
    }
  }

  setInterval(() => {
    if (boost > 1) {
      applyBoost();
    }
  }, 1000);

  addEventListener("message", (event) => {
    const data = event.data;
    if (event.source === window.parent && data?.source === "ludra" && data.type === "volume") {
      scaleVolume(Number(data.value));
      const wanted = Number(data.boost);
      boost = Number.isFinite(wanted) ? Math.min(Math.max(wanted, 1), 4) : 1;
      applyBoost();
    }
  });

  if (mode === "music") {
    const quiet = () => {
      const node = document.createElement("style");
      node.textContent = "#movie_player,video{visibility:hidden!important}";
      document.documentElement.appendChild(node);
    };
    if (document.documentElement) {
      quiet();
    } else {
      addEventListener("DOMContentLoaded", quiet);
    }
    let lowered = "";
    setInterval(() => {
      const target = document.getElementById("movie_player");
      const id = target?.getVideoData?.().video_id;
      if (!id || id === lowered || !target.getAvailableQualityLevels?.().length) {
        return;
      }
      lowered = id;
      target.setPlaybackQualityRange("tiny", "tiny");
    }, 1000);
    return;
  }

  const hidden = [
    "#movie_player > :not(.html5-video-container):not(.ytp-caption-window-container)",
    "html:not([data-ludra-captions]) .ytp-caption-window-container",
    "#player-controls",
    "#global-loader",
    "ytm-custom-control",
    "cued-overlay",
    "video-cover",
    "player-user-edu-tooltip",
  ];
  const levels = ["highres", "hd2160", "hd1440", "hd1080", "hd720", "large", "medium", "small", "tiny"];
  const edgeMargin = 3;
  const widestMargin = 10;
  const catchUpSlack = 1;
  const catchUpRate = 1.08;
  const cushionSlack = 0.75;
  const cushionRate = 0.95;
  const jumpSlack = 6;
  const jumpCooldownMs = 10000;
  const settleMs = 4000;
  const steadyMs = 120000;
  const watched = new WeakSet();
  let margin = edgeMargin;
  let jumpedAt = 0;
  let stalledAt = 0;
  let started = "";
  let wanted = "auto";
  let applied = "";
  let caption = "";
  let appliedCaption = "";

  const style = () => {
    const node = document.createElement("style");
    node.textContent = `${hidden.join(",")}{display:none!important}`;
    document.documentElement.appendChild(node);
  };

  if (document.documentElement) {
    style();
  } else {
    addEventListener("DOMContentLoaded", style);
  }

  const player = () => document.getElementById("movie_player");

  let judged = "";
  function judge() {
    const target = player();
    const id = target?.getVideoData?.().video_id;
    if (!id || id === judged) {
      return;
    }
    const response = target.getPlayerResponse?.();
    const status = response?.playabilityStatus;
    if (!status?.status || response.videoDetails?.videoId !== id) {
      return;
    }
    judged = id;
    parent.postMessage(
      {
        source: "ludra-playability",
        videoId: id,
        playable: status.status === "OK" && status.playableInEmbed !== false,
      },
      "*",
    );
  }
  setInterval(judge, 250);

  function applyQuality(target) {
    const available = target.getAvailableQualityLevels();
    if (!available.length) {
      return;
    }
    let level = "auto";
    if (wanted !== "auto") {
      const from = levels.indexOf(wanted);
      level = levels.slice(from).find((name) => available.includes(name)) ?? "auto";
    }
    const key = `${target.getVideoData().video_id} ${level}`;
    if (key === applied) {
      return;
    }
    applied = key;
    target.setPlaybackQualityRange(level, level);
  }

  function applyCaptions(target) {
    const key = `${target.getVideoData().video_id} ${caption}`;
    if (key === appliedCaption) {
      return;
    }
    if (!caption) {
      appliedCaption = key;
      target.unloadModule("captions");
      return;
    }
    target.loadModule("captions");
    const track = target.getOption("captions", "tracklist", { includeAsr: true })?.find((item) => item.vss_id === caption);
    if (track) {
      appliedCaption = key;
      target.setOption("captions", "track", track);
    }
  }

  const bufferedEnd = (video) => (video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0);
  const isLive = () => !!player()?.getVideoData?.().isLive;

  function watchStalls(video) {
    if (watched.has(video)) {
      return;
    }
    watched.add(video);
    video.addEventListener("waiting", () => {
      if (isLive() && !video.seeking && jumpedAt > 0 && Date.now() - jumpedAt > settleMs) {
        margin = Math.min(widestMargin, margin + 1);
        stalledAt = Date.now();
        video.playbackRate = 1;
      }
    });
  }

  function chase(target, video, ahead) {
    if (video.paused || video.seeking) {
      return;
    }
    const now = Date.now();
    const id = target.getVideoData().video_id;
    if (started !== id) {
      started = id;
      jumpedAt = now - jumpCooldownMs + settleMs;
      target.seekToLiveHead?.();
      return;
    }
    if (margin > edgeMargin && now - stalledAt > steadyMs) {
      margin = Math.max(edgeMargin, margin - 0.5);
      stalledAt = now;
    }
    if (ahead > margin + jumpSlack && now - jumpedAt >= jumpCooldownMs) {
      jumpedAt = now;
      video.currentTime = bufferedEnd(video) - margin;
      return;
    }
    let rate = video.playbackRate;
    if (ahead > margin + catchUpSlack) {
      rate = catchUpRate;
    } else if (ahead < margin - cushionSlack) {
      rate = cushionRate;
    } else if ((rate > 1 && ahead <= margin) || (rate < 1 && ahead >= margin)) {
      rate = 1;
    }
    if (rate !== video.playbackRate) {
      video.playbackRate = rate;
    }
  }

  function report() {
    const target = player();
    const video = document.querySelector("video");
    if (!target?.getAvailableQualityLevels || !video) {
      return;
    }
    applyQuality(target);
    applyCaptions(target);
    const response = target.getPlayerResponse?.();
    const tracks = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const live = isLive();
    const ahead = Math.max(0, bufferedEnd(video) - video.currentTime);
    if (live) {
      watchStalls(video);
      chase(target, video, ahead);
    }
    parent.postMessage(
      {
        source: "ludra-frame",
        videoId: target.getVideoData().video_id,
        captions: tracks.map((track) => ({
          id: track.vssId,
          name: track.name?.simpleText ?? track.name?.runs?.[0]?.text ?? track.languageCode,
        })),
        storyboard: response?.storyboards?.playerStoryboardSpecRenderer?.spec ?? "",
        live,
        levels: target.getAvailableQualityLevels().filter((name) => name !== "auto"),
      },
      "*",
    );
  }

  addEventListener("message", (event) => {
    const data = event.data;
    if (event.source !== window.parent || !data || data.source !== "ludra") {
      return;
    }
    if (data.type === "quality") {
      wanted = data.value;
      applied = "";
      report();
    }
    if (data.type === "captions") {
      caption = data.value;
      appliedCaption = "";
      document.documentElement.toggleAttribute("data-ludra-captions", !!caption);
      report();
    }
  });

  setInterval(report, 1000);
})();
