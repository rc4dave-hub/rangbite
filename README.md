# Rangbite

Top-down snack brawler for up to 6 players on the same Wi-Fi. One phone hosts and beacons. The others find that table and join. No internet required after the app is installed.

Throw a rang, slash to parry, and dash. A rang coming home is a catch. Last snack standing takes the round. First to 5 wins the table.

## Play

- **Host a table** starts a match. Other phones on that Wi-Fi tap **Find a table** and join.
- Move with the on-screen stick, or WASD. Slash, throw, and dash are the action buttons (K, J, and Space on a keyboard).
- Hold throw to charge a curved toss. Hold it again to call the rang back.
- The installed app name is **Rangbite**.

## Develop

```bash
npm install
npm run dev
```

The dev server listens on port 8080.

```bash
npm run build
npx vite build --config vite.android.config.ts
```

The Android app is a WebView around that static build, plus a local UDP beacon and TCP relay so phones can find each other offline.
