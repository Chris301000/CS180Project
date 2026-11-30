<script lang="ts" module>
  export type ExportFormat = 'json' | 'mp3' | 'wav'

  /** The formats a song can be exported in, in the order they're listed. */
  const FORMATS: { id: ExportFormat; label: string; about: string }[] = [
    { id: 'json', label: 'JSON', about: 'The project, to open and edit again in Lite DAW' },
    { id: 'mp3', label: 'MP3', about: 'Audio as a small file, good for sharing' },
    { id: 'wav', label: 'WAV', about: 'Audio in full quality, as a large file' },
  ]
</script>

<script lang="ts">
  // Asks which format to export the song in. It only reports the choice;
  // App.svelte makes the file.
  import { onMount } from 'svelte'

  interface Props {
    /** The format being made right now, or null. */
    busy: ExportFormat | null
    /** How much of it is done, 0–1, or null if it's too quick to say. */
    progress?: number | null
    /** A problem with the last export. */
    error?: string
    onExport: (format: ExportFormat) => void
    /** ✕, Esc or Cancel. Also while busy, to give up on that export. */
    onClose: () => void
  }

  let { busy, progress = null, error = '', onExport, onClose }: Props = $props()

  let dialog: HTMLDivElement
  const busyLabel = $derived(FORMATS.find((f) => f.id === busy)?.label)

  onMount(() => {
    const previous = document.activeElement
    dialog.querySelector<HTMLElement>('.choice')?.focus()
    return () => {
      if (previous instanceof HTMLElement) previous.focus()
    }
  })

  function onKeydown(e: KeyboardEvent) {
    // Keep keys from reaching the app's shortcuts while this is open.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'Tab') {
      trapFocus(e)
    }
  }

  /** Tab goes round inside the dialog instead of leaving it. */
  function trapFocus(e: KeyboardEvent) {
    const items = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled)')]
    const edge = e.shiftKey ? items[0] : items[items.length - 1]
    if (document.activeElement !== edge) return
    e.preventDefault()
    items[e.shiftKey ? items.length - 1 : 0]?.focus()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="backdrop" onkeydown={onKeydown}>
  <div class="dialog" bind:this={dialog} role="dialog" aria-modal="true" aria-labelledby="export-title" aria-busy={busy !== null}>
    <header>
      <h2 id="export-title">Export song</h2>
      <button class="close" onclick={onClose} aria-label="Close">✕</button>
    </header>

    <div class="choices">
      {#each FORMATS as { id, label, about } (id)}
        <button class="choice" onclick={() => onExport(id)} disabled={busy !== null} aria-label="Export as {label}">
          <strong>{label}</strong>
          <span>{about}</span>
        </button>
      {/each}
    </div>

    {#if busy}
      <p class="status">
        <span role="status">Making the {busyLabel}…</span>
        <button class="cancel" onclick={onClose}>Cancel</button>
      </p>
      {#if progress !== null}
        <progress value={progress} aria-label="Export progress"></progress>
        <p class="note">Songs with plugins are recorded in real time, so this takes as long as the song.</p>
      {/if}
    {/if}
    {#if error}
      <p class="error" role="alert">{error}</p>
    {/if}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgb(0 0 0 / 0.55);
  }

  .dialog {
    width: min(380px, 100%);
    background: var(--panel);
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    box-shadow: 0 12px 40px rgb(0 0 0 / 0.5);
    padding: 0 16px 16px;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0 -16px 14px;
    padding: 8px 8px 8px 16px;
    border-bottom: 1px solid var(--line-strong);
  }

  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  .choices {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  button {
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: var(--button);
    color: var(--text);
    cursor: pointer;
    font: inherit;
  }

  button:hover:not(:disabled) {
    background: var(--button-hover);
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .choice {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 10px 12px;
    text-align: left;
  }

  .choice strong {
    width: 40px;
    flex-shrink: 0;
  }

  .choice span {
    color: var(--text-dim);
    font-size: 12px;
  }

  .close {
    width: 28px;
    height: 28px;
  }

  .status {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 14px 0 0;
    color: var(--text-dim);
  }

  progress {
    width: 100%;
    margin-top: 10px;
    accent-color: var(--accent);
  }

  .note {
    margin: 6px 0 0;
    color: var(--text-dim);
    font-size: 12px;
  }

  .cancel {
    padding: 4px 10px;
  }

  .error {
    margin: 14px 0 0;
    color: #ff7a7a;
  }
</style>
