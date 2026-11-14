# Web Communications Tool

A web app for faculty to message each other, share files, and track tasks in one place, instead of across email threads and shared drives.

Built for my ENGR 4900 practicum at Robert Morris University, supervised by Dr. Nader Kesserwan. The requirements and design are in the SRS document submitted for the course.

## Stack

| Part | Tech |
| --- | --- |
| Front end | React (Vite) |
| Back end | Node.js, Express |
| Real time | Socket.IO |
| Database | PostgreSQL |
| Auth | Passport (email and password), bcrypt, sessions stored in Postgres |
| Tests | Jest, Supertest |
| CI | GitHub Actions |
| Hosting | Render |

## Project layout

```
client/            React app
  src/
    pages/         full screens (login, sign up, home, workspace)
    components/    pieces used inside pages (workspace list, members tab)
server/
  src/
    app.js         Express setup (security headers, sessions, routes)
    index.js       starts the HTTP server and Socket.IO
    config.js      reads environment variables
    permissions.js who is allowed to do what
    auth/          login, logout, session
    db/            connection pool, migrations, seed data
    realtime/      Socket.IO setup
    users/         user queries and the directory search
    workspaces/    workspaces and their members
  tests/
```

## Running it locally

You need Node 20 or newer and PostgreSQL 16.

1. Install packages from the repo root:

   ```
   npm install
   ```

2. Start Postgres. With Docker:

   ```
   docker compose up -d
   ```

   This also creates the `facultyhub_test` database the tests use. Without Docker, install PostgreSQL and create two databases, `facultyhub` and `facultyhub_test`.

3. Copy the env file and fill it in:

   ```
   cp server/.env.example server/.env
   ```

4. Create the tables and load demo data:

   ```
   npm run migrate
   npm run seed
   ```

   The seed creates `admin@example.edu` and three other demo users. Their password is whatever you set as `SEED_ADMIN_PASSWORD`. All of this data is made up.

5. Run the server and the client in two terminals:

   ```
   npm run dev:server
   npm run dev:client
   ```

   Open http://localhost:5173.

## Tests

```
npm test
npm run lint
```

The integration tests need the `facultyhub_test` database. They wipe it on every run, so don't point `TEST_DATABASE_URL` at anything you care about.

## API so far

All routes are under `/api` and need a login unless noted.

| Method and path | What it does | Who can use it |
| --- | --- | --- |
| POST /auth/signup | Create an account | Anyone |
| POST /auth/login | Log in | Anyone |
| POST /auth/logout | Log out | Logged in |
| GET /auth/me | Current user | Logged in |
| GET /users?q= | Search the directory by name or email | Logged in |
| GET /workspaces | My workspaces (admins see all) | Logged in |
| POST /workspaces | Create a workspace | Logged in |
| GET /workspaces/:id | Workspace details and members | Member or admin |
| POST /workspaces/:id/members | Add a member (`{ "userId": 5 }`) | Owner or admin |
| DELETE /workspaces/:id/members/:userId | Remove a member | Owner or admin |

People outside a workspace get 404 instead of 403, so they can't tell which workspaces exist. Archived workspaces are read-only, and the last owner of a workspace can't be removed.

## Deploying to Render

One web service plus one Render Postgres database.

- Language: Node
- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm run migrate && npm start`
- Environment:
  - `NODE_ENV=production`
  - `NODE_VERSION=22`
  - `DATABASE_URL` (the Internal Database URL from the Render database)
  - `SESSION_SECRET` (a long random string)
  - `ALLOWED_EMAIL_DOMAINS` (optional, limits who can sign up)

`--include=dev` is there because Vite is a dev dependency and `npm ci` skips those when `NODE_ENV` is production. Migrations run on start so they always hit a reachable database. Ones that already ran are skipped.

In production Express serves the built React app, so the site and the API live on the same domain.

## Status

Done so far:

- Database schema for users, workspaces, conversations, messages, tasks, and files
- Login, logout, session check, account lockout after 5 failed attempts
- Sign up, with an optional email domain lock (`ALLOWED_EMAIL_DOMAINS`)
- Socket.IO connection that shares the login session
- Permission rules with unit tests
- CI running lint, tests, and the client build on every push
- Workspaces: create, list, and open one
- Workspace page with Chat, Board, Files, and Members tabs (Members works, the rest are placeholders)
- Members: view the list, search the directory and add people, remove people. New members also join the workspace chat channel

Next up:

- Messaging
- Task board
- File uploads
- Admin screens and CSV user import
