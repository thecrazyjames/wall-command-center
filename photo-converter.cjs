const { parentPort, workerData } = require('node:worker_threads')
const { readFile } = require('node:fs/promises')
const convert = require('heic-convert')

async function toJpeg() {
  const source = typeof workerData === 'string' ? await readFile(workerData) : workerData
  // Drive can report image/heic even when an upload contains an already-converted JPEG.
  const isJpeg = source[0] === 0xff && source[1] === 0xd8 && source[2] === 0xff
  const jpeg = isJpeg ? source : await convert({ buffer: source, format: 'JPEG', quality: 0.86 })
  parentPort.postMessage(new Uint8Array(jpeg))
}

toJpeg().catch(() => parentPort.postMessage(null))
