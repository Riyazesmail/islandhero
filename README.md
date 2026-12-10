# IslandHero — urgent help from your neighbours

Live at **[islandhero.org](https://islandhero.org)** · Open source (MIT) · [Contributing](CONTRIBUTING.md)

Next.js 15 (App Router) + SQLite (better-sqlite3). Anyone can ask for help in one box (typed or spoken), verified by an SMS code. Volunteers ("Heroes") join with a location, a nickname and a phone code, then subscribe to a Telegram bot by QR code. Every subscribed Hero gets each request with **I can help** / **Not possible**; the first to accept gets the requester's number, everyone else is told who took it, and the Hero marks it done from Telegram.

## Run it

```bash
npm install
cp .env.example .env      # defaults work for local development
npm run seed              # optional: 30 sample Heroes so the network isn't empty
npm run dev               # http://localhost:3000
```

With the defaults:

- **SMS is simulated.** Codes are printed in the server log, shown on screen in development, and listed in the simulator.
- **Telegram is simulated** at <http://localhost:3000/dev/telegram>. The simulator runs the same bot code as the real webhook: press Start as a Hero, tap *I can help*, *Not possible* or *Mark as done*.

## Go live

1. **Telegram bot.** Create one with [@BotFather](https://t.me/BotFather), then set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` and a random `TELEGRAM_WEBHOOK_SECRET` in `.env`.
   - On a server with https: set `APP_URL` and run `npm run telegram:set-webhook`.
   - On your laptop (no public URL): run `npm run telegram:poll` in a second terminal next to `npm run dev`.
2. **SMS and OTP with MessageOwl.** Fill these in `.env`, then restart:
   ```env
   SMS_PROVIDER=msgowl          # requester updates ("Hero accepted", "completed")
   OTP_PROVIDER=msgowl          # MessageOwl's OTP service makes and checks the 6-digit codes
   MSGOWL_ACCESS_KEY=...        # scope message.write (plus account.balance.read, sms_headers.read for the check)
   MSGOWL_SENDER_ID=...         # an approved sender ID
   ```
   Check the keys with `npm run sms:check` (balance and sender IDs), `npm run sms:check -- 7771234` (test SMS) and `npm run sms:check -- 7771234 otp` (test code).
   Prefer IslandHero making its own codes? Keep `OTP_PROVIDER=local`: codes are then sent as normal SMS through `SMS_PROVIDER`.
   Any other gateway: `SMS_PROVIDER=webhook` plus `SMS_WEBHOOK_URL` (receives `{"to","message"}`).
3. **AI category (optional).** Set `ANTHROPIC_API_KEY`. Each request is then categorised by Claude (English or Dhivehi) before Heroes are alerted; without a key a keyword guess is used.
4. **Secrets.** Set a long random `OTP_SECRET`.
5. `npm run build && npm start`. The simulator and on-screen codes switch off in production.

SQLite lives at `DATABASE_PATH` (default `./data/ehee.db`, WAL mode). Back that file up. It needs a server with a persistent disk (a VPS such as your DigitalOcean droplets), not a serverless host.

## Deploy (islandhero.org on 200.141.9.105)

Same server and pattern as vksurvey: its own user `ehee`, `/opt/ehee/app`, the database in `/var/lib/ehee/ehee.db`,
settings in `/etc/ehee/env`, systemd service `ehee` on 127.0.0.1:3011, and a Caddy site. SSH is key-based (root@200.141.9.105).

```bash
bash scripts/deploy-server.sh --setup   # first time: user, folders, settings from .env (production values filled in)
bash scripts/deploy-server.sh           # every later release: build, ship, restart, health check
bash scripts/deploy-server.sh --caddy   # once islandhero.org and www point at 200.141.9.105: HTTPS site + Telegram webhook
```

After `--caddy`, Telegram sends updates to the server, so polling on this Mac stops by itself.
Set `TELEGRAM_MODE=webhook` in your local `.env` to keep it off.

## How it fits together

| Path | What |
| --- | --- |
| `src/app/page.tsx` | Home: Ask for help first, then the Hero network, live requests, Join as Hero |
| `src/components/AskForm.tsx` | One-box request form, code step, live tracker |
| `src/components/HeroNetwork.tsx` | D3 disjoint force-directed graph, one cluster per location, draggable |
| `src/components/JoinHero.tsx` | Location → nickname → phone code → Telegram QR, waits for Start |
| `src/lib/db.ts` | Schema (areas, heroes, requests, otps, notifications, declines, sms_log, dev_messages) |
| `src/lib/otp.ts` | 6-digit codes (own or MessageOwl), 5-minute expiry, 5 tries, 3 codes per number per 10 minutes |
| `src/lib/msgowl.ts` | MessageOwl client: SMS, OTP send/verify, balance, sender IDs |
| `src/lib/bot.ts` | Broadcast, accept (atomic: first tap wins), decline, done, `/start hero_<token>` linking |
| `src/lib/telegram.ts` | Telegram Bot API client, or the simulator when no token is set |
| `src/app/api/*` | `otp`, `requests`, `requests/[code]`, `heroes/join`, `heroes/status`, `network`, `telegram/webhook`, `dev/telegram` |
| `/r/R-1001` | Public tracker page for a request (no phone numbers shown) |

### Privacy

The feed, tracker and network never include phone numbers. A requester's number goes only to the Hero who accepted, inside Telegram. The same goes for the optional house or landmark. "Who is with you" (children, older people, …) goes to Heroes on Telegram but never to public pages; "how soon" is public so the list can show the most urgent first. Heroes are shown by nickname and location only.

### Stopping code floods

Every SMS code costs money, so `/api/otp` has layered limits (see `LIMITS` in `src/lib/otp.ts`). A code is sent only if it passes all of them:

- Maldivian mobile numbers only (starting with 7 or 9)
- one code a minute per number, at most 3 in 10 minutes and 6 a day
- at most 5 in 10 minutes and 12 a day from one address, and 10 / 30 from the network around it (IPv4 /24, IPv6 /64)
- a ceiling for everyone together: `OTP_MAX_PER_HOUR` (default 60) and `OTP_MAX_PER_DAY` (default 300)
- 5 tries per code, and 20 wrong codes an hour per address

The limits are checked and the code is recorded in one synchronous step, so a burst of parallel calls can't slip past them. Blocked attempts are logged as `[otp blocked]`.

### Languages (English and Dhivehi)

All interface text lives in `src/lib/i18n/en.ts` and `src/lib/i18n/dv.ts`. TypeScript fails the build if a key is missing from either file, so add new text to both. The header button switches language and remembers it in a `lang` cookie; the server renders the page in that language, right to left for Dhivehi.

- **Dhivehi wording** is a draft that needs a native speaker's review before going live. Edit only the text in `dv.ts`.
- **Server error messages** stay in English in the API; `SERVER_ERRORS` (en.ts) and `DV_SERVER_ERRORS` (dv.ts) map them for the browser. Add any new message to both lists.
- **Font:** Faruma, from the visitor's device when installed, otherwise served from `public/fonts/faruma`. The file has a copyright line (Office of the President, 2002) but no licence text; see `public/fonts/faruma/README.txt` before deploying, and how to stop serving it. Noto Sans Thaana (SIL Open Font License, `public/fonts/noto-sans-thaana`) is the backup.
- **Not translated yet:** Telegram alerts and SMS (a Thaana SMS fits about 70 characters instead of 160, so it costs more), and island names.

### Phone helpers, red warnings and escalation

Heroes choose how they help when they join: **in person** (on their island) and/or **by phone** (from anywhere), with an optional self-declared role (counsellor, doctor, nurse / health worker, psychologist, pharmacist, social worker, story teller for children, Islamic sheikh) and the languages they can help in (Dhivehi, English, Bengali, Hindi, Nepali). To add a role or language: `ROLES`/`LANGS` and `ROLE_WORD` in `src/lib/heroes.ts`, plus the labels in `src/lib/i18n/en.ts` and `dv.ts`. In Telegram, `/phone` and `/inperson` switch each on or off and `/status` shows both.

- **Normal times:** every Hero gets every request. "Someone to talk to" requests go to phone helpers (to everyone if there are none yet); "Story for a child" goes to story tellers, then other phone helpers, then everyone.
- **Red warning** (`npm run alert -- set red …`): new requests go to phone helpers only, with "don't go outside, call them now". They are held for in-person Heroes and sent to them, marked "the storm has eased", within a minute of the warning dropping below red.
- **Nobody accepts** (checked every minute, see `src/lib/escalation.ts`): a reminder to the Heroes after `ESCALATE_REMIND_MIN`, an SMS to the person after `ESCALATE_SMS_MIN`, and the request to the coordinator chat `ESCALATION_CHAT_ID` after `ESCALATE_COORD_MIN`. If nobody could be alerted at all, the coordinator gets it straight away.

Roles are self-declared and shown that way; nobody checks them yet.

### "I'm safe" check-ins

At `/safe`, people confirm their phone by SMS code and mark themselves safe (or needing help) with their name, island and an optional message. Family find a check-in **by phone number only**, never by name, and each connection can search 20 times an hour (60 a day) so nobody can try number after number. The page shows only totals per island. Check-ins are deleted `SAFE_KEEP_DAYS` (default 30) after their last update; `0` keeps them. Linked from the weather alert banner, the home page, the header (wider screens) and the footer. Code in `src/lib/safe.ts` and `src/app/api/safe`.

### Weather alert banner

During a storm, show the official Maldives Meteorological Service alert at the top of every page. Copy the level and wording from the Met Service; never write your own forecast.

```bash
npm run alert -- set red "Cyclone expected tonight. Stay indoors and away from the beach." --shelters "Places the island council has opened"
npm run alert -- show
npm run alert -- clear
```

Levels: `white`, `yellow`, `orange`, `red`. On the server, run it as the app user so it writes to the live database (`DATABASE_PATH` in `/etc/ehee/env`). The banner links to the Met Service and the National Disaster Management Authority.

### Locations

Locations are rows in the `areas` table (seeded from `AREAS` in `src/lib/db.ts`). Add an island with:

```sql
INSERT INTO areas (name, sort) VALUES ('Thinadhoo', 7);
```

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under the [MIT License](LICENSE).
