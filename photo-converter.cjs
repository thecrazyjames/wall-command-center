const { parentPort, workerData } = require('node:worker_threads')
const { readFile } = require('node:fs/promises')
const convert = require('heic-convert')

async function toJpeg() {
  const source = await readFile(workerData.path)
  const jpeg = await convert({ buffer: source, format: 'JPEG', quality: 0.86 })
  parentPort.postMessage(new Uint8Array(jpeg))
}

toJpeg().catch(() => parentPort.postMessage(null))
