<script lang="ts">
  // The popup shown by right-clicking a track or pattern: rename it or delete
  // it. It only reports the choice; App.svelte makes the edit and closes it.
  import { onMount, tick } from 'svelte'

  interface Props {
    /** What was clicked, e.g. "track". Used in labels. */
    kind: string
    name: string
    /** How many clips deleting it would also delete. */
    clipCount: number
    /** Where to open, in browser window coordinates. Moved if it wouldn't fit there. */
    x: number
    y: number
    onRename: (name: string) => void
    onDelete: () => void
    onClose: () => void
  }

  let { kind, name, clipCount, x, y, onRename, onDelete, onClose }: Props = $props()

  const MARGIN = 8

  let renaming = $state(false)
  let newName = $state('')
  let menu: HTMLDivElement
  let firstButton: HTMLButtonElement | undefined = $state()
  let input: HTMLInputElement | undefined = $state()
  let width = $state(0)
  let height = $state(0)

  const left = $derived(Math.max(MARGIN, Math.min(x, window.innerWidth - width - MARGIN)))
  const top = $derived(Math.max(MARGIN, Math.min(y, window.innerHeight - height - MARGIN)))

  // Measure it once drawn, and again when it switches to renaming.
  $effect(() => {
    void renaming
    width = menu.offsetWidth
    height = menu.offsetHeight
  })

  // Put focus in the menu, and back where it was once it closes.
  onMount(() => {
    const previous = document.activeElement
    firstButton?.focus()
    return () => {
      if (previous instanceof HTMLElement) previous.focus()
    }
  })

  async function startRename() {
    newName = name
    renaming = true
    await tick()
    input?.select()
  }

  function submitRename(e: SubmitEvent) {
    e.preventDefault()
    if (newName.trim()) onRename(newName)
  }

  function onKeydown(e: KeyboardEvent) {
    // Keep keys from reaching the app's shortcuts (Space, Delete, Ctrl+Z...) while this is open.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'Tab') {
      trapFocus(e)
    }
  }

  /** Tab goes round inside the menu instead of leaving it. */
  function trapFocus(e: KeyboardEvent) {
    const items = [...menu.querySelectorAll<HTMLElement>('input, button:not(:disabled)')]
    const edge = e.shiftKey ? items[0] : items[items.length - 1]
    if (document.activeElement !== edge) return
    e.preventDefault()
    items[e.shiftKey ? items.length - 1 : 0]?.focus()
  }

  /** Pressing anywhere outside the menu closes it, and does nothing else. */
  function onBackdropDown(e: PointerEvent) {
    if (e.target !== e.currentTarget) return
    e.preventDefault()
    onClose()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="backdrop"
  onpointerdown={onBackdropDown}
  oncontextmenu={(e) => e.preventDefault()}
  onkeydown={onKeydown}
>
  <div
    class="menu"
    bind:this={menu}
    role="dialog"
    aria-modal="true"
    aria-label="{name} ({kind})"
    style:left="{left}px"
    style:top="{top}px"
  >
    {#if renaming}
      <form onsubmit={submitRename}>
        <input bind:this={input} bind:value={newName} aria-label="New {kind} name" maxlength="100" />
        <div class="buttons">
          <button type="submit" disabled={!newName.trim()}>Save</button>
          <button type="button" onclick={onClose}>Cancel</button>
        </div>
      </form>
    {:else}
      <p class="title">{name}</p>
      <button bind:this={firstButton} onclick={startRename}>Rename</button>
      <button class="delete" onclick={onDelete}>Delete {kind}</button>
      {#if clipCount > 0}
        <p class="note">Also deletes {clipCount} {clipCount === 1 ? 'clip' : 'clips'} from the playlist.</p>
      {/if}
    {/if}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 100;
  }

  .menu {
    position: absolute;
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 180px;
    padding: 8px;
    box-sizing: border-box;
    background: var(--panel);
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.5);
    font-size: 12px;
  }

  .title {
    margin: 0 0 4px;
    font-weight: 600;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .note {
    margin: 2px 0 0;
    color: var(--text-dim);
    font-size: 11px;
  }

  form,
  .buttons {
    display: flex;
    gap: 6px;
  }

  form {
    flex-direction: column;
  }

  .buttons button {
    flex: 1;
    text-align: center;
  }

  button,
  input {
    padding: 5px 8px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: var(--button);
    color: var(--text);
    font: inherit;
  }

  input {
    min-width: 0;
    background: var(--roll-bg);
  }

  button {
    text-align: left;
    cursor: pointer;
  }

  button:hover:not(:disabled) {
    background: var(--button-hover);
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .delete {
    color: #ff7a7a;
  }
</style>
