# BAUET ICT Club — Admin Guide (Banglish)

Website-ta ekhon technically perfect. "Khali khali" lagar ekta-i karon — **asol content nei**.
Admin panel theke niche-r order-e content dile website ar app duto-i bhore uthbe.

> **Login:** website-er thikana + `/admin`
> যেমন: `https://bauet-ict-club.onrender.com/admin`
> Username: `admin` · Password: apnar ЕTA jana ache.
>
> Je kono content add/edit korle website ar app **nijei** update hoy (version number bump hoy),
> alada kore kichu publish korte hobe na.

---

## Priority 1 — Je gulo sobar age chokhe pore

### 1. Committee member (Team page + home page)
Admin → **Committee** (People group).
- Current session **Summer 2027**-e member add korun: naam, post (President, Secretary...), chhobi, department.
- Chhobi ta clear, mukh-soja hole bhalo — gol avatar-e mukh thik moto boshbe.
- **Kmpokkhe 10 jon** member hole home page-er boro "Members" counter ta nijei show korbe.
  (10-er kom hole counter lukano thake — bananо songkhya dekhai na.)

### 2. Gallery chhobi (home page-er "Campus Life")
Admin → **Gallery** (Content group) → chhobi upload.
- 5-6 ta asol club-er chhobi dile home page-e **Campus Life** section ta ferot ashbe.
- Chhobi na thakle section ta nijei lukano thake (nokol stock chhobi ar nei).

### 3. Event (home page + Events page + calendar)
Admin → **Events** → **New event** (Event Studio).
- Porer workshop / seminar / contest-er tarikh, somoy, jayga din.
- **3+ ta** event hole home page-er "Events" counter show korbe.
- Calendar view-e event gulo nijer tarikh-e boshbe.

### 4. Weekly session (calendar-e protibar)
Admin → **Weekly session** (Content group).
- Jemon: "Friday · 4 PM · CP practice · CSE Lab 1".
- Eta calendar-e protiti oi-din-e repeat hobe, ar home page-er terminal-e `week` likhle dekhabe.

---

## Priority 2 — Page gulo bhorano

| Ki add korben | Admin section | Kothai dekha jay |
|---|---|---|
| Notice / ghoshona | **Notices** | Home + Notices page + terminal `notices` |
| Project | **Projects** | Projects page + home counter (3+) |
| Award / achievement | **Achievements** | Achievements page + app Stats |
| FAQ | **FAQ** | FAQ page |
| Advisor / teacher | **Advisor** | Team page-er upor-e |
| Contest | **Contest** | Contests page (team, registration soho) |
| Quiz | **Quizzes** | Weekly Quiz page + leaderboard |
| Job / internship | **Job** | Jobs page |
| Resource (slide/note) | **Resource** | Resources page |
| Sponsor / partner | **Sponsor** | Home "Partners" (na thakle "Become our partner") |

---

## Priority 3 — Puro na-dorkari porishkar

- **"c++ workshop — not come"** notice ta test-er moto — Admin → **Notices** theke muche din.
- Admin → **Settings**-e club-er intro text, mission, vision, tagline nijer vasha-y bodlano jay.
- Admin → **Settings** → test data thakle "Remove demo data" diye porishkar kora jay.

---

## Tips

- **Chhobi:** boro file dile server nijei compress kore (Cloudinary). Square-er kachakachi chhobi avatar-e sobcheye bhalo.
- **Email:** keu form bhorle / event-e sign up korle automatic email jay. Settings → "Send test" diye ekbar jachai kore niben.
- **App:** website-e content dile phone-er app-e-o chole ashe — alada kichu korte hobe na.
- **Order:** Committee → Gallery → 1-2 ta Event — eituku dilei website "jibonto" dekhabe.

---

*Ei guide ta project-er `ADMIN-GUIDE.md` file-e ache — jekhono kholе dekhte parben.*
