import type { Key } from "@/i18n";
import { Badge } from "@/protocol/ludra/v1/models_pb";

export type Emblem = { label: Key; shapes: [color: string, path: string][] };

export const emblems: Partial<Record<Badge, Emblem>> = {
  [Badge.PIONEER]: {
    label: "profile.badgePioneer",
    shapes: [
      ["#f0f1f7", "M1 10.5L8 3.5L18 2.5L23 8.5L16.5 7.8L9.5 8.4Z"],
      ["#c77dff", "M2.5 13L9.5 9.8L16.5 9.4L22 11.5L15.5 18.5L8.5 18.2Z"],
      ["#9b4fe0", "M2.5 13L22 11.5L15.5 18.5L8.5 18.2Z"],
      ["#0d0d0d", "M13 9.6L15 13.6L12.8 18.4L10.8 13.8Z"],
      ["#f0f1f7", "M8.5 20L15.5 20.3L19.5 17.5L16 22.5L11 22.8Z"],
    ],
  },
  [Badge.DEVELOPER]: {
    label: "profile.badgeDeveloper",
    shapes: [
      ["#ff6a3d", "M12.5 1L17.5 7.5L16.5 11L20.5 8.5L21 15.5L16.5 22.5L7.5 22.5L3 15.5L4.5 8L8 12L7.5 6.5Z"],
      ["#ffb02e", "M12.5 8L16.8 14L15.5 20L12 22.5L8.5 20L7.2 14.5L10.2 15.2Z"],
      ["#fff0b8", "M12 14L14.6 18.2L12 22L9.4 18.2Z"],
    ],
  },
  [Badge.BUG_HUNTER]: {
    label: "profile.badgeBugHunter",
    shapes: [
      ["#f6746b", "M0.8 3L7.8 7.5L11.8 15L10.2 23L6.8 15.8L3.2 9.8Z"],
      ["#f6746b", "M8.6 1L15.2 6.4L18.8 14.4L17.2 23.2L14 15.4L10.8 8.2Z"],
      ["#f6746b", "M16.6 2L22.2 6.2L24 13L22.4 20.4L20.6 13.4L18.4 8Z"],
      ["#ffc2bc", "M0.8 3L7.8 7.5L11.8 15L7.2 9Z"],
      ["#ffc2bc", "M8.6 1L15.2 6.4L18.8 14.4L14.6 7.8Z"],
      ["#ffc2bc", "M16.6 2L22.2 6.2L24 13L21 7.6Z"],
    ],
  },
  [Badge.ALPHA]: {
    label: "profile.badgeAlpha",
    shapes: [
      ["#30edc5", "M3.5 12.5L7 10.5L9.5 14L12.5 10L15 14L17.5 10.8L20.5 12.8L19.8 17.8L16 22.5L8 22.5L4.2 17.8Z"],
      ["#16b195", "M12.5 10L15 14L17.5 10.8L20.5 12.8L19.8 17.8L16 22.5L12 22.5Z"],
      ["#30edc5", "M7 7.5L9.5 3L13 1L16.8 4L18 7.8L15.2 6.8L13 9L10.8 6.2Z"],
      ["#c77dff", "M8.2 11.2L9.7 9.8L11 11.4L9.6 12.4Z"],
      ["#c77dff", "M14 11.4L15.3 9.8L16.8 11.2L15.4 12.4Z"],
    ],
  },
};
