import type { Key } from "@/i18n";
import { Badge } from "@/protocol/ludra/v1/models_pb";

type Shape = [color: string, path: string, motion?: string];

type Emblem = { label: Key; parts: { motion?: string; shapes: Shape[] }[] };

export const emblems: Partial<Record<Badge, Emblem>> = {
  [Badge.PIONEER]: {
    label: "profile.badgePioneer",
    parts: [
      {
        motion: "eye-ball",
        shapes: [
          ["#c77dff", "M2.5 13L9.5 9.8L16.5 9.4L22 11.5L15.5 18.5L8.5 18.2Z"],
          ["#9b4fe0", "M2.5 13L22 11.5L15.5 18.5L8.5 18.2Z"],
          ["#0d0d0d", "M13 9.6L15 13.6L12.8 18.4L10.8 13.8Z", "eye-pupil"],
        ],
      },
      { motion: "eye-brow", shapes: [["#f0f1f7", "M1 10.5L8 3.5L18 2.5L23 8.5L16.5 7.8L9.5 8.4Z"]] },
      { motion: "eye-lid", shapes: [["#f0f1f7", "M8.5 20L15.5 20.3L19.5 17.5L16 22.5L11 22.8Z"]] },
    ],
  },
  [Badge.DEVELOPER]: {
    label: "profile.badgeDeveloper",
    parts: [
      {
        shapes: [
          [
            "#ff6a3d",
            "M12.5 1L17.5 7.5L16.5 11L20.5 8.5L21 15.5L16.5 22.5L7.5 22.5L3 15.5L4.5 8L8 12L7.5 6.5Z",
            "fire-out",
          ],
          ["#ffb02e", "M12.5 8L16.8 14L15.5 20L12 22.5L8.5 20L7.2 14.5L10.2 15.2Z", "fire-mid"],
          ["#fff0b8", "M12 14L14.6 18.2L12 22L9.4 18.2Z", "fire-in"],
        ],
      },
    ],
  },
  [Badge.BUG_HUNTER]: {
    label: "profile.badgeBugHunter",
    parts: [
      {
        motion: "bug",
        shapes: [
          ["#16b195", "M-3.4 1.2L-2 -1.6L-1.2 -1.2L-2.4 2ZM3.4 1.2L2 -1.6L1.2 -1.2L2.4 2Z"],
          ["#30edc5", "M-2.6 0L-1.4 -2.2L1.4 -2.2L2.6 0L1.2 2L-1.2 2Z"],
          ["#0d0d0d", "M-1.6 -0.6L-0.7 -1L-0.7 0.2ZM0.4 -0.6L1.3 -1L1.3 0.2Z"],
        ],
      },
      {
        motion: "claw-1",
        shapes: [
          ["#f6746b", "M0.8 3L7.8 7.5L11.8 15L10.2 23L6.8 15.8L3.2 9.8Z"],
          ["#ffc2bc", "M0.8 3L7.8 7.5L11.8 15L7.2 9Z"],
        ],
      },
      {
        motion: "claw-2",
        shapes: [
          ["#f6746b", "M8.6 1L15.2 6.4L18.8 14.4L17.2 23.2L14 15.4L10.8 8.2Z"],
          ["#ffc2bc", "M8.6 1L15.2 6.4L18.8 14.4L14.6 7.8Z"],
        ],
      },
      {
        motion: "claw-3",
        shapes: [
          ["#f6746b", "M16.6 2L22.2 6.2L24 13L22.4 20.4L20.6 13.4L18.4 8Z"],
          ["#ffc2bc", "M16.6 2L22.2 6.2L24 13L21 7.6Z"],
        ],
      },
      {
        shapes: [
          ["#30edc5", "M-1.2 1L0 -1.3L1.2 1Z", "shard shard-1"],
          ["#30edc5", "M-1.2 1L0 -1.3L1.2 1Z", "shard shard-2"],
          ["#30edc5", "M-1.2 1L0 -1.3L1.2 1Z", "shard shard-3"],
        ],
      },
    ],
  },
  [Badge.STARGAZER]: {
    label: "profile.badgeStargazer",
    parts: [
      {
        motion: "star-body",
        shapes: [
          ["#ffd23f", "M12 0L14.2 5.8L20.4 6.1L15.5 9.9L17.2 15.9L12 12.5L6.8 15.9L8.5 9.9L3.6 6.1L9.8 5.8Z"],
          ["#e09a1a", "M12 8.8L12 0L14.2 5.8Z", "star-f"],
          ["#e09a1a", "M12 8.8L20.4 6.1L15.5 9.9Z", "star-f star-f2"],
          ["#e09a1a", "M12 8.8L17.2 15.9L12 12.5Z", "star-f star-f3"],
          ["#e09a1a", "M12 8.8L6.8 15.9L8.5 9.9Z", "star-f star-f4"],
          ["#e09a1a", "M12 8.8L3.6 6.1L9.8 5.8Z", "star-f star-f5"],
        ],
      },
      {
        shapes: [
          ["#c77dff", "M2.2 11.4L6 15.6L9.4 17.6L12 23.4L6.2 21.2L3 17Z"],
          ["#9b4fe0", "M21.8 11.4L18 15.6L14.6 17.6L12 23.4L17.8 21.2L21 17Z"],
          ["#fff0b8", "M21 0.2L21.7 2.3L23.8 3L21.7 3.7L21 5.8L20.3 3.7L18.2 3L20.3 2.3Z", "star-glint star-g1"],
          ["#fff0b8", "M3 0.9L3.5 2.5L5.1 3L3.5 3.5L3 5.1L2.5 3.5L0.9 3L2.5 2.5Z", "star-glint star-g2"],
        ],
      },
    ],
  },
  [Badge.ALPHA]: {
    label: "profile.badgeAlpha",
    parts: [
      {
        motion: "egg-all",
        shapes: [
          ["#30edc5", "M3.5 12.5L7 10.5L9.5 14L12.5 10L15 14L17.5 10.8L20.5 12.8L19.8 17.8L16 22.5L8 22.5L4.2 17.8Z"],
          ["#16b195", "M12.5 10L15 14L17.5 10.8L20.5 12.8L19.8 17.8L16 22.5L12 22.5Z"],
          ["#30edc5", "M7 7.5L9.5 3L13 1L16.8 4L18 7.8L15.2 6.8L13 9L10.8 6.2Z", "egg-cap"],
          ["#c77dff", "M8.2 11.2L9.7 9.8L11 11.4L9.6 12.4Z", "egg-eyes"],
          ["#c77dff", "M14 11.4L15.3 9.8L16.8 11.2L15.4 12.4Z", "egg-eyes"],
        ],
      },
    ],
  },
};
