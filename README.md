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
5. Open **Calendar → Add event → Save to Google Calendar** from the wall or your phone. Check that the event appears on both phones. Tap an existing event from Home or Calendar to edit it or choose **Delete event**. For a repeating event, select **This event** or **Entire series** before confirming.

You can keep `GOOGLE_CALENDAR_ICAL_URL` in `.env.local` as a fallback for displaying events. Use the calendar's **Secret address in iCal format** for that value. Keep credentials, secret URLs, and the host's saved authorization private. Run the board only on the host and trusted devices that can add family events, such as the configured private Tailscale address.

For a private reverse proxy such as Tailscale Serve, set `FAMILY_BOARD_ALLOWED_HOSTS` in `.env.local` to your proxy's hostname. Separate multiple hostnames with commas and restart the board.

## Connect a photo folder

By default, put photos in `photos.local` in the project folder. The Home widget shows the three most recently modified photos. Open **Photos → All photos** to browse the collection, or choose **Play slideshow**. JPEG, PNG, WebP, AVIF, GIF, and iPhone HEIC/HEIF files are supported.

To use Google Drive as the photo source:

1. Enable the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in the same Google Cloud project as Calendar. If you declared scopes on the consent screen, add `https://www.googleapis.com/auth/drive.readonly`.
2. Open the private Drive folder and copy the ID after `/folders/` in its URL. Set `FAMILY_BOARD_DRIVE_FOLDER_ID` in `.env.local` and restart Family Board.
3. On the host, open Family Board at `http://127.0.0.1:5173/` (or the configured local port) and select **Settings → Connect Google Drive photos**. Choose a Google account that can open the folder and grant read-only Drive access. Photo sign-in uses its own Google grant, so you can choose a different account from the one that owns the shared Calendar. Family Board only lists and serves images directly in the configured folder.

Upload photos directly into that Drive folder. Family Board checks for updates every 30 seconds and streams images to each device. Keep the board on a private network or your trusted Tailscale connection.

For a local photo source, leave `FAMILY_BOARD_DRIVE_FOLDER_ID` blank. To use a different local folder, set `FAMILY_BOARD_PHOTOS_DIR` to its absolute path outside the project, then restart Family Board.

## Shared groceries

Use **Quick Add** on Home or **To-dos → Shared groceries** to add items. Everyone who opens the same private Family Board URL sees the same list. On browsers with speech recognition, **Dictate item** fills in the item so you can review it before saving. Your device keyboard’s dictation also works if available.

The list is stored on the host at `.family-board.local/groceries.sqlite`. Use the same host for every device and include that directory in your backups.

In **Groceries → Share list**, review the list and choose **Open email draft** to open it in the device’s email app. **Copy list** and the device share menu also use the preview.

For direct Gmail sending from the board, set `FAMILY_BOARD_GROCERY_EMAIL` in `.env.local` on the host to the Gmail account that sends the list. Add any other allowed addresses in `FAMILY_BOARD_GROCERY_RECIPIENTS`, separated by commas. Enable the Gmail API in the Google Cloud project that owns the existing OAuth client. On the host at `http://127.0.0.1:5173`, open **Settings → Grocery email → Connect Gmail**, choose the sending account, and grant Gmail sending access. In **Groceries → Share list**, choose an address or all saved addresses, then tap **Send email**. The same recipient selection applies to **Open email draft**. [Gmail API settings](https://console.cloud.google.com/apis/library/gmail.googleapis.com) · [Gmail permissions](https://developers.google.com/workspace/gmail/api/auth/scopes)

In **Meals**, use **Plan this recipe** to save the current recipe to a date and meal. Open **Review groceries** from the saved meal, uncheck ingredients you already have, then add the rest to Shared Groceries. The meal plan is saved in the current browser and the groceries sync through the host.

## Financial accounts

Unlock **Finances → Accounts** with the same PIN as Bills. Add a manual account with a nickname, institution, balance in USD, and balance date. Enter debt owed as a positive balance. The board subtracts debts from tracked net worth. Keep only one entry per real account when switching from manual entry to a connected account.

To try Plaid Hosted Link on the host PC:

1. Use a Plaid developer account and start in Sandbox. Add `FAMILY_BOARD_PLAID_ENV=sandbox`, `FAMILY_BOARD_PLAID_CLIENT_ID`, and `FAMILY_BOARD_PLAID_SECRET` to the host's `.env.local`. Generate a separate token encryption key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and save it as `FAMILY_BOARD_PLAID_KEY`. Keep all values private and retain the encryption key for existing connections.
2. Restart Family Board and open Finances at `http://127.0.0.1:5173/` on the PC. Select **Connect a bank** for the Plaid Transactions connection or **Connect investments** for the Investments connection. Open the hosted sign-in link. After signing in there, return to Family Board, unlock Finances if prompted, and select **Finish connection**.
3. Use **Refresh balances** to retrieve the latest data Plaid has. The board imports account names, categories, and USD balances. It displays the retrieval date because Plaid can return cached balances. **Disconnect** revokes the Plaid connection and removes its imported accounts. Test balances are excluded from tracked net worth.

Manual records and connected balances are stored in `.family-board.local/bills.sqlite`. Plaid access tokens are encrypted with the host key and are kept server-side. Moving to Production requires an approved Plaid setup for the selected products and institutions. The local Finances PIN is designed for one household. A hosted commercial release needs individual authentication, tenant isolation, managed secrets, and a consent and data deletion flow before it handles customer data.

## Routines, notes, and display

- In **To-dos**, use **Icon and style** when adding or editing a task. Choose **Reorder** on a shared list to drag the grips or select a task and use **Move up** or **Move down**. The order syncs to other devices.
- In **Chores**, choose **Morning** or **Bedtime** and add a task for the right person. Routine checkoffs reset on the next local day.
- In **Settings → Family profiles**, turn on **Show on Kids’ Today** for each child. In **Kids → Today**, pick a name to see assigned to-dos, chores, and their next event. Use **Who is it for on Family Board?** in the event editor to assign an event.
- In **Kids → Family vote**, pick your profile to suggest a family activity or cast and change one vote each week. In **Chores → Chore rewards**, set a weekly checkoff goal and up to three reward choices. A child can claim one reward for the week once the goal is met. The board starts a new week on Sunday.
- **Quick Add** on Home takes groceries, chores, family notes, and calendar events. Chores and events open their editors with the title filled in. Family notes sync through the host and appear under **To-dos**. Add the **Family notes** widget from the Home widget picker for a preview.
- **Next Up** shows an upcoming calendar event in the glance strip. Set a fixed **Leave-by buffer** in Settings for timed events with a location.
- Use **Photos → Start photo frame** to start a slideshow, or set an idle delay under **Settings → Photo frame**. Set both quiet-hours times to dim the slideshow automatically. Tap the working side of the frame or press Escape to return.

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
