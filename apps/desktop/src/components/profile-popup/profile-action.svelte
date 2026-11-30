<script lang="ts">
  type Icon = "message" | "call" | "more" | "add" | "accept" | "cancel" | "unblock" | "edit";

  let {
    icon,
    label,
    description,
    menu = false,
    disabled = false,
    onclick,
  }: {
    icon: Icon;
    label: string;
    description?: string;
    menu?: boolean;
    disabled?: boolean;
    onclick: (button: HTMLElement) => void;
  } = $props();

  const paths: Record<Icon, string[]> = {
    message: ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"],
    call: [
      "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
    ],
    more: ["M5 12h.01M12 12h.01M19 12h.01"],
    add: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z", "M19 8v6M22 11h-6"],
    accept: ["M5 12l5 5L20 7"],
    cancel: ["M6 6l12 12M18 6L6 18"],
    unblock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M4.93 4.93l14.14 14.14"],
    edit: ["M12 20h9", "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"],
  };
</script>

<button
  class="profile-action"
  class:profile-action--more={icon === "more"}
  aria-label={description}
  aria-haspopup={menu ? "menu" : undefined}
  {disabled}
  onclick={(event) => onclick(event.currentTarget)}
>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#each paths[icon] as path (path)}
      <path d={path} />
    {/each}
  </svg>
  <span>{label}</span>
</button>

<style>
  .profile-action {
    min-width: 0;
    height: 50px;
    flex: 1 1 0;
    padding: 0 4px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    border: 0;
    background: transparent;
    color: var(--body-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    white-space: nowrap;
    transition: background ease 0.1s;
  }

  .profile-action:not(:first-child) {
    border-left: 1px solid var(--border-color);
  }

  .profile-action:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.06);
    color: var(--muted-color);
  }

  .profile-action:disabled {
    opacity: var(--disabled-opacity);
  }

  .profile-action svg {
    width: 18px;
    height: 18px;
    flex: none;
  }

  .profile-action--more svg {
    stroke-width: 3;
  }
</style>
