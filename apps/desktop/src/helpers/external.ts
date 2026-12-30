import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

export const repositoryUrl = "https://github.com/ludragg/ludra";
export const newIssueUrl = `${repositoryUrl}/issues/new`;

export function openExternal(event: MouseEvent) {
  if (!isTauri()) {
    return;
  }

  event.preventDefault();
  const href = (event.currentTarget as HTMLAnchorElement).href;
  if (!href) {
    return;
  }
  void openUrl(href).catch(() => {});
}

export function openExternalUrl(url: string) {
  if (isTauri()) {
    void openUrl(url).catch(() => {});
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
