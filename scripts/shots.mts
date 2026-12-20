import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rm, rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type Pilot } from '@miorin/dsh-plugin-shots'

// The compact picker only shows its expand button when the unfiltered list has more than five rows.
const extraWorkspaces = [
  { title: '交互设计', hoursAgo: 1.5 },
  { title: '组件设计', hoursAgo: 2.5 },
  { title: '视觉设计', hoursAgo: 6.5 },
  { title: '导航设计', hoursAgo: 36 },
  { title: '文档归档', hoursAgo: 84 },
]
const query = '设计'
const matchingTitles = extraWorkspaces.map(({ title }) => title).filter(title => title.includes(query))

interface StoredWorkspace {
  path: string
  title: string
  sessionIds: string[]
  createdAt: string
  updatedAt: string
}

interface PreparedStorage {
  unit: { name: string; version: number }
  global: { defaultWorkspaceId: string; workspaceIds: string[] }
  tables: { workspaces: Record<string, StoredWorkspace> }
}

const chipSelector = 'button[aria-label="选择工作区"][aria-haspopup="menu"]'
const dialogSelector = '[role="dialog"][aria-modal="true"][data-shortcut-modal="workspace-switcher"]'
const inputSelector = `${dialogSelector} input[role="combobox"]`
const visible = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(element => {
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0
    && rect.right <= innerWidth && rect.bottom <= innerHeight
}) ?? null`
const chip = visible(chipSelector)
const dialog = visible(dialogSelector)
const expand = visible('.wsp-popover button.wsp-foot-action:has(svg + span + svg)')

const pilot: Pilot = {
  async seed({ home, workspace }) {
    const storagePath = join(home, 'storages', 'workspace.json')
    const storage = JSON.parse(await readFile(storagePath, 'utf8')) as PreparedStorage
    const root = await realpath(workspace)
    if (storage.unit.name !== 'workspace' || storage.unit.version !== 2
      || storage.global.workspaceIds.length !== 1
      || storage.tables.workspaces[storage.global.defaultWorkspaceId]?.path !== root) {
      throw new Error('Workspace switcher requires the prepared single-workspace fixture (storage v2)')
    }

    const cleanBase = process.platform === 'win32' ? root : '/tmp/workspaces/演示工作区'
    if (process.platform !== 'win32') await rm(cleanBase, { recursive: true, force: true })
    const now = Date.now()
    try {
      const extras = await Promise.all(extraWorkspaces.map(async ({ title, hoursAgo }) => {
        const path = join(cleanBase, title)
        await mkdir(path, { recursive: true })
        const stamp = new Date(now - hoursAgo * 3_600_000).toISOString()
        return { id: randomUUID(), row: { path, title, sessionIds: [], createdAt: stamp, updatedAt: stamp } }
      }))
      for (const { id, row } of extras) {
        storage.global.workspaceIds.push(id)
        storage.tables.workspaces[id] = row
      }
      await writeFile(storagePath, `${JSON.stringify(storage, null, 2)}\n`)
    } catch (error) {
      if (process.platform !== 'win32') {
        await rm(cleanBase, { recursive: true, force: true })
        await rmdir('/tmp/workspaces').catch(() => {})
      }
      throw error
    }
    return async () => {
      if (process.platform !== 'win32') {
        await rm(cleanBase, { recursive: true, force: true })
        await rmdir('/tmp/workspaces').catch(() => {})
      }
    }
  },
  scenes: [
    {
      id: 'entry',
      async capture(page) {
        const witness = await page.waitFor(`(() => {
          const el = (${chip})
          if (!el || el.getAttribute('aria-expanded') !== 'false') return false
          const text = el.innerText.trim()
          return text && { text, label: el.getAttribute('aria-label'), expanded: el.getAttribute('aria-expanded') }
        })()`, 30_000)
        return { finder: chip, padding: 6, witness }
      },
    },
    {
      id: 'main',
      async capture(page) {
        await page.waitFor(`Boolean(${chip})`, 30_000)
        const opened = await page.click(chip)
        if (typeof opened === 'string') throw new Error(`Cannot open the workspace picker (${opened})`)
        await page.waitFor(`Boolean(${expand})`, 30_000)
        const expanded = await page.click(expand)
        if (typeof expanded === 'string') throw new Error(`Cannot expand the workspace picker (${expanded})`)
        await page.waitFor(`Boolean(${dialog})`)
        if (await page.typeInto(inputSelector, query) !== 'input') {
          throw new Error('The workspace chooser search field is missing')
        }

        // Retain the real search focus styling, without a blinking caret in the still image.
        await page.eval(`document.querySelector(${JSON.stringify(inputSelector)}).style.caretColor = 'transparent'`)
        const witness = await page.waitFor(`(() => {
          const el = (${dialog})
          const input = el?.querySelector('input[role="combobox"]')
          if (!el || el.getAttribute('aria-busy') === 'true' || input?.value !== ${JSON.stringify(query)}) return false
          const rows = [...el.querySelectorAll('[data-wsp-row][role="option"]')].map(row => ({
            title: row.querySelector('.wsp-row-title')?.innerText.trim(),
            lastUsed: row.querySelector('.wsp-row-time')?.innerText.trim(),
            active: row.id === input.getAttribute('aria-activedescendant'),
          }))
          const expected = ${JSON.stringify(matchingTitles)}
          if (rows.length !== expected.length || rows.some((row, i) => row.title !== expected[i]
            || !row.lastUsed || row.active !== (i === 0))) return false
          const heading = el.querySelector('h2')?.innerText.trim()
          const results = el.querySelector('.wsp-section-label')?.innerText.trim()
          const count = el.querySelector('.wsp-dialog-count')?.innerText.trim()
          if (heading !== '选择工作区' || results !== '搜索结果' || count !== expected.length + ' 个结果') return false
          return { heading, query: input.value, results, count, rows }
        })()`)
        return { finder: dialog, padding: 20, isolate: true, witness }
      },
    },
  ],
}

export default pilot
