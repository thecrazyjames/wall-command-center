const { spawn } = require('node:child_process')
const { closeSync, openSync } = require('node:fs')
const { readdir, writeFile } = require('node:fs/promises')
const { createConnection } = require('node:net')
const { setTimeout: delay } = require('node:timers/promises')

const origin = 'http://127.0.0.1:5173'
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

async function readBoard(path, timeout = 15_000) {
  try {
    const response = await fetch(origin + path, { signal: AbortSignal.timeout(timeout) })
    if (response.ok) return await response.json()
  } catch {
    // The server may still be starting.
  }
}

function portInUse() {
  return new Promise((resolve, reject) => {
    const connection = createConnection({ host: '127.0.0.1', port: 5173 })
    connection.once('connect', () => { connection.destroy(); resolve(true) })
    connection.once('error', error => error.code === 'ECONNREFUSED' ? resolve(false) : reject(error))
  })
}

function startDetached(file, args, options) {
  const child = spawn(file, args, { detached: true, ...options })
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve(child) })
  })
}

async function main() {
  const { loadEnv } = await import('vite')
  const env = loadEnv('development', process.cwd(), ['FAMILY_BOARD_', 'GOOGLE_CALENDAR_'])
  const usesDriveApi = Boolean(env.FAMILY_BOARD_DRIVE_FOLDER_ID?.trim())
  if (!usesDriveApi && env.FAMILY_BOARD_PHOTOS_DIR?.trim()) {
    try { await readdir(env.FAMILY_BOARD_PHOTOS_DIR.trim()) }
    catch { throw new Error('Open the configured photo folder in File Explorer and check that it is available.') }
  }

  async function boardReady() {
    const connection = await readBoard('/api/google-calendar/status', 1500)
    if (!connection) return false

    const today = new Date().toLocaleDateString('sv-SE')
    const calendarRequired = connection.connected || Boolean(env.GOOGLE_CALENDAR_ICAL_URL?.trim())
    const [photos, calendar] = await Promise.all([
      readBoard('/api/photos'),
      calendarRequired && readBoard('/api/calendar?from=' + today + '&through=' + today),
    ])
    const photoSourceMatches = usesDriveApi ? photos?.source === 'drive'
      : ['local', 'configured'].includes(photos?.source)
    const photoReady = photoSourceMatches && (['ready', 'empty'].includes(photos.status) ||
      (usesDriveApi && !connection.driveConnected && photos.status === 'connect'))
    return photoReady && (!calendarRequired || ['connected', 'partial'].includes(calendar?.status))
  }

  if (!(await boardReady())) {
    const handoff = process.env.FAMILY_BOARD_HANDOFF_FILE
    if (await portInUse()) {
      if (handoff) await writeFile(handoff, 'ready')
      const deadline = Date.now() + 15_000
      while (await portInUse()) {
        if (await boardReady()) break
        if (Date.now() >= deadline) throw new Error('A Family Board server already occupies port 5173. Close that server and try again.')
        await delay(350)
      }
    }

    if (!(await portInUse())) {
      const log = openSync(process.env.FAMILY_BOARD_LAUNCH_LOG, 'a')
      try {
        await startDetached(process.execPath, [
          'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173', '--strictPort',
        ], { windowsHide: true, stdio: ['ignore', log, log] })
      } finally {
        closeSync(log)
      }
    }
    const deadline = Date.now() + 45_000
    while (!(await boardReady())) {
      if (Date.now() >= deadline) throw new Error('Family Board could not load Calendar and Photos. Check the network connection and try again.')
      await delay(300)
    }
  }

  console.log('Family Board is running at ' + origin)
  await startDetached(edge, ['--app=' + origin + '/', '--start-maximized'], { stdio: 'ignore' })
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
