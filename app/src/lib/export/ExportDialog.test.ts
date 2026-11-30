import { fireEvent, render } from '@testing-library/svelte'
import { describe, expect, it, vi } from 'vitest'
import ExportDialog, { type ExportFormat } from './ExportDialog.svelte'

function setup(props: { busy?: ExportFormat | null; progress?: number; error?: string } = {}) {
  const onExport = vi.fn()
  const onClose = vi.fn()
  const view = render(ExportDialog, { busy: null, ...props, onExport, onClose })
  const button = (name: string) => view.getByRole('button', { name }) as HTMLButtonElement
  return { ...view, button, onExport, onClose }
}

describe('ExportDialog', () => {
  it('offers the formats, starting on the first, and reports which is picked', async () => {
    const { button, onExport } = setup()
    expect(document.activeElement).toBe(button('Export as JSON'))
    for (const format of ['JSON', 'MP3', 'WAV']) await fireEvent.click(button(`Export as ${format}`))
    expect(onExport.mock.calls).toEqual([['json'], ['mp3'], ['wav']])
  })

  it('says what is being made, and only lets that be cancelled', async () => {
    const { button, getByRole, onClose } = setup({ busy: 'wav' })
    expect(getByRole('status').textContent).toContain('Making the WAV')
    expect(button('Export as JSON').disabled).toBe(true)
    expect(button('Export as WAV').disabled).toBe(true)
    await fireEvent.click(button('Cancel'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows how far along a slow export is, and why', () => {
    const { getByRole, getByText } = setup({ busy: 'mp3', progress: 0.25 })
    expect((getByRole('progressbar') as HTMLProgressElement).value).toBe(0.25)
    expect(getByText(/recorded in real time/)).toBeTruthy()
  })

  it('shows no progress for a quick one', () => {
    expect(setup({ busy: 'mp3' }).queryByRole('progressbar')).toBeNull()
  })

  it('shows an error', () => {
    expect(setup({ error: 'No such plugin.' }).getByRole('alert').textContent).toBe('No such plugin.')
  })

  it("closes on ✕ or Esc, and keeps keys from the app's shortcuts", async () => {
    const { button, onClose } = setup()
    const onKey = vi.fn()
    window.addEventListener('keydown', onKey)
    await fireEvent.click(button('Close'))
    await fireEvent.keyDown(button('Export as WAV'), { key: 'Escape' })
    window.removeEventListener('keydown', onKey)
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onKey).not.toHaveBeenCalled()
  })
})
