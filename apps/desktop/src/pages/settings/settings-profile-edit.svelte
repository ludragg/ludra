<script lang="ts">
  import { t } from "@/i18n";

  let {
    kind,
    present,
    busy,
    label,
    removeLabel,
    disabled,
    onpick,
    onremove,
  }: {
    kind: "photo" | "banner";
    present: boolean;
    busy: boolean;
    label: string;
    removeLabel: string;
    disabled: boolean;
    onpick: () => void;
    onremove: () => void;
  } = $props();
</script>

<div class="profile-edit profile-edit--{kind}" class:profile-edit--busy={busy}>
  <button type="button" class="profile-edit__pick" aria-label={label} {disabled} onclick={onpick}>
    <span
      class="profile-edit__mark"
      class:profile-edit__mark--paired={present && !busy}
      data-tooltip={busy ? undefined : t("profile.imageRules")}
    >
      {#if busy}
        {label}
      {:else}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 20h4L19 9l-4-4L4 16z" />
          <path d="m13.5 6.5 4 4" />
        </svg>
      {/if}
    </span>
  </button>
  {#if present && !busy}
    <button
      type="button"
      class="profile-edit__remove"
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
  .profile-edit {
    position: absolute;
    inset: 0;
  }

  .profile-edit--photo {
    inset: 3px;
  }

  .profile-edit__pick {
    position: absolute;
    inset: 0;
    width: 100%;
    padding: 0;
    display: flex;
    justify-content: center;
    align-items: center;
    border: 0;
    background: rgba(0, 0, 0, 0.5);
    color: #ffffff;
    opacity: 0;
    transition: opacity ease 0.15s;
  }

  .profile-edit--banner .profile-edit__pick {
    height: 66px;
    bottom: auto;
    box-sizing: content-box;
    padding-bottom: 104px;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.55) 30%, transparent);
  }

  .profile-edit--photo .profile-edit__pick {
    border-radius: 29px;
  }

  .profile-edit:hover .profile-edit__pick,
  .profile-edit__pick:focus-visible,
  .profile-edit--busy .profile-edit__pick {
    opacity: 1;
  }

  .profile-edit__mark {
    padding: 3px;
    display: flex;
    transition: color ease 0.1s;
    font-size: var(--tiny-font-size);
    font-weight: 600;
  }

  .profile-edit__pick:not(:disabled) .profile-edit__mark:hover {
    color: var(--success-color);
  }

  .profile-edit__mark--paired {
    margin-right: 22px;
  }

  .profile-edit__mark svg {
    width: 15px;
    height: 15px;
  }

  .profile-edit__remove {
    position: absolute;
    left: 50%;
    width: 22px;
    height: 22px;
    padding: 3px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: #ffffff;
    opacity: 0;
    transition: opacity ease 0.15s;
  }

  .profile-edit--banner .profile-edit__remove {
    top: 22px;
  }

  .profile-edit--photo .profile-edit__remove {
    top: calc(50% - 11px);
  }

  .profile-edit__remove svg {
    width: 15px;
    height: 15px;
  }

  .profile-edit:hover .profile-edit__remove,
  .profile-edit__remove:focus-visible {
    opacity: 1;
  }

  .profile-edit__remove:hover:not(:disabled) {
    color: #f6746b;
  }
</style>
