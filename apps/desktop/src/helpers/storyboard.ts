type StoryboardFrame = {
  url: string;
  width: number;
  height: number;
  columns: number;
  column: number;
  row: number;
};

export function storyboardFrame(spec: string, seconds: number, duration: number): StoryboardFrame | null {
  const [base, ...levels] = spec.split("|");
  if (!base?.startsWith("https://i.ytimg.com/") || !levels.length || duration <= 0) {
    return null;
  }
  const level = levels.length - 1;
  const [width, height, count, columns, rows, interval, name, signature] = levels[level].split("#");
  const frames = Number(count);
  const perSheet = Number(columns) * Number(rows);
  if (!frames || !perSheet || !name || !signature) {
    return null;
  }
  const step = Number(interval);
  const position = step > 0 ? (seconds * 1000) / step : (seconds / duration) * frames;
  const index = Math.min(frames - 1, Math.max(0, Math.floor(position)));
  const sheet = name.replace("$M", String(Math.floor(index / perSheet)));
  return {
    url: `${base.replace("$L", String(level)).replace("$N", sheet)}&sigh=${signature}`,
    width: Number(width),
    height: Number(height),
    columns: Number(columns),
    column: index % Number(columns),
    row: Math.floor((index % perSheet) / Number(columns)),
  };
}
