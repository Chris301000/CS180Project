<script lang="ts">
  // The window shown when the app starts, like FL's startup dialog, and by New: start a
  // new project from a template, or open a saved one. It only reports what
  // was picked; App.svelte does the loading.
  import { onMount } from 'svelte'

  interface Props {
    /** Template names, in the order to list them. */
    templates: string[]
    /** A problem with the last choice (e.g. an unreadable file), shown in the dialog. */
    error?: string
    onTemplate: (name: string) => void
    onOpen: () => void
    /** Shows the songs saved in the account. Omitted without one, which hides the button. */
    onMySongs?: () => void
    /** The ✕ button or Esc: leave the dialog without picking anything. */
    onClose: () => void
  }

  let { templates, error = '', onTemplate, onOpen, onMySongs, onClose }: Props = $props()

  let firstChoice: HTMLButtonElement | undefined = $state()

  // Focus the first template so Enter picks it and Tab moves through the choices.
  onMount(() => firstChoice?.focus())

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<!-- The backdrop covers the whole app, so nothing behind the dialog can be clicked. -->
<div class="backdrop">
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="startup-title">
    <header>
      <h2 id="startup-title">Start a project</h2>
      <button class="close" onclick={onClose} aria-label="Close">✕</button>
    </header>

    <section aria-labelledby="startup-new">
      <h3 id="startup-new">New from template</h3>
      <div class="choices">
        {#each templates as name, i (name)}
          {#if i === 0}
            <button class="choice" bind:this={firstChoice} onclick={() => onTemplate(name)}>{name}</button>
          {:else}
            <button class="choice" onclick={() => onTemplate(name)}>{name}</button>
          {/if}
        {/each}
      </div>
    </section>

    <section aria-labelledby="startup-open">
      <h3 id="startup-open">Open</h3>
      <div class="choices">
        {#if onMySongs}
          <button class="choice" onclick={onMySongs}>My songs…</button>
        {/if}
        <button class="choice" onclick={onOpen}>Open a song file…</button>
      </div>
    </section>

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
    width: min(420px, 100%);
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
    margin: 0 -16px 4px;
    padding: 8px 8px 8px 16px;
    border-bottom: 1px solid var(--line-strong);
  }

  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  h3 {
    margin: 14px 0 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-dim);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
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

  button:hover {
    background: var(--button-hover);
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .choice {
    padding: 10px 12px;
    text-align: left;
  }

  .close {
    width: 28px;
    height: 28px;
  }

  .error {
    margin: 14px 0 0;
    color: #ff7a7a;
  }
</style>
