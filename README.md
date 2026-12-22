# Task Track

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-43853D?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![Neon](https://img.shields.io/badge/Neon_PostgreSQL-00E699?logo=neon&logoColor=black)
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

Task Track är en komplett fullstack-applikation för att hantera personliga uppgifter (to-dos). Backend är byggd i Express (Node.js) och använder Neon PostgreSQL för lagring av användare och uppgifter. Frontend är en ren HTML/CSS/JS-klient som serveras av Express. Systemet stödjer inloggning/utloggning, skapande/redigering/borttagning av uppgifter, markering som klara, sortering, kategorier och deadlines med visuella varningar när 1 dag eller 1 timme återstår.

**Arkitektur och drift:**

- **Databas:** Användare och uppgifter lagras i Neon PostgreSQL via `pg`.
- **Miljövariabler:** `SESSIONSECRET` och `DATABASE_URL` läses från applikationens miljövariabler eller en lokal `.env`-fil.
- **Säkerhetshuvuden:** `helmet` sätter bland annat en Content Security Policy som bara tillåter skript från den egna domänen.
- **Deployment:** Applikationen kan driftsättas som en Render Web Service.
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
├─ nodemon.json
├─ package.json
├─ README.md
├─ server.js
├─ public/
│  ├─ 404.html
│  ├─ about.html
│  ├─ footer.js
│  ├─ index.html
│  ├─ index.js
│  ├─ manifest.webmanifest
│  └─ styles.css

```

## English Summary

Task Track is a `Node.js` and `Express` app with a static frontend. Users can register/login, then create, edit, delete and mark tasks as done. All data is stored in Neon PostgreSQL. Secrets are managed via environment variables or a local `.env` file.

## Lokal utveckling

För att köra projektet lokalt måste du skapa en `.env`-fil i projektroten med följande innehåll:

```env
SESSIONSECRET=din-super-hemliga-sträng
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require
```

Använd Neon connection string som `DATABASE_URL` och en egen lång, slumpmässig `SESSIONSECRET`. Dessa variabler krävs för att backend ska starta lokalt.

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

**Deploy to Render:**

1. Skapa en Web Service från Git-repositoryt och använd `npm install` som build command och `npm start` som start command.
2. Lägg till följande environment variables i Render:
   - `DATABASE_URL` – Neon PostgreSQL connection string (inkludera `sslmode=require`)
   - `SESSIONSECRET` – en lång, slumpmässig sessionsnyckel
3. Render tillhandahåller `PORT` automatiskt. Sätt `NODE_ENV=production` för säkra sessionscookies.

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
- Per-användarlagring: Uppgifter sparas i Neon PostgreSQL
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

- **users**: `id` (PK), `username` (unik), `passwordHash`
- **tasks**: `id` (PK), `userId` (FK), `taskText`, `priority`, `deadline`, `category`, `done`
- **remember_tokens**: `id` (PK), `userId` (FK), `token` (SHA-256-hash), `expiresAt`
- **sessions**: `sid` (PK), `sess`, `expire`

Foreign keys cascade-delete tasks and remember tokens when a user is deleted.

## Utvecklare

Alaa Alsous

## Språk, Plattform, Verktyg

- Språk: JavaScript
- Plattform: Node.js / Express; Frontend: HTML/CSS/JS
- Databas: Neon PostgreSQL
- Hemligheter: Render environment variables eller lokal `.env`-fil
- Deployment: Render Web Service
- Verktyg: VS Code, Nodemon