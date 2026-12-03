# Mobile app (Expo)

React Native app for **students** (and teachers) built with Expo SDK 58 and Expo Router. It talks
to the same API as the web app through `@cip/api-client`.

| Feature                                            | Mobile        | Notes                                                  |
| -------------------------------------------------- | ------------- | ------------------------------------------------------ |
| Sign in (password + authenticator / recovery code) | ✅            | Refresh token in the OS keystore (`expo-secure-store`) |
| Today's classes                                    | ✅            |                                                        |
| Courses, lessons, HLS video with progress          | ✅            | `expo-video`, signed playback URL                      |
| Assignments: submit text and PDF/photo attachments | ✅            | `expo-document-picker`, upload progress                |
| Exams                                              | list only     | Timed online exams open in the browser                 |
| Fees and receipts                                  | ✅ view       | **Pay online** opens Razorpay Checkout on the website  |
| Notifications inbox + push                         | ✅            | Expo push; needs an EAS project id                     |
| Live classes                                       | opens browser | The native LiveKit SDK needs a custom dev build        |

## Run locally

```bash
# from the repo root, with the API running
cp apps/mobile/.env.example apps/mobile/.env   # set EXPO_PUBLIC_API_URL to your computer's LAN IP
pnpm --filter @cip/mobile start                 # scan the QR code with Expo Go
```

`localhost` on a phone means the phone itself: use `http://<your-computer-LAN-IP>:4000` and add
that origin nowhere else — the API does not need CORS for native apps.

## Before a real build

1. Change `ios.bundleIdentifier` and `android.package` in `app.json` (they are placeholders) and
   the app name/icons.
2. `npx eas-cli@latest init` to create the EAS project (adds `extra.eas.projectId`, needed for push).
3. Set `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_WEB_URL` to the HTTPS production URLs in `eas.json`
   build profiles.
4. Configure push credentials (FCM for Android, APNs for iOS) with `eas credentials`.
5. `npx eas-cli@latest build --platform all`.

## Checks

```bash
pnpm --filter @cip/mobile typecheck
pnpm --filter @cip/mobile lint
pnpm --filter @cip/mobile test
pnpm --filter @cip/mobile export:check   # full Metro bundle for Android
```

Not verified here: running on a physical device or simulator, push delivery end-to-end, and store
builds — these need devices/EAS credentials.
