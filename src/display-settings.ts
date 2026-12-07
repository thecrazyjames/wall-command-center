export type DisplaySettings = { frameMinutes: number; quietStart: string; quietEnd: string; departureMinutes: number }

export const frameMinuteOptions = [0, 2, 5, 10, 15, 30]
export const departureOptions = [0, 5, 10, 15, 20, 30, 45, 60]
export const defaultDisplay: DisplaySettings = { frameMinutes: 0, quietStart: '', quietEnd: '', departureMinutes: 0 }

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/

export function normalizeDisplay(settings: DisplaySettings): DisplaySettings {
  if (!settings) return defaultDisplay
  return {
    frameMinutes: frameMinuteOptions.includes(settings.frameMinutes) ? settings.frameMinutes : 0,
    departureMinutes: departureOptions.includes(settings.departureMinutes) ? settings.departureMinutes : 0,
    quietStart: clock.test(settings.quietStart) ? settings.quietStart : '',
    quietEnd: clock.test(settings.quietEnd) ? settings.quietEnd : '',
  }
}

export function isQuietTime(now: Date, { quietStart, quietEnd }: DisplaySettings) {
  if (!quietStart || !quietEnd || quietStart === quietEnd) return false
  const current = now.toTimeString().slice(0, 5)
  return quietStart < quietEnd ? current >= quietStart && current < quietEnd : current >= quietStart || current < quietEnd
}
