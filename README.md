# Calendar, Minimal

A static, public calendar website. Google sign-in is required to see a calendar. Visitors can edit events only when the calendar owner has granted their Google account editor access. The app reads and writes calendar data directly with Google's API; this repository and GitHub Pages do not store event data.

## Enable Google Calendar

1. In [Google Cloud Console](https://console.cloud.google.com/), create or choose a project and enable the **Google Calendar API**.
2. Configure the OAuth consent screen. While the app is in testing, add each visitor's Google account as a test user. Google may require verification before general public sign-in is available.
3. Create an **OAuth client ID** with application type **Web application**. Add this authorized JavaScript origin:
   `https://billdoan191-del.github.io`
   No redirect URI or client secret is needed for this browser-based flow.
4. Put the OAuth client ID in `config.js` as `googleClientId`. The client ID is public; never put a client secret, refresh token, or API key in this repository.
5. Share the desired Google Calendar with each visitor's Google account, granting **Make changes to events** if they should add, edit, or delete events. The site does not change calendar sharing settings.

The OAuth consent screen must request both `calendar.calendarlist.readonly` and `calendar.events`. The latter allows event changes on calendars where the signed-in visitor already has editor permission.

## Publish

GitHub Actions publishes the root of `main` to GitHub Pages on each push. Enable **Settings → Pages → Build and deployment → GitHub Actions** if it is not already enabled. The site URL is:

`https://billdoan191-del.github.io/working-space-calendar/`

## Local preview

Serve the repository root with a local static server, then add that server's origin (for example `http://localhost:8000`) to the OAuth client's authorized JavaScript origins.
