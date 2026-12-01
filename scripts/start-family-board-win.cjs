const { spawn } = require('node:child_process')
const { closeSync, openSync } = require('node:fs')
const { readdir, writeFile } = require('node:fs/promises')
const { createConnection } = require('node:net')
const { setTimeout: delay } = require('node:timers/promises')

const origin = 'http://127.0.0.1:5173'
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

async function photoStatus() {
  try {
    const response = await fetch(origin + '/api/photos', { signal: AbortSignal.timeout(1500) })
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
  const folder = loadEnv('development', process.cwd(), ['FAMILY_BOARD_PHOTOS_']).FAMILY_BOARD_PHOTOS_DIR?.trim()
  if (!folder) throw new Error('The Google Drive photo folder is missing from the Family Board settings.')
  try { await readdir(folder) }
  catch { throw new Error('Open the Family Board photo folder in File Explorer and check that Google Drive is signed in.') }

  const connected = status => status?.source === 'configured' && ['ready', 'empty'].includes(status.status)
  if (!connected(await photoStatus())) {
    const handoff = process.env.FAMILY_BOARD_HANDOFF_FILE
    if (await portInUse()) {
      if (handoff) await writeFile(handoff, 'ready')
      const deadline = Date.now() + 15_000
      while (await portInUse()) {
        if (connected(await photoStatus())) break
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
    const deadline = Date.now() + 25_000
    while (!connected(await photoStatus())) {
      if (Date.now() >= deadline) throw new Error('Family Board did not connect to the photo folder. See the launcher log for server details.')
      await delay(300)
    }
  }

  console.log('Family Board is running with access to Google Drive.')
  await startDetached(edge, ['--app=' + origin + '/', '--start-maximized'], { stdio: 'ignore' })
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
