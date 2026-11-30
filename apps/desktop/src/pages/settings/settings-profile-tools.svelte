<script lang="ts">
  import { t } from "@/i18n";

  let {
    kind,
    present,
    label,
    removeLabel,
    disabled,
    onpick,
    onremove,
  }: {
    kind: "photo" | "banner";
    present: boolean;
    label: string;
    removeLabel: string;
    disabled: boolean;
    onpick: () => void;
    onremove: () => void;
  } = $props();
</script>

<div class="profile-tools profile-tools--{kind}">
  <button
    type="button"
    class="profile-tools__button"
    data-tooltip={t("profile.imageRules")}
    {disabled}
    onclick={onpick}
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
      {#if kind === "photo"}
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
        <circle cx="12" cy="13" r="4" />
      {:else}
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="M21 15l-5-5L5 21" />
      {/if}
    </svg>
    {label}
  </button>
  {#if present}
    <button
      type="button"
      class="profile-tools__button profile-tools__button--icon"
      aria-label={removeLabel}
      data-tooltip={removeLabel}
      {disabled}
      onclick={onremove}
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
        <path d="M3 6h18" />
        <path d="M8 6V4h8v2" />
        <path d="M19 6l-1 14H6L5 6" />
      </svg>
    </button>
  {/if}
</div>

<style>
  .profile-tools {
    position: absolute;
    display: flex;
    gap: 6px;
  }

  .profile-tools--photo {
    top: 42px;
    left: 93px;
  }

  .profile-tools--banner {
    top: -13px;
    left: 12px;
  }

  .profile-tools__button {
    height: 26px;
    padding: 0 8px;
    display: flex;
    align-items: center;
    gap: 5px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 8px;
    background: var(--dark-background-color);
    color: var(--muted-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    white-space: nowrap;
    transition: background ease 0.1s;
  }

  .profile-tools__button:hover:not(:disabled) {
    background: #262626;
  }

  .profile-tools__button:disabled {
    color: var(--subtle-color);
  }

  .profile-tools__button svg {
    width: 14px;
    flex: none;
  }

  .profile-tools__button--icon {
    width: 26px;
    padding: 0;
    justify-content: center;
  }
</style>
