import { fireEvent, render } from '@testing-library/svelte'
import { tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ItemMenu from './ItemMenu.svelte'

function setup(props: { clipCount?: number; x?: number; y?: number } = {}) {
  const onRename = vi.fn()
  const onDelete = vi.fn()
  const onClose = vi.fn()
  const view = render(ItemMenu, {
    kind: 'track', name: 'Bass', clipCount: 0, x: 20, y: 30, ...props, onRename, onDelete, onClose,
  })
  const button = (name: string) => view.getByRole('button', { name }) as HTMLButtonElement
  const startRename = async () => {
    await fireEvent.click(button('Rename'))
    await tick()
    return view.getByLabelText('New track name') as HTMLInputElement
  }
  return { ...view, button, startRename, onRename, onDelete, onClose }
}

afterEach(() => vi.restoreAllMocks())

describe('ItemMenu', () => {
  it('opens where it was asked to, focused on Rename', () => {
    const { getByRole, button } = setup()
    expect(getByRole('dialog').style.left).toBe('20px')
    expect(getByRole('dialog').style.top).toBe('30px')
    expect(document.activeElement).toBe(button('Rename'))
  })

  it('stays inside the browser window', () => {
    const { getByRole } = setup({ x: 99999, y: -50 })
    expect(parseFloat(getByRole('dialog').style.left)).toBeLessThan(window.innerWidth)
    expect(getByRole('dialog').style.top).toBe('8px')
  })

  it('reports Delete', async () => {
    const { button, onDelete } = setup()
    await fireEvent.click(button('Delete track'))
    expect(onDelete).toHaveBeenCalledOnce()
  })

  it('says how many clips would go too', () => {
    expect(setup({ clipCount: 1 }).getByText(/deletes 1 clip from/)).toBeTruthy()
  })

  it("says nothing about clips when there aren't any", () => {
    expect(setup().queryByText(/Also deletes/)).toBeNull()
  })

  it('renames, starting from the current name', async () => {
    const { startRename, onRename, container } = setup()
    const input = await startRename()
    expect(input.value).toBe('Bass')
    await fireEvent.input(input, { target: { value: 'Sub bass' } })
    await fireEvent.submit(container.querySelector('form')!)
    expect(onRename).toHaveBeenCalledExactlyOnceWith('Sub bass')
  })

  it("won't save a blank name", async () => {
    const { startRename, onRename, button, container } = setup()
    await fireEvent.input(await startRename(), { target: { value: '  ' } })
    expect(button('Save').disabled).toBe(true)
    await fireEvent.submit(container.querySelector('form')!)
    expect(onRename).not.toHaveBeenCalled()
  })

  it('closes on Esc, Cancel or a press outside, changing nothing', async () => {
    const { startRename, button, container, onRename, onDelete, onClose } = setup()
    await fireEvent.pointerDown(container.querySelector('.backdrop')!)
    await fireEvent.keyDown(button('Rename'), { key: 'Escape' })
    await startRename()
    await fireEvent.click(button('Cancel'))
    expect(onClose).toHaveBeenCalledTimes(3)
    expect(onRename).not.toHaveBeenCalled()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it("stays open for a press inside, and keeps keys from the app's shortcuts", async () => {
    const { getByRole, button, onClose } = setup()
    const onKey = vi.fn()
    window.addEventListener('keydown', onKey)
    await fireEvent.pointerDown(getByRole('dialog'))
    await fireEvent.keyDown(button('Rename'), { key: 'Delete' })
    window.removeEventListener('keydown', onKey)
    expect(onKey).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('keeps Tab inside the menu', async () => {
    const { button } = setup()
    button('Delete track').focus()
    await fireEvent.keyDown(button('Delete track'), { key: 'Tab' })
    expect(document.activeElement).toBe(button('Rename'))
  })
})
