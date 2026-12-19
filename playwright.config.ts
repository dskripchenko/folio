import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The app knows it is under test (every launch passes process.env on): no Dock icon, windows that do not take
// the focus, no "reopen the windows?" from macOS after a test closes it.
process.env.FOLIO_E2E = '1'
// A shell terminal running on the machine would lend the consoles its colours (shellLink.ts): the tests look for it
// where there is none, unless a test names a presence file of its own.
process.env.SHELL_PRESENCE ??= join(tmpdir(), 'folio-e2e-no-shell', 'shell-presence.json')

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // Two apps at a time on a working machine (each is a real window); CI's runners decide for themselves.
  workers: process.env.CI ? undefined : 2,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
})
