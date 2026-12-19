# INGAGE Intern Portal: self-hosted with Clerk

This is the INGAGE Intern Portal set up to run on your own hosting, with **Clerk** for sign-in (Google, email and Discord). It has the same features as the Claude-hosted version: bounties, logged tasks, the five areas, EXP, levels and grades, shifts with clock in and out, notifications, sanctions, departments and Kola chat. It adds an **access request** flow: anyone can sign in, tap **Request access**, and an admin approves them from the Admin tab.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app (UI and logic). No build step. |
| `portal-runtime.js` | Connects the app to Clerk, the database and Kola. This is the file to change when swapping services. |
| `config.js` | Settings: Clerk key, owner emails, which database to use, Kola endpoint. |
| `api/kola.js` | Serverless function for the Kola chat. It checks the Clerk session and calls the Anthropic API. |
| `firestore.rules` | Database security rules if you use Firebase Firestore. |
| `package.json` | Dependency for the Kola function (`@clerk/backend`). |
| `logo.png` | INGAGE logo. |

## Setup

### 1. Clerk
1. Create an application at clerk.com.
2. Under **User & Authentication**, turn on **Google**, **Email** and **Discord**. The Discord username is copied onto the intern's profile automatically when they sign in with Discord.
3. Copy the **publishable key** into `config.js` (`clerkPublishableKey`) and keep the **secret key** for step 4.
4. Add your site's domain to the Clerk application's allowed origins.

### 2. Choose the database (`dataBackend` in `config.js`)
- **`local`**: data lives in each person's own browser. Only for trying the portal out on one machine; nothing is shared.
- **`supabase`**: Supabase Postgres (shared team data). Fill in `supabase.url` and `supabase.publishableKey`. The app talks to the `portal-db` Edge Function, which verifies Clerk session tokens. Owner emails in `config.js` must match the emails seeded in that function / SQL.
- **`firestore`**: Firebase Firestore. Create a Firebase project, enable Firestore, fill in `firebase` in `config.js`, turn on Clerk's **Firebase integration** (Clerk dashboard > Integrations), deploy `firestore.rules`, and create the three documents listed at the top of that file.
- **Anything else**: write an adapter in `portal-runtime.js` with the same shape as `localAdapter()`.

### 3. Owner
Put the owner's sign-in email in `ownerEmails` in `config.js` (currently `ingagewithzenith@gmail.com`). The owner has full admin rights, approves access requests and can make other people admins in the Admin tab.

### 4. Kola chat
Deploy `api/kola.js` (it's written for Vercel; adapting it for Netlify, Cloudflare or Express is a few lines). Set these environment variables:
- `CLERK_SECRET_KEY`
- `ANTHROPIC_API_KEY`, from console.anthropic.com. Kola's chats are billed to this key.
- `KOLA_MODEL` (optional, default `claude-haiku-5-5`)

To turn the chat off, set `kolaEndpoint: false` in `config.js`.

### 5. Deploy
Upload the folder to any static host that can also run the `api/` function (Vercel works as-is: import the folder and add the environment variables).

## How access works
1. A new person presses **Enter** and signs in with Google, email or Discord.
2. They're not approved yet, so they see the join page and tap **Request access**.
3. An admin opens **Admin > Access requests** and taps **Approve** (or Decline).
4. The person reloads, presses Enter and creates their profile.

Approved people are listed in `config/approved`, and admins in `config/admins`.

## Data model

| Path | Contents |
|---|---|
| `profiles/<uid>` | `name, role, discord, bio, avatar` (256px JPEG data URL) |
| `members/<uid>` | `departments: [deptId], penalty` (total EXP deducted by sanctions) |
| `requests/<uid>` | `name, email, discord, imageUrl, status: pending / approved / declined, at` |
| `config/admins`, `config/approved` | `uids: []` |
| `settings/departments` | `list: [{id, name, color}]` |
| `settings/presets` | `list: [{title, points}]` |
| `tasks/<id>` | `kind: bounty / log / shift, title, desc, points, boost, depts, slots, due, closed, team` |
| `claims/<id>` | `taskId, uid, status: claimed / submitted / approved, note, awarded, mult, awardedBy, awardedAt, reviewedAt, feedback`. Team bounties add `team: true, members: [uid]` and one shared claim |
| `comments/<id>` | `taskId, uid, text, at` |
| `shoutouts/<id>` | `from, to, text, at` (no EXP) |
| `settings/iotw` | `weeks: { "<Monday date>": { uid, by, at } }` admin override for Intern of the Week |
| `shifts/<uid>` | `list: [{id, date, start, end, note, clockIn, clockOut}]` |
| `help/<uid>` | `tickets: [...]` |
| `sanctions/<uid>` | `list: [{id, exp, cat, reason, by, at}]` (that intern and admins only) |
| `public/join` | `applyUrl, contact, message` |
| `data/users/<uid>/state` | `seenLevel, notifSeen` (private) |

## Game rules (constants near the top of the script in `index.html`)
- EXP per approved task: `(50 + 10 x points) x mult`, where mult is 5 for production, camera operator observation, leading a tournament project, securing a sponsor and Zenith's Request
- Next level needs `100 + 25 x (level - 1)` EXP, up to Level 100
- Grades: E 15, D 30, C 45, B 60, A 75, S 90, SS 100
- Clocking out of a shift gives +3 Effort; sanctions subtract EXP
- Weekly shift target: 10 hours

## Not included
The scheduled **Kola agent** (scores the review queue against the IQP Rubric in Notion every 3 hours) is a Claude scheduled task that reads the Claude-hosted portal's database. It won't see data in this self-hosted version unless it's rewritten to read your new database.

