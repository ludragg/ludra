export type VideoPoster = { url: string; width: number; height: number; duration: number };

const maxWidth = 720;
const timeoutMs = 15_000;
const kept = 32;
const posters = new Map<string, Promise<VideoPoster | null>>();
let queue: Promise<unknown> = Promise.resolve();

export function videoPoster(source: string): Promise<VideoPoster | null> {
  const known = posters.get(source);
  if (known) {
    posters.delete(source);
    posters.set(source, known);
    return known;
  }
  const poster = queue.then(() => capture(source));
  queue = poster;
  posters.set(source, poster);
  void poster.then((done) => {
    if (!done && posters.get(source) === poster) {
      posters.delete(source);
    }
  });
  for (const [oldest, entry] of posters) {
    if (posters.size <= kept) {
      break;
    }
    posters.delete(oldest);
    void entry.then((dropped) => dropped && URL.revokeObjectURL(dropped.url));
  }
  return poster;
}

export function trackPoster(source: () => string | null | undefined) {
  let poster = $state<VideoPoster | null>(null);
  $effect(() => {
    const current = source();
    poster = null;
    if (!current) {
      return;
    }
    let alive = true;
    void videoPoster(current).then((done) => {
      if (alive) {
        poster = done;
      }
    });
    return () => {
      alive = false;
    };
  });
  return {
    get current() {
      return poster;
    },
  };
}

function capture(source: string): Promise<VideoPoster | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const timer = window.setTimeout(() => finish(null), timeoutMs);

    function finish(poster: VideoPoster | null) {
      window.clearTimeout(timer);
      video.onloadedmetadata = video.onseeked = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      resolve(poster);
    }

    video.crossOrigin = "anonymous";
    video.muted = true;
    video.preload = "auto";
    video.onerror = () => finish(null);
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(0.1, (video.duration || 0) / 2);
    };
    video.onseeked = () => {
      const { videoWidth, videoHeight, duration } = video;
      if (!videoWidth || !videoHeight) {
        finish(null);
        return;
      }
      const width = Math.min(videoWidth, maxWidth);
      const height = Math.max(1, Math.round((width * videoHeight) / videoWidth));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      try {
        canvas.getContext("2d")?.drawImage(video, 0, 0, width, height);
      } catch {
        finish(null);
        return;
      }
      canvas.toBlob(
        (blob) => {
          canvas.width = canvas.height = 0;
          finish(blob ? { url: URL.createObjectURL(blob), width: videoWidth, height: videoHeight, duration } : null);
        },
        "image/jpeg",
        0.85,
      );
    };
    video.src = source;
  });
}
