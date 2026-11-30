import { render } from '@testing-library/svelte'
import { describe, expect, it, vi } from 'vitest'
import StartupDialog from './StartupDialog.svelte'

function setup(error = '', onMySongs?: () => void) {
  const onTemplate = vi.fn()
  const onOpen = vi.fn()
  const onClose = vi.fn()
  const templates = ['Blank', 'Demo']
  const view = render(StartupDialog, { templates, error, onTemplate, onOpen, onMySongs, onClose })
  const button = (name: string) => view.getByRole('button', { name }) as HTMLButtonElement
  return { ...view, button, onTemplate, onOpen, onClose }
}

describe('StartupDialog', () => {
  it('lists the templates and reports which one is picked', () => {
    const { button, onTemplate } = setup()
    button('Demo').click()
    expect(onTemplate).toHaveBeenCalledWith('Demo')
  })

  it('focuses the first template', () => {
    const { button } = setup()
    expect(document.activeElement).toBe(button('Blank'))
  })

  it('asks to open a file', () => {
    const { button, onOpen } = setup()
    button('Open a song file…').click()
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('hides My songs without an account', () => {
    const { queryByRole } = setup()
    expect(queryByRole('button', { name: 'My songs…' })).toBeNull()
  })

  it('asks to show My songs with an account', () => {
    const onMySongs = vi.fn()
    const { button } = setup('', onMySongs)
    button('My songs…').click()
    expect(onMySongs).toHaveBeenCalledOnce()
  })

  it('closes with the ✕ button or Esc', () => {
    const { button, onClose } = setup()
    button('Close').click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('shows an error when there is one', () => {
    const { getByRole } = setup('This file is not a song file.')
    expect(getByRole('alert').textContent).toContain('This file is not a song file.')
  })

  it('is a modal dialog', () => {
    const { getByRole } = setup()
    expect(getByRole('dialog').getAttribute('aria-modal')).toBe('true')
  })
})
