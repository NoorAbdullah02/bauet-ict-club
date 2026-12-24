# BAUET ICT Club — Admin Guide (Banglish)

Admin panel-er **prutita jiনিস kibhabe use korte hoy** — ekdom shuru theke.
Je kono jaygay content add/edit korle website ar phone-er app **nijei** update hoy; alada kore "publish" korar dorkar nei.

---

## 0. Shuru kora

- **Login:** website thikana + `/admin` → যেমন `https://bauet-ict-club.onrender.com/admin`
  Username: `admin` · Password: apnar jana ache.
- Baam pashe **4-ta group**: Overview · People · Content · System.
- Upor-e-r theme button diye admin-er light/dark bodlano jay.
- Niche **"Open website"** diye public site-e jawa jay.

---

## 1. OVERVIEW

### Dashboard
Puro club-er ek nojore chhobi: koto application এসেছে, department onujayi, committee-te koto jon, latest application.
Ekhane shudhu **dekha** jay — bodlanor kichu nei. Kaj shuru korar age ekbar chokh bulie nin.

### Visitors
Website-e ke koto bar eseche: top page, device, kon desh/jayga theke, soptaho-onujayi graph.
Keu na dhukle khali thakbe — eta normal.

---

## 2. PEOPLE (sobcheye important)

### Applications
Committee / general member / ambassador form bhorle sob ekhane jma hoy.
- Protiti application khule **details** dekhun.
- Pochondo hole **approve** korun → committee member hoye jabe (Team page-e uthbe)।
- Pending gulo baam menu-te ekta **badge/number** diye dekha jay.

### Committee (sobar age ETA koren)
Team page-ta ekhan theke-i bhore.
1. **Launch a committee** diye notun session banan — naam din (জেমন "Summer 2027"), **First day** ar **Last day** din.
   - "Copy from / Start from" diye age-r committee-r structure copy kora jay.
2. Committee khule **member add** korun: naam, post (President, Secretary...), chhobi, department.
3. Je committee ekhon cholche take **"Set as Current Committee"** korun → oitai website-e dekhabe।
4. **View people** / **Download** (Excel) diye list namano jay.
5. **Transfer people** diye ek committee theke onno committee-te manush soriye newa jay.

> Home page-er boro **"Members" counter** tokhon-i ashe jokhon **10+ jon** member thake. Kom hole lukano thake (bananо songkhya dekhai na)।

---

## 3. CONTENT

### Events (Event Studio)
**New event** → ekta soja step-by-step studio:
1. **Event title** din.
2. **Date / time / location** din, chhobi dite paren.
3. **Registration method** beছে nin:
   - **Club form** — nijeder form (payment, limit, question soho),
   - **Google Form / link** — nijer link boshiye din,
   - **Create without form** — shudhu ghoshona, sign-up lagbe na.

Event bananor por oi event-e ja ja kora jay:
- **See who registered** — ke ke sign up korechhe (Registrations)।
- **Check-in desk** — onushthaner din ticket/QR scan kore hajira newa, certificate PDF ber kora.
- **Copy registration link** — link ta share korar jonno.
- Registrations page-e **Excel/CSV download**, batch/department onujayi bhag.

> **3+ ta** event hole home page-e "Events" counter show korbe. Calendar-e event nijer tarikh-e boshbe.

### Notices
Choto ghoshona (class moved, notun result...)।
- **Pinned** korle upor-e thake, home page-eo dekhay.
- > ⚠️ Live-e ekhon ekta test notice ache — **"c++ workshop — not come"** — eta ekhan theke **muche din**.

### Points
Manually kauke point/badge dewa (jemon desk chalanor jonno bonus):
- Person-er e-mail, point, ar karon (reason) din → leaderboard-e jog hobe.
- Event-e asle emnitei 10 point hoy; ETA extra-r jonno.

### Quizzes
Weekly Quiz banan: **Title**, **koto tarikh porjonto khola (Closes)**, **protiti thik uttor-e koto point**.
- Member-ra e-mail confirm kore khele, point leaderboard-e jay.
- Quiz na thakle quiz page "check back soon" dekhay.

### Gallery
Club-er chhobi upload → home page-er **Campus Life** section ferot ashe (5-6 ta hole bhalo)। Chhobi na thakle section nijei lukono thake.

### Achievements
Club / member-er puroskar, milestone → Achievements page + app-er Stats-e.

### Posts
Boro lekha / blog-dhoroner content (dorkar na hole khali thaklei cholbe)।

### Aro Content (baam menu-te alada):
| Section | Ki |
|---|---|
| **Projects** | Member-der banano project (home counter 3+ e ashe) |
| **FAQ** | Sadharon proshno-uttor |
| **Advisor** | Teacher/upodeshta — Team page-er upor-e |
| **Weekly session** | Protibar-er practice (jemon "Friday · 4PM · CP · Lab 1") — calendar + terminal `week` |
| **Contest** | Hackathon/contest, team ar registration soho |
| **Resource** | Slide, note, tutorial |
| **Job** | Job / internship post |
| **Sponsor** | Partner/sponsor — na thakle home "Become our partner" dekhay |
| **Testimonial** | Member-der motamot |

---

## 4. SYSTEM

### Forms
Event-er baire-o alada form banano jay (feedback, survey...):
- **Ready-made template** nin, ba **blank** theke shuru korun.
- Color, **payment** (kon kon way), **limit** (koto jon), **feedback email** set kora jay.
- Link-er naam bodlale **purono link kaj kora bondho** hoy — khyal rakhben.

### Messages (Inbox)
Contact page theke pathano message sob ekhane. Search kore khuje reply korun.

### Newsletter
Subscriber-der email:
- **Subject** + **Message** likhe pathano jay; unsubscribe link automatic jog hoy.
- Age **"Send test"** diye nijer email-e ekbar jachai korun.
- Email setup na thakle warning dekhabe (Settings → Service status dekhun)।

### Downloads
Sob data (members, events, registrations...) **Excel / CSV / JSON** kore namano jay — backup ar report-er jonno kaje lage.

### Trash
Muche fela jiনিস ekhane kichu din thake — **restore** kora jay. Permanent delete-er age ekbar bhebe nin.

### Activity
Ke kon somoy ki bodlechhe tar log (main admin dekhte pay)।

### Settings
Website-er lekha ekhan theke bodlano jay:
- **Page headings**, **Home page & footer**, **mission / vision / goal**, **tagline**.
- **Contact & social** — email, Facebook, phone, address.
- **Demo/test data** thakle **"Remove demo data"** diye porishkar.
- Kichu sensitive bodol-er age **password confirm** chaibe — eta safety.
- **Service status**-e connection (email, database, Telegram) ok kina dekha jay, test email pathano jay, Telegram chat unlink kora jay.
- **Security**-te admin-er **username / password bodlano** jay (password 10+ okkhor)।

---

## 5. Kon order-e korle sobcheye tatka-taka "jibonto" dekhabe

1. **Committee** → current session-e member + chhobi (Team page bhore)।
2. **Gallery** → 5-6 ta chhobi (Campus Life ashe)।
3. **Events** → 1-2 ta event (home + calendar bhore)।
4. **Weekly session** → protibar-er practice.
5. **Notices** → test notice muche, 1-2 ta asol notice।
6. Baki: FAQ, Projects, Achievements, Advisors — somoy moto.

---

## Tips

- **Chhobi:** boro file dilei hobe, server nijei compress kore (Cloudinary)। Mukh-soja, square-er kachakachi chhobi avatar-e sobcheye bhalo boshe.
- **Email:** form submit / event sign-up-e automatic email jay. Settings → Send test diye ekbar check korben.
- **App:** website-e ja din, phone-er app-eo chole ashe — alada kichu korar dorkar nei.
- **Home page:** bananо songkhya ar nei — Members 10+, Events/Projects 3+ holei oi counter gulo nijei ashbe.

---

*Ei guide project-e `ADMIN-GUIDE.md` file-e ache — jekhono khule dekhte parben.*
