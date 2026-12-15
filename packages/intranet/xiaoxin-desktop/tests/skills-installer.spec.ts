/** Verify idempotent first-run bundled general skills installation and preset cleanliness. */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUNDLED_GENERAL_SKILL_IDS, installBundledCli, installBundledSkills } from '../src/skills-installer.ts'

const tempDirs: string[] = []
function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'xiaoxin-skills-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('installBundledSkills and built-in presets', () => {
  it('installs all 9 pure-offline skills on first run and never overwrites user edits on subsequent runs', () => {
    const dshHome = makeTempHome()
    const first = installBundledSkills(dshHome)
    expect(first.installed).toHaveLength(BUNDLED_GENERAL_SKILL_IDS.length)
    expect(first.skipped).toEqual([])
    for (const skillId of BUNDLED_GENERAL_SKILL_IDS) {
      expect(existsSync(join(dshHome, 'skills', skillId, 'SKILL.md'))).toBe(true)
    }

    const customMarker = '# User customized skill content\n'
    const editedPath = join(dshHome, 'skills', 'skill-sgcc-writing', 'SKILL.md')
    writeFileSync(editedPath, customMarker, 'utf8')

    const second = installBundledSkills(dshHome)
    expect(second.installed).toEqual([])
    expect(second.skipped).toHaveLength(BUNDLED_GENERAL_SKILL_IDS.length)
    expect(readFileSync(editedPath, 'utf8')).toBe(customMarker)
  })

  it('installs zero-dependency dsh-open.py CLI plus POSIX and Windows shims under $DSH_HOME/bin/', () => {
    const dshHome = makeTempHome()
    const res = installBundledCli(dshHome)
    expect(res.installed).toBe(true)
    expect(existsSync(join(dshHome, 'bin', 'dsh-open.py'))).toBe(true)
    expect(existsSync(join(dshHome, 'bin', 'dsh-open'))).toBe(true)
    expect(existsSync(join(dshHome, 'bin', 'dsh-open.cmd'))).toBe(true)
    const pySource = readFileSync(join(dshHome, 'bin', 'dsh-open.py'), 'utf8')
    expect(pySource).toContain('urllib.request')
    expect(pySource).not.toContain('import httpx')
  })

  it('ships workspace-relative specialist preset patches with zero hardcoded container workspace paths', () => {
    const presetsDir = resolve(import.meta.dirname, '../presets')
    for (const file of ['writing.patch.yml', 'slides.patch.yml', 'data.patch.yml']) {
      const content = readFileSync(join(presetsDir, file), 'utf8')
      expect(content).toContain("'@deepseek-ai/dsh-agent-preset'")
      expect(content).not.toContain('/home/dsh/工作空间')
      expect(content).not.toContain('/home/dsh')
    }
  })
})
