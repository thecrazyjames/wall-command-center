# Family Board

A touch-friendly household calendar and chore board for a wall-mounted display.

## Develop

Use Node.js 26 and npm on Windows or Linux.

```sh
npm ci
npm run dev
npm run build
```

On Windows PowerShell, use `npm.cmd` if script execution blocks `npm`.

## Connect your shared Google Calendar

1. Share one Google calendar with both adults and give both permission to make changes. On each iPhone, enable its Google account in Apple Calendar and select the shared calendar under **Calendars**. Select the shared calendar when creating events on either phone.
2. While signed in as the calendar owner, create a Google Cloud project for [personal use](https://support.google.com/cloud/answer/15544987?hl=en), enable the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), and create a [Desktop app OAuth client](https://developers.google.com/identity/protocols/oauth2/native-app#creatingcred). Use that same Google account to connect Family Board.
3. Add the OAuth client ID and secret to `.env.local` on the machine running Family Board as `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET`. In Google Calendar on the web, open the shared calendar's **Settings → Integrate calendar** and copy its **Calendar ID** into `GOOGLE_CALENDAR_ID`. Use `.env.example` as a template.
4. Restart Family Board, open it on the host PC at `http://127.0.0.1:5173/` for development or the configured preview port, then choose **Settings → Connect Google Calendar**. Sign in and allow access to events. Family Board stores the authorization on the host.
5. Open **Calendar → Add event → Save to Google Calendar** from the wall or your phone. Check that the event appears on both phones. Tap an existing event from Home or Calendar to edit it. For repeating events, select **This event** or **Entire series**. Use Google Calendar or Apple Calendar to delete a shared event.

You can keep `GOOGLE_CALENDAR_ICAL_URL` in `.env.local` as a fallback for displaying events. Use the calendar's **Secret address in iCal format** for that value. Keep credentials, secret URLs, and the host's saved authorization private. Run the board only on the host and trusted devices that can add family events, such as the configured private Tailscale address.

For a private reverse proxy such as Tailscale Serve, set `FAMILY_BOARD_ALLOWED_HOSTS` in `.env.local` to your proxy's hostname. Separate multiple hostnames with commas and restart the board.

## Connect a photo folder

By default, put photos in `photos.local` in the project folder. The Home widget shows the three most recently modified photos. Open **Photos → All photos** to browse the collection, or choose **Play slideshow**. JPEG, PNG, WebP, AVIF, GIF, and iPhone HEIC/HEIF files are supported.

For phone uploads, create a dedicated folder in Google Drive and use [Drive for desktop](https://support.google.com/drive/answer/10838124) to make that folder [available offline](https://support.google.com/drive/answer/2375012). Copy that folder's absolute path from File Explorer. Set `FAMILY_BOARD_PHOTOS_DIR` in `.env.local` to the folder outside this project and restart the board. Quote paths with spaces, for example `FAMILY_BOARD_PHOTOS_DIR="G:/My Drive/Family Board Photos"`. On Linux, the same setting accepts a local folder from your file sync setup. Add images directly to the folder. Family Board refreshes the list every 30 seconds, after the files reach the PC.

## Try it in a Linux kiosk session

```sh
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 8080 --strictPort
```

From the Linux graphical session, run the following in another terminal. If your distribution installs Chromium as `chromium-browser`, use that executable name.

```sh
chromium --kiosk --user-data-dir="$HOME/.local/share/family-board/chromium" http://127.0.0.1:8080/
```

Use the same browser profile and URL on each launch to retain local records. Test AC sleep, display blanking, tap-to-wake, and the desktop on-screen keyboard on the actual panel before configuring startup.
