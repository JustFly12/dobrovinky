# Temporary phone preview

**Current check, 2026-11-30.** The mobile database-backed demo is available on the Mac at `http://127.0.0.1:3000/`. Home, category and article returned HTTP 200 at 00:41 Prague. The former Wi-Fi preview port 3017 had no listener when checked on November 30. The LAN launch details below are historical. [Local setup](../database/README.md)

Started 2026-11-29 for local G2 review. While the Mac is awake and the phone is on the same Wi-Fi, open http://192.168.1.37:3017/. The address can change with the Wi-Fi lease. No tunnel, deployment, firewall, or power settings were changed. Actual phone connectivity remains to be checked on the phone.

The running process is PID 39107, executor session 91855, launched from `/private/tmp/dobrovinky-t206-final` with `node_modules/.bin/next start -H 192.168.1.37 -p 3017`; output is `/private/tmp/dobrovinky-t206-phone-preview.log`. It listens only on the private Wi-Fi IPv4 address. To stop, verify the PID and listening address first, then stop this process only. The independent development preview at http://127.0.0.1:3000/ returned HTTP 200 and was not restarted.

The existing isolated production build was created 2026-11-29 with `next build --webpack`; its app/public/fixtures/lib aggregate hash is `0ca62adead58668fbbcad56dec1548e1e807ea8d999bd3659c70d8dbfbfa9860` as documented in [T-206](../tasks/T-206-report.md). On startup, LAN HTTP checks returned 200 for home, `/clanek/demo-02`, and `/demo-images/demo-02.webp`; home HTML contained 43 story markers, two joke cards, and no password input. This is an ephemeral local process, not deployment or proof of phone accessibility.
