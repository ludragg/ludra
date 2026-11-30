# Design guide

How Ludra looks and behaves, and the rules a UI change has to follow. The goal is an app that feels calm, dark and
light on resources, inspired by [Hydra Launcher](https://github.com/hydralauncher/hydra) while keeping its own
identity.

## Workflow

### Small changes

A tweak to an existing screen (a label, a spacing, a color, an icon) goes straight into the pull request. Add a
before and after screenshot to the description.

### New screens and larger changes

1. **Open an issue first.** Describe the problem, where it shows up in the app, and attach your proposal. Any format
   works: an edited screenshot, an image from a design tool or a plain HTML page.
2. **Cover the states.** Show what happens when it is empty, loading, failing, disabled and hovered, and how it looks
   in the smallest window (820x560).
3. **Wait for approval.** A maintainer reviews it in the issue and posts the final version there. Start coding only
   after that, so no work is lost.

### Building it

1. **Match it exactly.** Copy the wording, sizes and every state from the approved design. If something is missing,
   ask in the issue instead of inventing it.
2. **Rebuild, don't paste.** Write the screen in Svelte with the tokens below. Never paste HTML or inline styles from
   a mockup.
3. **Link the issue** in the pull request and add screenshots of the result.

## Tokens

All tokens live in [`apps/desktop/src/styles/globals.css`](../apps/desktop/src/styles/globals.css). Use the variable,
never the raw value.

### Colors

| Token                     | Value              | Use                                   |
| ------------------------- | ------------------ | ------------------------------------- |
| `--background-color`      | `#121212`          | App background, menus and popovers    |
| `--dark-background-color` | `#0d0d0d`          | Sidebars, inputs, cards               |
| `--muted-color`           | `#f0f1f7`          | Titles, names, primary text           |
| `--body-color`            | `#d0d1d7`          | Message text and body copy            |
| `--subtle-color`          | `#8e919b`          | Hints, timestamps, secondary labels   |
| `--border-color`          | white 8%           | Borders and dividers                  |
| `--surface-color`         | white 4%           | Raised areas and soft hover           |
| `--active-color`          | white 10%          | Selected rows and pressed buttons     |
| `--hover-color`           | white 15%          | Strong hover                          |
| `--brand-color`           | `#c77dff` (orchid) | Accents, links, mentions, checks      |
| `--neon-color`            | `#dc8cff`          | The "@" mention indicator only        |
| `--on-brand-color`        | `#0d0d0d`          | Text on brand or light buttons        |
| `--success-color`         | `#1c9749`          | Online, answer call, success messages |
| `--away-color`            | `#ffc107`          | Away status                           |
| `--warning-color`         | `#ffc107`          | Connecting and warnings               |
| `--error-color`           | `#e11d48`          | Errors                                |
| `--danger-color`          | `#801d1e`          | Destructive buttons                   |

The theme is dark only. Main panels use a vertical gradient from `#121212` at the top to `#0d0d0d` halfway down
(`linear-gradient(0deg, #0d0d0d 50%, #121212)`). Text selection is the brand color at 35%.

### Type

- **Space Grotesk** (`--font-display`) for the brand, screen titles, names in headers and notifications.
- **Noto Sans** (`--font-body`) for everything else.
- Sizes: `--body-font-size` 14 px, `--hint-font-size` 13 px, `--small-font-size` 12 px, `--tiny-font-size` 11 px.
- Section headings in settings are uppercase, 12 px, weight 600, `letter-spacing: 0.04em`, in `--subtle-color`.

### Spacing and shape

- The spacing unit is 8 px (`--spacing-unit`); page edges use `--page-gutter` (24 px).
- Corners: 4 px for rows, 6 px for buttons and menu items, 8 px for inputs and menus, 12 px for cards.
- Disabled elements use `--disabled-opacity`; pressed buttons use `--active-opacity`.

## Layout

- **The page never scrolls.** Every screen scrolls inside itself, so the title bar always stays on screen. Large
  containers use `overflow: clip`.
- **Design for the smallest window.** The minimum window is 820x560; everything, including dialogs and a tall call
  panel, must fit there.
- **No layout jumps.** Reserve space for things that appear later (badges, errors, status lines) instead of pushing
  content around.

## Patterns

### Buttons and focus

- Use the shared `Button` component (`primary`, `outline`, `dark`, `danger`; `medium` or `small`).
- Buttons indicate keyboard focus through their tooltip, which appears right away on focus, rather than an outline.
  Inputs show focus with a lighter border.

### Tooltips

Never use the native `title` attribute. Put the text in `data-tooltip`; the app tooltip shows it after 400 ms on hover,
or right away on keyboard focus. Icon-only buttons always have both `aria-label` and `data-tooltip`.

### Menus, popovers and dialogs

- Menus and popovers: `--background-color` or `--dark-background-color`, 1 px `--border-color`, 8 px corners, a soft
  dark shadow, 6 px inner padding. They close on Escape, on a click outside and after an action.
- Popovers open next to what triggered them, so the rest of the app stays visible and usable.
- A destructive action asks for confirmation once (see the delete message dialog).

### People

- **Avatars** are round everywhere except the profile card and call tiles with a camera on, which use rounded squares.
- **Animated photos** stay still and play only while the pointer is over that person's row or card (the area that gets
  lighter on hover), over the name next to the photo where there is no row, or while the person is speaking in a call.
  The profile card always plays. Use `helpers/hover.svelte.ts` for new person rows.
- **Status dots**: Online green, Away yellow, Busy `#f6746b`, Invisible a gray ring, Offline gray.
- **Clicking a photo or name opens the profile card.** The card is always the same size and the same everywhere.

### Text and copy

- Every string goes in both `i18n/pt.ts` and `i18n/en.ts`. Portuguese is the default; write it naturally, not as a
  translation.
- Short and plain: say what happened and what to do, in everyday words.
- Prefer readable phrases over symbol-separated fragments ("Chamada de voz de 22 segundos",
  "31,4MB direto do PC de X").
- Sizes are written without a space before the unit (`31,4MB`, `8,4MB/s`), so they stay together on one line.

### Media

- Never put an original photo in a list; use the reduced renditions.
- Censored media is blurred for everyone, with a "Remover censura" button, and reveals only while that screen is open.

## Principles

- **Flat and quiet.** Depth comes from the background shades and borders, not from decorative shadows or glows. Menus
  keep a soft shadow only to separate them from what is behind.
- **Its own identity.** Ludra borrows good ideas from other apps but doesn't copy their layouts. The left rail is
  reserved for future communities; conversations and groups live in the sidebar.
- **Little chrome.** Indicators stay small and light (the "@" mention mark is just the glyph, profile badges are just
  icons). Explanations go where people look for them, such as the badge list in Settings, not on every card.
- **Helpful, not hidden.** Tips can be closed for the moment but come back when they are relevant again.

Changes that go against these principles should be discussed with a maintainer before the pull request.

## Checklist before a UI pull request

- [ ] The screen matches the approved design, including every state, and the pull request links its issue.
- [ ] Only tokens from `globals.css`, no raw colors or font sizes.
- [ ] Works at 820x560 without scrolling the page.
- [ ] New strings exist in Portuguese and English.
- [ ] Tooltips use `data-tooltip`, icon buttons have `aria-label`.
- [ ] `npm run format:check`, `npm run check` and `npm run build` pass in `apps/desktop`.
