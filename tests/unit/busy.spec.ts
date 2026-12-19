import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { whileBusy, writeFileAtomic } from '../../src/main/busy'

const fail = (code: string) => Object.assign(new Error(code), { code })

describe('whileBusy', () => {
  it('tries again on Windows while the file is held, then succeeds', () => {
    let n = 0
    expect(whileBusy(() => (++n < 3 ? (() => { throw fail('EPERM') })() : 'done'), { platform: 'win32' })).toBe('done')
    expect(n).toBe(3)
  })
  it('gives up after its time', () => {
    expect(() => whileBusy(() => { throw fail('EBUSY') }, { platform: 'win32', ms: 30 })).toThrow('EBUSY')
  })
  it('throws other errors, and every error off Windows, at once', () => {
    let n = 0
    expect(() => whileBusy(() => { n++; throw fail('ENOENT') }, { platform: 'win32' })).toThrow('ENOENT')
    expect(() => whileBusy(() => { n++; throw fail('EPERM') }, { platform: 'darwin' })).toThrow('EPERM')
    expect(n).toBe(2)
  })
})

describe('writeFileAtomic', () => {
  it('replaces a file whole, keeps its permissions, leaves no temporary file; a new one and its folder are made', () => {
    const dir = mkdtempSync(join(tmpdir(), 'folio-atomic-'))
    try {
      const file = join(dir, 'settings.json')
      writeFileSync(file, 'old')
      if (process.platform !== 'win32') chmodSync(file, 0o600)
      writeFileAtomic(file, 'new')
      expect(readFileSync(file, 'utf8')).toBe('new')
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
      writeFileAtomic(join(dir, 'sub', 'fresh.json'), 'fresh')
      expect(readFileSync(join(dir, 'sub', 'fresh.json'), 'utf8')).toBe('fresh')
      expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
  })

  it.skipIf(process.platform === 'win32')('writes through a link, not over it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'folio-atomic-'))
    try {
      const real = join(dir, 'real.json')
      const link = join(dir, 'link.json')
      writeFileSync(real, 'old')
      symlinkSync(real, link)
      writeFileAtomic(link, 'new')
      expect(statSync(link).isFile()).toBe(true)
      expect(existsSync(real) && readFileSync(real, 'utf8')).toBe('new')
      expect(readFileSync(link, 'utf8')).toBe('new')
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
  })
})
