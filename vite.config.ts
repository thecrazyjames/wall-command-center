import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { googleCalendar } from './calendar-feed.js'
import { googleCalendarWrite } from './google-calendar-write.js'
import { photoLibrary } from './photo-library.js'
import { boardListStore } from './board-list-store.js'
import { householdStore } from './household-store.js'
import { financeStore } from './finance-store.js'
import { groceryEmail } from './grocery-email.js'

export default defineConfig(({ mode }) => {
  const project = process.cwd()
  const env = loadEnv(mode, project, ['GOOGLE_CALENDAR_', 'FAMILY_BOARD_'])
  const allowedHosts = (env.FAMILY_BOARD_ALLOWED_HOSTS ?? '').split(',').map(host => host.trim()).filter(Boolean)
  const google = googleCalendarWrite(env, allowedHosts)
  const groceries = boardListStore(project, allowedHosts, 'groceries')
  return {
    plugins: [react(), google.plugin, googleCalendar(env.GOOGLE_CALENDAR_ICAL_URL),
      photoLibrary(project, env, allowedHosts, google.drive),
      groceries, boardListStore(project, allowedHosts, 'notes'),
      householdStore(project, allowedHosts), financeStore(project, allowedHosts, env),
      groceryEmail(project, allowedHosts, google.gmail, groceries.read)],
    server: { host: '127.0.0.1', allowedHosts, fs: {
      deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/photos.local/**',
        '**/.family-board.local/**'],
    } },
    preview: { host: '127.0.0.1', allowedHosts },
  }
})
