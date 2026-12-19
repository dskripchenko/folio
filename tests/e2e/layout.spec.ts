import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, viewMode } from './fixture'

test("the window's controls: modes on the rail, the editor's toolbar docked to the top of the page, settings, the collapsed sidebar", async () => {
  const f = fixture()
  const proj = join(f.root, 'handbook')
  mkdirSync(join(proj, 'guides'), { recursive: true })
  writeFileSync(join(proj, 'README.md'), '# Handbook\n\n' + 'Text. '.repeat(600) + '\n')
  writeFileSync(join(proj, 'guides', 'setup.md'), '# Setup\n')
  const app = await electron.launch({ args: ['.', join(proj, 'README.md')], env: { ...process.env, FOLIO_DATA: f.data } })
  try {
    const win = await app.firstWindow()
    const doc = win.locator('article.doc:not([hidden])')
    await expect(doc.locator('dsk-markdown h1')).toHaveText('Handbook')
    const rail = win.getByTestId('rail-right')
    await expect(rail.getByTestId('mode')).toHaveAttribute('data-mode', 'read')
    // One button goes round the modes; a right click picks one.
    const seen: (string | null)[] = []
    for (let i = 0; i < 4; i++) {
      await rail.getByTestId('mode').click()
      await expect(rail.getByTestId('mode')).not.toHaveAttribute('data-mode', seen.at(-1) ?? 'read')
      seen.push(await rail.getByTestId('mode').getAttribute('data-mode'))
    }
    expect(seen).toEqual(['visual', 'source', 'split', 'read'])
    await rail.getByTestId('mode').click({ button: 'right' })
    await win.getByTestId('mode-pick-split').click()
    await expect(rail.getByTestId('mode')).toHaveAttribute('data-mode', 'split')
    await viewMode(win, 'read')

    // Visual: the editor's toolbar in the docked bar, no mode buttons of the editor's own.
    await viewMode(win, 'visual')
    const bar = doc.getByTestId('doc-toolbar')
    await expect(bar.locator('.dsk-wysiwyg-toolbar')).toBeVisible()
    await expect(doc.locator('dsk-markdown-editor .dsk-wysiwyg-toolbar')).toHaveCount(0)
    await expect(doc.locator('.dsk-md__modes')).toHaveCount(0)
    await expect(rail.getByTestId('mode')).toHaveAttribute('data-mode', 'visual')
    // The toolbar stays where it is as the page scrolls: at rest, a little down, far down.
    const page = doc.locator('.doc-scroll')
    const toolbarY = async (scroll: number) => {
      await page.evaluate((v, y) => (v.scrollTop = y === -1 ? v.scrollHeight : y), scroll)
      await win.waitForTimeout(50)
      const box = await bar.locator('.dsk-wysiwyg-toolbar').boundingBox()
      const view = await win.getByTestId('view').boundingBox()
      return Math.round(box!.y - view!.y)
    }
    const rest = await toolbarY(0)
    expect(rest).toBeGreaterThan(0)
    expect(rest).toBeLessThan(40)
    // A band across the whole view, flush with its top edge.
    const band = await win.evaluate(() => {
      const view = document.querySelector('[data-testid="view"]')!.getBoundingClientRect()
      const b = document.querySelector('article.doc:not([hidden]) .doc-toolbar')!.getBoundingClientRect()
      return { top: Math.round(b.top - view.top), left: Math.round(b.left - view.left), width: Math.round(b.width), view: Math.round(view.width) }
    })
    expect(band.top).toBe(0)
    expect(band.left).toBe(0)
    expect(band.width).toBeGreaterThanOrEqual(band.view - 20)
    expect(await toolbarY(5)).toBe(rest)
    expect(await toolbarY(300)).toBe(rest)
    expect(await toolbarY(-1)).toBe(rest)
    // The text scrolls in a box below the band, so the scrollbar starts under it; the view itself stays put.
    const boxes = await win.evaluate(() => {
      const view = document.querySelector('[data-testid="view"]')!
      const b = document.querySelector('article.doc:not([hidden]) .doc-toolbar')!.getBoundingClientRect()
      const p = document.querySelector('article.doc:not([hidden]) .doc-scroll')!
      return { viewOverflow: view.scrollHeight - view.clientHeight, pageTop: Math.round(p.getBoundingClientRect().top - b.bottom), scrolls: p.scrollHeight > p.clientHeight }
    })
    expect(boxes.viewOverflow).toBeLessThanOrEqual(0)
    expect(boxes.pageTop).toBeGreaterThanOrEqual(0)
    expect(boxes.scrolls).toBe(true)
    // Full screen: the window is the document's — the rest steps aside, the toolbar stays, the text under it.
    const fsButton = bar.locator('.dsk-wysiwyg-toolbar__btn').last()
    await fsButton.click()
    await expect(doc.locator('.dsk-wysiwyg--fullscreen')).toHaveCount(1)
    for (const id of ['sidebar', 'rail-right', 'tabs', 'status']) await expect(win.getByTestId(id)).toBeHidden()
    await expect(bar.locator('.dsk-wysiwyg-toolbar')).toBeVisible()
    const fs = await win.evaluate(() => {
      const view = document.querySelector('[data-testid="view"]')!.getBoundingClientRect()
      const ed = document.querySelector('article.doc:not([hidden]) .dsk-wysiwyg')!
      const toolbar = document.querySelector('article.doc:not([hidden]) .doc-toolbar .dsk-wysiwyg-toolbar')!.getBoundingClientRect()
      return { view, inside: getComputedStyle(ed).position !== 'fixed', below: ed.getBoundingClientRect().top >= toolbar.bottom - 1, w: innerWidth, h: innerHeight }
    })
    expect(fs.inside).toBe(true)
    expect(fs.below).toBe(true)
    expect(Math.round(fs.view.left)).toBe(0)
    expect(Math.round(fs.view.width)).toBe(fs.w)
    await win.keyboard.press('Escape')
    await expect(doc.locator('.dsk-wysiwyg--fullscreen')).toHaveCount(0)
    for (const id of ['sidebar', 'rail-right', 'tabs']) await expect(win.getByTestId(id)).toBeVisible()
    // The HTML source: the field fills the page under the toolbar, in the pane and in full screen alike.
    const sourceButton = bar.locator('.dsk-wysiwyg-toolbar__btn').nth(-2)
    await sourceButton.click()
    const source = doc.locator('.dsk-wysiwyg__source')
    await expect(source).toBeVisible()
    const sourceFill = () => win.evaluate(() => {
      const ta = document.querySelector('article.doc:not([hidden]) .dsk-wysiwyg__source')!.getBoundingClientRect()
      const view = document.querySelector('[data-testid="view"]')!.getBoundingClientRect()
      return { h: ta.height, view: view.height, inView: ta.bottom <= view.bottom + 1 }
    })
    for (const full of [false, true]) {
      if (full) await fsButton.click()
      const s = await sourceFill()
      expect(s.h).toBeGreaterThan(s.view * 0.6)
      expect(s.inView).toBe(true)
    }
    await win.keyboard.press('Escape')
    await sourceButton.click()
    await expect(source).toHaveCount(0)

    // Markdown and side by side, from the rail; reading again.
    await viewMode(win, 'source')
    await expect(doc.locator('dsk-markdown-editor textarea')).toBeVisible()
    await expect(bar).toBeHidden()
    // Edge to edge: the whole workspace, no frame, the page itself not scrolling (the text does).
    const fill = async () =>
      win.evaluate(() => {
        const view = document.querySelector('[data-testid="view"]')!.getBoundingClientRect()
        const area = document.querySelector('article.doc:not([hidden]) .dsk-md__source')!
        const r = area.getBoundingClientRect()
        const preview = document.querySelector('article.doc:not([hidden]) .dsk-md__preview')
        const p = preview?.getBoundingClientRect()
        const v = document.querySelector('[data-testid="view"]')!
        return {
          left: Math.round(r.left - view.left) || 0,
          right: Math.round((p ?? r).right - view.right) || 0,
          top: Math.round(r.top - view.top) || 0,
          bottom: Math.round(r.bottom - view.bottom) || 0,
          border: getComputedStyle(area).borderTopWidth,
          viewScrolls: v.scrollHeight > v.clientHeight + 1,
          seam: p ? { gap: Math.round(p.left - r.right), line: getComputedStyle(preview!).borderLeftWidth } : null,
        }
      })
    expect(await fill()).toEqual({ left: 0, right: 0, top: 0, bottom: 0, border: '0px', viewScrolls: false, seam: null })
    await viewMode(win, 'split')
    await expect(doc.locator('.dsk-md--split')).toBeVisible()
    // Side by side: two halves meeting at a line.
    expect(await fill()).toEqual({ left: 0, right: 0, top: 0, bottom: 0, border: '0px', viewScrolls: false, seam: { gap: 0, line: '1px' } })
    await viewMode(win, 'read')
    await expect(doc.locator('dsk-markdown-editor')).toHaveCount(0)

    // Settings: the theme, remembered.
    await rail.getByTestId('rail-settings').click()
    await win.getByTestId('theme-dark').click()
    await expect(win.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await win.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(13, 17, 23)')

    // The sidebar collapsed to its rail: a project's tree slides out, a file opens, the tree goes.
    await app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as typeof dialog.showOpenDialog
    }, [proj])
    await win.getByTestId('add-project').click()
    await win.getByTestId('add-folder').click()
    await expect(win.getByTestId('projects').locator('.project-row')).toContainText('handbook')
    await win.getByTestId('side-collapse').click()
    await expect(win.getByTestId('sidebar')).toBeHidden()
    const left = win.getByTestId('rail-left')
    await expect(left.locator('.avatar')).toHaveText('HA')
    await left.locator('.rail-item', { has: win.locator('.avatar') }).click()
    const fly = win.getByTestId('flyout')
    await expect(fly).toBeVisible()
    await fly.locator('.row', { hasText: 'guides' }).click()
    await fly.locator('.row', { hasText: 'setup.md' }).click()
    await expect(fly).toBeHidden()
    await expect(win.getByRole('tab', { name: /setup\.md/ })).toHaveAttribute('aria-selected', 'true')
    // Collapsed after a restart too.
    await app.close()
    const again = await electron.launch({ args: ['.'], env: { ...process.env, FOLIO_DATA: f.data } })
    const w2 = await again.firstWindow()
    await expect(w2.getByTestId('rail-left')).toBeVisible()
    await expect(w2.locator('html')).toHaveAttribute('data-theme', 'dark')
    await w2.getByTestId('rail-expand').click()
    await expect(w2.getByTestId('sidebar')).toBeVisible()
    await again.close()
  } finally {
    await app.close().catch(() => {})
    rmSync(f.root, { recursive: true, force: true })
  }
})

test('the page: the whole width, the text at its size, a document zoomed with a pinch at the pointer', async () => {
  const f = fixture()
  const proj = join(f.root, 'wide')
  mkdirSync(proj, { recursive: true })
  writeFileSync(join(proj, 'README.md'), '# Wide\n\n' + 'Text of the page. '.repeat(400) + '\n\n```mermaid\ngraph LR\n  A --> B\n```\n')
  const app = await electron.launch({ args: ['.', join(proj, 'README.md')], env: { ...process.env, FOLIO_DATA: f.data } })
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1800, height: 900 })
    const doc = win.locator('article.doc:not([hidden])')
    await expect(doc.locator('dsk-markdown h1')).toHaveText('Wide')
    const view = win.getByTestId('view')
    const widths = async () => ({ doc: (await doc.boundingBox())!.width, view: await view.evaluate((v) => v.clientWidth) })
    // The whole width of the view, not a column in its middle.
    const w = await widths()
    expect(Math.abs(w.doc - w.view)).toBeLessThan(2)

    // Settings → View: the text's size, a column to read in.
    const bodySize = () => doc.locator('.uid-markdown__body').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
    expect(await bodySize()).toBe(16)
    await win.getByTestId('rail-settings').click()
    await win.getByTestId('open-settings').click()
    await win.getByTestId('settings-view').click()
    await win.getByTestId('settings-font-size').fill('20')
    await expect.poll(bodySize).toBe(20)
    await win.getByTestId('settings-width-readable').check()
    await expect.poll(async () => Math.round((await widths()).doc)).toBe(980)
    await win.getByTestId('settings-width-full').check()
    await win.keyboard.press('Escape')

    // A pinch (a wheel with Ctrl) zooms the document at the pointer; the badge brings 100% back.
    const badge = win.getByTestId('zoom-badge').first()
    await expect(badge).toBeHidden()
    const box = (await view.boundingBox())!
    const at = { x: box.x + 300, y: box.y + 200 }
    const textAt = () => win.evaluate(({ x, y }) => document.caretRangeFromPoint(x, y)?.startOffset ?? -1, at)
    const before = await textAt()
    await win.mouse.move(at.x, at.y)
    for (let i = 0; i < 6; i++) await view.dispatchEvent('wheel', { deltaY: -40, ctrlKey: true, clientX: at.x, clientY: at.y })
    await expect(badge).toBeVisible()
    const pct = parseInt((await badge.textContent()) ?? '0', 10)
    expect(pct).toBeGreaterThan(150)
    expect(Math.abs((await textAt()) - before)).toBeLessThan(6)
    // Scrolls both ways, the lines keep their shape.
    expect(await view.evaluate((v) => v.scrollWidth > v.clientWidth)).toBe(true)
    await badge.click()
    await expect(badge).toBeHidden()
    expect(await doc.evaluate((d) => d.style.zoom)).toBe('')
  } finally {
    await app.close().catch(() => {})
    rmSync(f.root, { recursive: true, force: true })
  }
})

test('a short page in the visual editor fills the view exactly: nothing to scroll under the toolbar, a click below the text still lands in it', async () => {
  const f = fixture()
  const note = join(f.folder, 'short.md')
  writeFileSync(note, '# Short\n\nOne line.\n')
  const app = await electron.launch({ args: ['.', note], env: { ...process.env, FOLIO_DATA: f.data } })
  try {
    const win = await app.firstWindow()
    const doc = win.locator('article.doc:not([hidden])')
    await expect(doc.locator('dsk-markdown h1')).toHaveText('Short')
    await viewMode(win, 'visual')
    await expect(doc.locator('.doc-toolbar .dsk-wysiwyg-toolbar')).toBeVisible()
    const view = win.getByTestId('view')
    const page = doc.locator('.doc-scroll')
    const overflow = () => page.evaluate((v) => v.scrollHeight - v.clientHeight)
    await expect.poll(overflow).toBeLessThanOrEqual(0)
    // Below the text is still the page: a click there puts the caret in it.
    const box = (await view.boundingBox())!
    await win.mouse.click(box.x + box.width / 2, box.y + box.height - 120)
    await win.keyboard.press('End')
    await win.keyboard.type('end')
    await expect(doc.locator('.dsk-wysiwyg__content')).toContainText('end')
    expect(await overflow()).toBeLessThanOrEqual(0)
  } finally {
    await app.close()
  }
})

test('the toolbar is one row however narrow the window; a scrolled page keeps its place across tabs', async () => {
  const f = fixture()
  const long = join(f.folder, 'long.md')
  const other = join(f.folder, 'second.md')
  writeFileSync(long, '# Long\n\n' + 'Text. '.repeat(900) + '\n')
  writeFileSync(other, '# Second\n')
  const app = await electron.launch({ args: ['.', long, other], env: { ...process.env, FOLIO_DATA: f.data } })
  try {
    const win = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(760, 640))
    const tabs = win.locator('.tabs [role="tab"]')
    await expect(tabs).toHaveCount(2)
    await tabs.first().click()
    const doc = win.locator('article.doc:not([hidden])')
    await expect(doc.locator('dsk-markdown h1')).toHaveText('Long')
    await viewMode(win, 'visual')
    const row = doc.locator('.doc-toolbar .dsk-wysiwyg-toolbar')
    await expect(row).toBeVisible()
    // One row: the band is no taller than a button and its margins; what does not fit scrolls sideways, the wheel too.
    const band = await doc.locator('.doc-toolbar').boundingBox()
    expect(band!.height).toBeLessThan(52)
    const overflowing = await row.evaluate((r) => r.scrollWidth > r.clientWidth)
    expect(overflowing).toBe(true)
    await row.hover()
    await win.mouse.wheel(0, 120)
    await expect.poll(() => row.evaluate((r) => r.scrollLeft)).toBeGreaterThan(0)
    // The page scrolled, another tab, back: where it was left.
    const page = doc.locator('.doc-scroll')
    await page.evaluate((v) => (v.scrollTop = 300))
    await tabs.nth(1).click()
    await expect(win.locator('article.doc:not([hidden]) dsk-markdown h1')).toHaveText('Second')
    await tabs.first().click()
    await expect(win.locator('article.doc:not([hidden]) .dsk-wysiwyg__content h1')).toHaveText('Long')
    await expect.poll(() => win.locator('article.doc:not([hidden]) .doc-scroll').evaluate((v) => v.scrollTop)).toBe(300)
  } finally {
    await app.close()
  }
})
