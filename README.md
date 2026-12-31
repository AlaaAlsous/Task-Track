# Task Track

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-43853D?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white)
![VS Code](https://img.shields.io/badge/VS%20Code-007ACC?logo=visualstudiocode&logoColor=white)
![Nodemon](https://img.shields.io/badge/nodemon-76D04B?logo=nodemon&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

<p align="center">
  <img src="public/Assets/task-track-login.png" alt="Inloggning" width="250"/>
</p>

<p align="center">
  <img src="public/Assets/task-track-home.png" alt="Startsida" width="600"/>
</p>

## Beskrivning

Task Track är en komplett fullstack-applikation för att hantera personliga uppgifter (to-dos). Backend är byggd i Express (Node.js) och använder PostgreSQL för lagring av användare och uppgifter. Frontend är en ren HTML/CSS/JS-klient som serveras av Express. Systemet stödjer inloggning/utloggning, skapande/redigering/borttagning av uppgifter, markering som klara, sortering, kategorier och deadlines med visuella varningar när 1 dag eller 1 timme återstår.

**Arkitektur och drift:**

- **Databas:** Användare och uppgifter lagras i PostgreSQL via `pg`.
- **Miljövariabler:** `SESSIONSECRET` och `DATABASE_URL` läses från applikationens miljövariabler eller en lokal `.env`-fil.
- **Säkerhetshuvuden:** `helmet` sätter bland annat en Content Security Policy som bara tillåter skript från den egna domänen.
- **Deployment:** Applikationen kan köras på valfri server med Node.js 22 och PostgreSQL.
- **Sessions:** Sessionscookies används för autentisering. Sessionerna lagras i PostgreSQL och finns kvar när servern startas om. API:t är uppdelat i auth-endpoints och tasks-endpoints. Frontenden kommunicerar med API:t via fetch-anrop och renderar listor, formulär och notifieringar direkt i DOM.

**Backend-exponering:**

- Autentisering (`/api/auth/*`): Registrering kräver ett lösenord på minst 8 tecken, hashar lösenord med bcryptjs (cost 10) och sparar användare i PostgreSQL. Inloggning verifierar hash och sätter en sessionscookie (`sid`). Utloggning tar bort sessionen. Registrering och inloggning är begränsade till totalt 20 försök per 15 minuter och IP-adress. `GET /api/auth/me` returnerar inloggad användare eller `401` om ingen session finns.
- Uppgifter (`/api/tasks`): Alla endpoints är skyddade bakom session. Uppgifterna sparas per användare i tabellen `tasks` i PostgreSQL. Skapa (`POST`) kräver minst `taskText`. Uppdatera (`PATCH /:id`) validerar fält: `priority` måste vara en av `Low|Medium|High`, `category` en av `Private|Work|School|No Category`, och `deadline` måste vara en ISO-tid med tidszon (t.ex. `2026-12-20T14:00:00.000Z`) eller `null`. Borttagning (`DELETE /:id`) tar bort uppgiften.

Frontenden (under `public/`) presenterar ett enkelt UI:

- Startsida med formulär för ny uppgift (text, prioritet, deadline, kategori) och en lista med befintliga uppgifter.
- Inloggningsmodal med växling mellan "Sign In" och "Register"; efter inloggning ändras nav-länken till "Sign Out (username)".
- Sorteringsalternativ: efter ID, prioritet eller kategori; default-sortering är efter närmaste deadline.
- Visuella indikatorer: uppgifter inom 1 dag eller 1 timme markeras (klasser `one-day-left`, `one-hour-left`), utgången deadline markeras med `Expired!`. När en uppgift markeras som klar visas en kort notifiering och notifieringar visas när en uppgift skapas, uppdateras, eller tas bort, så att användaren alltid får tydlig feedback på sina handlingar.

## Projektstruktur

```text

Task-Track/
├─ admin.js
├─ database.js
├─ nodemon.json
├─ package.json
├─ README.md
├─ registration.js
├─ server.js
├─ settings.js
├─ storage.js
├─ public/
│  ├─ 404.html
│  ├─ about.html
│  ├─ footer.js
│  ├─ index.html
│  ├─ index.js
│  ├─ manifest.webmanifest
│  └─ styles.css

```

## Lokal utveckling

För att köra projektet lokalt måste du skapa en `.env`-fil i projektroten med följande innehåll:

```env
SESSIONSECRET=din-super-hemliga-sträng
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE
```

Använd adressen till din PostgreSQL-databas som `DATABASE_URL` (lägg till `?sslmode=require` om databasen kräver SSL) och en egen lång, slumpmässig `SESSIONSECRET`. Dessa variabler krävs för att backend ska starta lokalt.

**Driftsättning:**

1. Använd `npm install` som build command och `npm start` som start command.
2. Lägg till följande miljövariabler:
   - `DATABASE_URL` – adressen till PostgreSQL-databasen
   - `SESSIONSECRET` – en lång, slumpmässig sessionsnyckel
   - `NODE_ENV=production` – ger säkra sessionscookies, som kräver HTTPS
   - `PORT` – valfri, standard är `3000`
   - `ADMIN_API_KEY` – valfri, nyckeln för App Admin (minst 32 tecken). Utan den är admin-delen avstängd

**Styra appen från App Admin:**

Med `ADMIN_API_KEY` startar en admin-del på port `8090`. Där kan App Admin se antalet konton, öppna eller stänga för nya konton och skapa inbjudningskoder som fungerar en gång i 7 dagar. App Admin kan också visa och ta bort konton och ändra gränserna för lagring.

- Porten ska bara nås inom serverns interna nätverk. Lägg den aldrig under **Ports Exposes** eller **Port Mappings** i Coolify.
- Nya konton är öppna för alla tills något annat väljs i App Admin. Valet sparas i databasen.
- Uppgifterna får ta högst 50 MB per användare och 5 GB för hela appen, tills något annat väljs i App Admin. Bara själva uppgifterna räknas. När det är fullt går det att läsa, bocka av och ta bort uppgifter, men inte att spara mer. En sänkt gräns raderar inget.
- Kontolistan visar användarnamnet, när kontot skapades och hur mycket det sparar, men aldrig uppgifter eller lösenord. Äldre konton saknar datum.
- Ett borttaget konto försvinner med alla sina uppgifter och loggas ut direkt på alla enheter. Det går inte att ångra.

## Huvudmeny

Webbgränssnittet innehåller:

- Home – Startsidan med uppgiftslistan
- Add Task – Formulär för att lägga till ny uppgift
- View Tasks – Scroll/sektion för alla uppgifter
- About – Statisk infosida
- Sign In / Sign Out – Inloggning/utloggning via modal

Status visas i UI:t: antal uppgifter totalt, antal klara, samt visualisering av deadlines. Notifieringar bekräftar åtgärder (t.ex. "Task Added!", "Task Deleted!").

## Sorterings- och filtreringsval

- Sort by ID – Sorterar efter uppgifts-ID
- Sort by Priority – Sorterar efter prioritet (High, Medium, Low)
- Sort by Category – Sorterar efter kategori (Private, Work, School, No Category)
- Default-sortering – Efter närmaste deadline

## Funktioner

- Autentisering: Registrering, inloggning, utloggning via sessionscookies
- Kom ihåg mig: valfri kryssruta vid inloggning som håller användaren inloggad i upp till 180 dagar (hashad token i tabellen `remember_tokens`)
- Per-användarlagring: Uppgifter sparas i PostgreSQL
- CRUD för uppgifter: Skapa, hämta, uppdatera (text, done, deadline, kategori, prioritet), ta bort
- Deadlines: Varningar för ≤1 dag kvar, ≤1 timme kvar, och utgången deadline (Expired!)
- Sortering och räkning: Antal totalt/klara; sortera efter ID/prioritet/kategori eller deadline
- Inline-redigering: Direktredigering av uppgift med "Save"/"Cancel"
- Notifieringar: Bekräftelser vid add/update/complete/delete

## Så här kör du programmet

1. Klona eller öppna projektet
2. Installera beroenden

```powershell
npm install
```

3. Starta utvecklingsserver:

```powershell
npm run dev
```

Alternativt start utan nodemon:

```powershell
npm start
```

## Vad användaren gör efter att programmet startar

- Inloggning: Klicka på "Sign In" i nav, använd modal för login/registrering
- Skapa uppgift: Fyll i text, prioritet, deadline och kategori, klicka "Add"
- Hantera uppgifter:
  - Markera som klar (checkbox)
  - Redigera ("Edit" → ändra → "Save"/"Cancel")
  - Ta bort ("X")
- Sortering: Kryssa i önskad sortering (ID/Priority/Category) eller kör default (deadline)
- Notifieringar: Bekräftelser visas kort i nederkant

## API-endpoints

Autentisering

- GET /api/auth/registration – Visar om nya konton är stängda eller kräver en inbjudningskod
- POST /api/auth/register – Skapar användare och loggar in
- POST /api/auth/login – Loggar in
- POST /api/auth/logout – Loggar ut
- GET /api/auth/me – Hämtar inloggad användare

Hälsa

- GET /health – Visar om servern och databasen är igång (`200` eller `503`)

Uppgifter (kräver inloggning)

- GET /api/tasks – Hämtar alla uppgifter för användaren
- POST /api/tasks – Skapar ny uppgift
- PATCH /api/tasks/:id – Uppdaterar uppgift (done, text, deadline, kategori, prioritet)
- DELETE /api/tasks/:id – Raderar uppgift

## Databasstruktur (PostgreSQL)

Tabellerna skapas automatiskt vid första körning:

- **users**: `id` (PK), `username` (unik), `passwordHash`, `createdAt`
- **tasks**: `id` (PK), `userId` (FK), `taskText`, `priority`, `deadline`, `category`, `done`
- **remember_tokens**: `id` (PK), `userId` (FK), `token` (SHA-256-hash), `expiresAt`
- **sessions**: `sid` (PK), `sess`, `expire`
- **app_settings**: `id` (PK), `registration` (`open`, `code` eller `closed`), `storagePerUserBytes`, `storageTotalBytes`
- **invites**: `id` (PK), `codeHash` (SHA-256-hash), `note`, `createdAt`, `expiresAt`, `usedAt`

Foreign keys cascade-delete tasks and remember tokens when a user is deleted.

## English Summary

Task Track is a `Node.js` and `Express` app with a static frontend. Users can register/login, then create, edit, delete and mark tasks as done. All data is stored in PostgreSQL. Secrets are managed via environment variables or a local `.env` file.

Run locally:

```bash
cd Task-Track
npm install
npm run dev
```

Or start without nodemon:

```bash
npm start
```

## Utvecklare

Alaa Alsous

## Språk, Plattform, Verktyg

- Språk: JavaScript
- Plattform: Node.js / Express; Frontend: HTML/CSS/JS
- Databas: PostgreSQL
- Hemligheter: Miljövariabler eller lokal `.env`-fil
- Verktyg: VS Code, Nodemon