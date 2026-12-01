import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { googleCalendar } from './calendar-feed.js'
import { googleCalendarWrite } from './google-calendar-write.js'
import { photoLibrary } from './photo-library.js'

export default defineConfig(({ mode }) => {
  const project = process.cwd()
  const env = loadEnv(mode, project, ['GOOGLE_CALENDAR_', 'FAMILY_BOARD_'])
  const allowedHosts = (env.FAMILY_BOARD_ALLOWED_HOSTS ?? '').split(',').map(host => host.trim()).filter(Boolean)
  return {
    plugins: [react(), googleCalendarWrite(env, allowedHosts), googleCalendar(env.GOOGLE_CALENDAR_ICAL_URL),
      photoLibrary(project, env.FAMILY_BOARD_PHOTOS_DIR?.trim(), allowedHosts)],
    server: { host: '127.0.0.1', allowedHosts, fs: {
      deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/photos.local/**'],
    } },
    preview: { host: '127.0.0.1', allowedHosts },
  }
})
