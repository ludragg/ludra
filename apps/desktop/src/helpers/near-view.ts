const callbacks = new WeakMap<Element, () => void>();

let observer: IntersectionObserver | null = null;

function shared(): IntersectionObserver {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const callback = callbacks.get(entry.target);
          callbacks.delete(entry.target);
          observer?.unobserve(entry.target);
          callback?.();
        }
      }
    },
    { rootMargin: "800px 0px" },
  );
  return observer;
}

export function whenNearView(element: Element, callback: () => void): () => void {
  callbacks.set(element, callback);
  shared().observe(element);
  return () => {
    callbacks.delete(element);
    observer?.unobserve(element);
  };
}
