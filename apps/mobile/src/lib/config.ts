/**
 * Build-time configuration (Expo inlines EXPO_PUBLIC_* variables). Use HTTPS URLs for real builds;
 * http://<LAN IP>:4000 works for local development on a device on the same network.
 */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
/** The web app, for flows the mobile app hands off to the browser (live classes, online payment). */
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? 'http://localhost:3000';
