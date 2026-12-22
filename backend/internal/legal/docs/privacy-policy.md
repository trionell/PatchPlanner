<!--
DRAFT, written 2026-12-21. Not reviewed by a lawyer. Fill in every [BRACKET]
before publishing, and have someone qualified check it. Slice 61 serves this file.

Placeholders:
  [OPERATOR]            legal name of the person or company acting as data controller
  [CONTACT EMAIL]       address for privacy requests
  [DOMAIN]              the production domain
  [HOSTING PROVIDER]    the VPS company, and the country where the server is
  [SUPERVISORY AUTHORITY] e.g. Integritetsskyddsmyndigheten (IMY), Sweden
  [EFFECTIVE DATE]
Facts this draft states, each true of the code on 2026-12-21 or promised by a
planned slice. Re-check them before publishing:
  - users table: google_sub, email, name, picture_url, created_at, last_login_at (migration 036)
  - sessions: only a SHA-256 of the token is stored
  - cookies: session cookie + short-lived OAuth state cookie, both HttpOnly
  - localStorage: view state only (plot zoom/pan, dismissed notes)
  - no analytics, no third-party scripts; the profile picture is loaded from Google
  - backups kept 28 days off the server and 7 on it (deploy/backup.sh)
  - rate limits: Slice 59
  - audit log and terms acceptance: Slices 60 and 61
  - backups encrypted at Cloudflare R2, EU jurisdiction: deploy/OPERATIONS.md
  - web server logs 14 days, never sent off the server: deploy/logrotate-nginx
  - what Grafana Labs gets: deploy/config.alloy; the scrubbing is internal/logscrub
  - an owned event is deleted with its owner's account, shared or not (user's ruling 2026-12-21)
-->

# Privacy Policy

**Version 2 · Effective 2026-12-22**

This policy explains what personal data PatchPlanner (patchplanner.net) collects, why, and
what you can do about it.

The data controller is Gustav Råkeberg, reachable at info@patchplanner.net.

## In short

- We collect what we need to sign you in and to store the plans you make.
- No advertising, no analytics, no tracking cookies, and we never sell data.
- The people you share an event with see your name, email address and picture.
  Nobody else does.
- You can export your data and delete your account yourself, at any time.

## 1. What we collect

**From Google, when you sign in:**

- your Google account identifier, email address, name, and the address of your
  profile picture.

We do not get your Google password, contacts or any other Google data.

**When you use the Service:**

- **Your content:** events, inventories, prices, patch lists, stage plots, files
  you import, and everything else you enter.
- **Collaboration:** which events you belong to, with which role, and who invited
  whom.
- **Account records:** when you signed up and last signed in, your account status,
  and which version of the Terms of Service you accepted and when.
- **Security records:** sign-ins and administrator actions, with time and IP
  address.
- **Sessions:** a record of each signed-in session. We store only a scrambled
  (hashed) form of the session key, never the key itself.
- **Server logs:** the web server records IP address, browser type, the address
  requested and the time, for each request.

## 2. Why we use it, and the legal basis

| Purpose | Data | Legal basis (GDPR) |
|---|---|---|
| Signing you in and providing the Service | account data, sessions, your content, collaboration | contract (Art. 6(1)(b)) |
| Showing collaborators who is on an event | name, email address, picture | contract (Art. 6(1)(b)) |
| Recording that you accepted the terms | acceptance record | contract (Art. 6(1)(b)) |
| Keeping the Service secure and preventing abuse | security records, server logs | legitimate interest (Art. 6(1)(f)) |
| Telling you about important changes, such as new terms or a paid plan | email address | contract (Art. 6(1)(b)) |
| Meeting legal obligations | any of the above, as required | legal obligation (Art. 6(1)(c)) |

We do not use your data for advertising or profiling, and we do not make automated
decisions about you.

## 3. Who can see your data

- **People you share an event with** see that event, and your name, email address
  and profile picture.
- **Other users** do not see your name or email address unless you share an event
  with them.
- **The administrator** sees account information: name, email address, sign-up
  and sign-in times, status, and how many events and inventories you have. The
  administrator does not view your events or inventories unless you invite the
  administrator to one. The administrator has technical access to the database and
  uses it only as described in section 5 of the Terms of Service.
- **Yelles AB** runs the server the Service is stored on. It processes data on our
  behalf.
- **Cloudflare, Inc.** stores the backups, in the EU. They are encrypted before they
  leave our server, and Cloudflare does not have the key.
- **Grafana Labs** receives the technical log and measurements that tell us when
  something is broken. We remove IP addresses and email addresses from them
  first, and they do not say who made a request.
- **Google** provides the sign-in, under Google's own privacy policy. Your profile
  picture is loaded from Google's servers, so Google sees your IP address when the
  picture is shown.

We do not sell or rent personal data to anyone. We hand it to authorities only
when the law requires it.

## 4. Where your data is stored

Your data is stored on a server in Sweden, operated by
Yelles AB. Encrypted backups are stored by Cloudflare in data centres in the EU.
Cloudflare and Grafana Labs are American companies. Sign-in goes through Google, which may process data outside the
EU/EEA under its own safeguards.

## 5. How long we keep it

| Data | Kept for |
|---|---|
| Account and your content | until you delete it or your account |
| Sessions | until you sign out or the session expires |
| Server logs, on our server and at Grafana Labs | 14 days |
| Security records | 12 months; after an account is deleted they are kept without the email address |
| Backups | 30 days. Data deleted from the Service disappears from the backups within 30 days |

**When you delete your account,** we delete your account data and the content you
own. That includes every event you own, even one other people are members of:
it is deleted for them too. Changes you made to events owned by other people stay in those
events, because they are part of someone else's plan.

## 6. Cookies and local storage

We use only what the Service needs to work, so we do not ask for cookie consent:

- **Session cookie:** keeps you signed in. Not readable by scripts on the page.
- **Sign-in state cookie:** protects the Google sign-in against forgery. Lasts a
  few minutes.
- **Your browser's local storage:** remembers view settings on this device, such as
  the zoom of a stage plot and notes you have dismissed. It never leaves your
  device.

No analytics or advertising cookies, and no third-party scripts.

## 7. Your rights

You have the right to:

- **see** the data we hold about you, and **get a copy** of it. Use *Download my
  data* on your Account page, or write to us;
- have incorrect data **corrected**. Your name and picture come from Google and
  update when you next sign in;
- have your data **deleted**. Use *Delete account* on your Account page;
- **object to** or **restrict** some processing;
- **complain** to a supervisory authority, such as Integritetsskyddsmyndigheten (IMY), Sweden.

Write to info@patchplanner.net for anything the settings do not cover. We answer within
one month.

## 8. Security

Connections are encrypted (HTTPS). Session keys are stored only in hashed form.
Every request is checked against your access to the event or inventory it
concerns, and access is rate-limited. Backups are kept with a different
provider than the server, encrypted. Copies from the last 7 days are also on the
server itself. If a
breach puts your data at risk, we tell you and the supervisory authority as the
law requires.

## 9. Children

The Service is not intended for anyone under 16, and we do not knowingly collect
their data.

## 10. Changes

If we change this policy in a way that matters to you, we tell you in the Service
before it takes effect.
