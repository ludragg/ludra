let day = $state(new Date().toDateString());

function scheduleMidnight() {
  const next = new Date();
  next.setHours(24, 0, 1, 0);
  window.setTimeout(() => {
    day = new Date().toDateString();
    scheduleMidnight();
  }, next.getTime() - Date.now());
}

if (typeof window !== "undefined") {
  scheduleMidnight();
}

export const calendar = {
  get day() {
    return day;
  },
};
