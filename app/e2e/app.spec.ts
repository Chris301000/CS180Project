/// <reference types="node" />

import { test, expect, type Page } from '@playwright/test'
import { Buffer } from 'node:buffer'

const testEmail = process.env.TEST_EMAIL
const testPassword = process.env.TEST_PASSWORD

test.beforeEach(async ({ page }) => {
  if (!testEmail || !testPassword) {
    throw new Error('Set TEST_EMAIL and TEST_PASSWORD before running Playwright tests.')
  }

  await page.goto('/')

  await page.getByLabel('Email').fill(testEmail)
  await page.getByLabel('Password').fill(testPassword)

  await page.getByRole('button', {
    name: 'Log in',
    exact: true,
  }).click()

  await page.getByRole('button', {
    name: 'Demo',
    exact: true,
  }).click()

  await expect(
    page.getByRole('button', {
      name: 'Play',
      exact: true,
    })
  ).toBeVisible()
})

test('user can play and stop the demo song', async ({ page }) => {
  const play = page.getByRole('button', {
    name: 'Play',
    exact: true,
  })

  const pause = page.getByRole('button', {
    name: 'Pause',
    exact: true,
  })

  const stop = page.getByRole('button', {
    name: 'Stop',
    exact: true,
  })

  await play.click()
  await expect(pause).toBeVisible()

  await stop.click()
  await expect(play).toBeVisible()
})

test('shows an error when an invalid song file is opened', async ({ page }) => {
  await page.getByTestId('song-file-input').setInputFiles({
    name: 'bad-song.json',
    mimeType: 'application/json',
    buffer: Buffer.from('not a valid song'),
  })

  await expect(page.getByRole('alert').first()).toBeVisible()
})

test('user can change editor controls', async ({ page }) => {
  const loop = page.getByRole('checkbox', {
    name: 'Loop',
    exact: true,
  })

  const follow = page.getByRole('checkbox', {
    name: 'Follow',
    exact: true,
  })

  const loopInitialState = await loop.isChecked()
  await loop.click()
  expect(await loop.isChecked()).toBe(!loopInitialState)
  await loop.click()
  expect(await loop.isChecked()).toBe(loopInitialState)

  const followInitialState = await follow.isChecked()
  await follow.click()
  expect(await follow.isChecked()).toBe(!followInitialState)
  await follow.click()
  expect(await follow.isChecked()).toBe(followInitialState)

  const snap = page.getByRole('combobox', {
    name: 'Snap',
    exact: true,
  })

  const snapOptions = [
    'Beat',
    '1/2 beat',
    '1/3 beat',
    '1/4 beat',
    '1/6 beat',
    'None',
  ]

  for (const option of snapOptions) {
    await snap.selectOption({ label: option })
    await expect(snap.locator('option:checked')).toHaveText(option)
  }

  const volume = page.getByRole('slider', {
    name: 'Volume',
    exact: true,
  })

  await volume.fill('0.5')
  await expect(volume).toHaveValue('0.5')

  const playlistZoom = page.getByRole('slider', {
    name: 'Playlist zoom',
    exact: true,
  })

  await playlistZoom.fill('0.4')
  await expect(playlistZoom).toHaveValue('0.4')

  const bars = page.getByRole('spinbutton', {
    name: 'Bars',
    exact: true,
  })

  await bars.fill('8')
  await expect(bars).toHaveValue('8')
})

const loopFollowCombinations = [
  { loop: false, follow: false },
  { loop: false, follow: true },
  { loop: true, follow: false },
  { loop: true, follow: true },
]

for (const settings of loopFollowCombinations) {
  test(
    `undo and redo work with Loop ${settings.loop ? 'on' : 'off'} and Follow ${settings.follow ? 'on' : 'off'}`,
    async ({ page }) => {
      const loop = page.getByRole('checkbox', {
        name: 'Loop',
        exact: true,
      })

      const follow = page.getByRole('checkbox', {
        name: 'Follow',
        exact: true,
      })

      if ((await loop.isChecked()) !== settings.loop) {
        await loop.click()
      }

      if ((await follow.isChecked()) !== settings.follow) {
        await follow.click()
      }

      const undo = page.getByRole('button', {
        name: 'Undo',
        exact: true,
      })

      const redo = page.getByRole('button', {
        name: 'Redo',
        exact: true,
      })

      await expect(undo).toBeDisabled()
      await expect(redo).toBeDisabled()

      await page.locator('.grid').click({
        position: { x: 10, y: 5 },
      })

      await expect(undo).toBeEnabled()

      await undo.click()

      await expect(undo).toBeDisabled()
      await expect(redo).toBeEnabled()

      await redo.click()

      await expect(undo).toBeEnabled()
      await expect(redo).toBeDisabled()
    },
  )
}

test('user can open the instrument panel and select a synth', async ({ page }) => {
  await page.getByRole('button', {
    name: 'Instrument',
    exact: true,
  }).click()

  const synth = page.getByRole('combobox').last()

  await expect(synth).toBeVisible()

  await synth.selectOption({ label: 'Simple synth' })
  await expect(synth.locator('option:checked')).toHaveText('Simple synth')

  await synth.selectOption({ label: 'FM synth' })
  await expect(synth.locator('option:checked')).toHaveText('FM synth')
})

test('user can add a pattern and track', async ({ page }) => {
  const patterns = page.getByRole('button', {
    name: /^Pattern/,
  })

  const patternsBefore = await patterns.count()

  await page.getByRole('button', {
    name: '+ Pattern',
    exact: true,
  }).click()

  await expect(patterns).toHaveCount(patternsBefore + 1)

  await page.getByRole('button', {
    name: '+ Track',
    exact: true,
  }).click()

  await expect(
    page.getByText(/Track/, { exact: false }).last()
  ).toBeVisible()
})

test('user can edit a piano roll note and play it', async ({ page }) => {
  const undo = page.getByRole('button', {
    name: 'Undo',
    exact: true,
  })

  await expect(undo).toBeDisabled()

  await page.locator('.grid').click({
    position: { x: 150, y: 100 },
  })

  await expect(undo).toBeEnabled()

  const play = page.getByRole('button', {
    name: 'Play',
    exact: true,
  })

  const pause = page.getByRole('button', {
    name: 'Pause',
    exact: true,
  })

  await play.click()
  await expect(pause).toBeVisible()
})

test('user can change piano roll zoom', async ({ page }) => {
  const pianoRollZoom = page.getByRole('slider', {
    name: 'Piano roll zoom',
    exact: true,
  })

  await pianoRollZoom.fill('0.4')
  await expect(pianoRollZoom).toHaveValue('0.4')
})

test('logged-in user can export JSON, MP3, and WAV files', async ({ page }) => {
  const formats = ['JSON', 'MP3', 'WAV']

  for (const format of formats) {
    await page.getByRole('button', {
      name: 'Export',
      exact: true,
    }).click()

    await expect(
      page.getByText(format, {
        exact: true,
      })
    ).toBeVisible()

    const downloadPromise = page.waitForEvent('download')

    await page.getByText(format, {
      exact: true,
    }).click()

    const download = await downloadPromise

    expect(download.suggestedFilename()).toMatch(
      new RegExp(`\\.${format.toLowerCase()}$`)
    )
  }
})

test('user can save the song as a new copy', async ({ page }) => {
  page.once('dialog', async (dialog) => {
    expect(dialog.type()).toBe('prompt')
    expect(dialog.message()).toBe('Name for the new copy:')

    await dialog.accept('My Test Copy')
  })

  await page.getByRole('button', {
    name: 'Save as new',
    exact: true,
  }).click()
})

test('invalid login credentials show an error', async ({ page }) => {
  await page.getByRole('button', {
    name: 'Log out',
    exact: true,
  }).click()

  await page.getByLabel('Email').fill('wrong@example.com')
  await page.getByLabel('Password').fill('WrongPassword123!')

  await page.getByRole('button', {
    name: 'Log in',
    exact: true,
  }).click()

  await expect(page.getByRole('alert').first()).toBeVisible()
})

test('empty login fields are rejected', async ({ page }) => {
  await page.getByRole('button', {
    name: 'Log out',
    exact: true,
  }).click()

  const email = page.getByLabel('Email')
  const password = page.getByLabel('Password')

  expect(
    await email.evaluate((element: HTMLInputElement) => element.required)
  ).toBe(true)

  expect(
    await password.evaluate((element: HTMLInputElement) => element.required)
  ).toBe(true)

  await page.getByRole('button', {
    name: 'Log in',
    exact: true,
  }).click()

  expect(
    await email.evaluate((element: HTMLInputElement) => element.validity.valid)
  ).toBe(false)

  expect(
    await password.evaluate((element: HTMLInputElement) => element.validity.valid)
  ).toBe(false)
})

test('user can log out and return to the login page', async ({ page }) => {
  await page.getByRole('button', {
    name: 'Log out',
    exact: true,
  }).click()

  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByLabel('Password')).toBeVisible()

  await expect(
    page.getByRole('button', {
      name: 'Log in',
      exact: true,
    })
  ).toBeVisible()
})

async function enterGuestMode(page: Page) {
  await page.getByRole('button', {
    name: 'Log out',
    exact: true,
  }).click()

  await page.getByRole('button', {
    name: 'Continue as guest',
    exact: true,
  }).click()

  await page.getByRole('button', {
    name: 'Demo',
    exact: true,
  }).click()

  await expect(
    page.getByText('Guest (not saved)', {
      exact: true,
    })
  ).toBeVisible()
}

test('guest can enter the editor and use the demo project', async ({ page }) => {
  await enterGuestMode(page)

  await expect(
    page.getByRole('button', {
      name: 'Open',
      exact: true,
    })
  ).toBeVisible()

  await expect(
    page.getByRole('button', {
      name: 'Save',
      exact: true,
    })
  ).toBeVisible()

  await expect(
    page.getByRole('button', {
      name: 'Export',
      exact: true,
    })
  ).toBeVisible()

  await expect(
    page.getByRole('button', {
      name: 'Log in / Sign up',
      exact: true,
    })
  ).toBeVisible()
})

test('guest can edit a note and play the song', async ({ page }) => {
  await enterGuestMode(page)

  const undo = page.getByRole('button', {
    name: 'Undo',
    exact: true,
  })

  await expect(undo).toBeDisabled()

  await page.locator('.grid').click({
    position: { x: 150, y: 100 },
  })

  await expect(undo).toBeEnabled()

  const play = page.getByRole('button', {
    name: 'Play',
    exact: true,
  })

  const pause = page.getByRole('button', {
    name: 'Pause',
    exact: true,
  })

  await play.click()
  await expect(pause).toBeVisible()
})

test('guest can save the song to the computer', async ({ page }) => {
  await enterGuestMode(page)

  const downloadPromise = page.waitForEvent('download')

  await page.getByRole('button', {
    name: 'Save',
    exact: true,
  }).click()

  const download = await downloadPromise

  expect(download.suggestedFilename()).toMatch(/\.json$/)
})

test('guest can export JSON, MP3, and WAV files', async ({ page }) => {
  await enterGuestMode(page)

  const formats = ['JSON', 'MP3', 'WAV']

  for (const format of formats) {
    await page.getByRole('button', {
      name: 'Export',
      exact: true,
    }).click()

    await expect(
      page.getByText(format, {
        exact: true,
      })
    ).toBeVisible()

    const downloadPromise = page.waitForEvent('download')

    await page.getByText(format, {
      exact: true,
    }).click()

    const download = await downloadPromise

    expect(download.suggestedFilename()).toMatch(
      new RegExp(`\\.${format.toLowerCase()}$`)
    )
  }
})