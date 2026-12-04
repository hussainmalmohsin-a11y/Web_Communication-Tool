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
    pages/         full screens (login, home, workspace, messages, admin, profile)
    components/    pieces used inside pages (chat thread, task board, file list...)
    hooks/         shared React hooks (conversation list, directory search)
    socket.js      the one shared Socket.IO connection
server/
  src/
    app.js         Express setup (security headers, sessions, routes)
    index.js       starts the HTTP server and Socket.IO
    config.js      reads environment variables
    permissions.js who is allowed to do what
    auth/          login, logout, passwords
    db/            connection pool, migrations, seed data
    realtime/      Socket.IO setup and rooms
    users/         directory, admin user management, CSV import
    workspaces/    workspaces and their members
    conversations/ direct, group, and workspace chat
    tasks/         task board
    files/         uploads, downloads, file type checks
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

`npm test -- --coverage` also checks coverage. CI fails if lines or statements drop under 70% (NFR-MNT-01).

### Load test (AC-10)

With the server running and the seed loaded:

```
LOAD_URL=http://localhost:4000 LOAD_EMAIL=jordan.lee@example.edu LOAD_PASSWORD=your-seed-password npm run load-test -w server
```

It keeps 50 connections busy for 30 seconds on the main screens and passes if 97.5% of requests finish within 300 ms with no errors. On Windows PowerShell, set the three variables first with `$env:LOAD_URL = '...'` and so on, then run `npm run load-test -w server`. Never point it at a server real people are using.

### Postman

`docs/postman/faculty-platform.postman_collection.json` has a request for every endpoint. Import it, set the `password` variable, and run "Log in" first.

## API

All routes are under `/api` and need a login unless noted.

| Method and path | What it does | Who can use it |
| --- | --- | --- |
| POST /auth/signup | Create an account | Anyone |
| POST /auth/login | Log in | Anyone |
| POST /auth/logout | Log out | Logged in |
| GET /auth/me | Current user | Logged in |
| POST /auth/password | Change your own password | Logged in |
| GET /users?q= | Search the directory by name or email | Logged in |
| GET /users?all=1 | Every user, for the Admin screen | Admin |
| POST /users | Create a user with a temporary password | Admin |
| PATCH /users/:id | Edit or deactivate a user | Admin, or yourself for name and department |
| POST /users/:id/reset-password | Give a user a new temporary password | Admin |
| POST /users/import | Import users from CSV text | Admin |
| GET /workspaces | My workspaces (admins see all) | Logged in |
| POST /workspaces | Create a workspace | Logged in |
| GET /workspaces/:id | Workspace details and members | Member or admin |
| PATCH /workspaces/:id | Rename, edit description, archive, unarchive | Owner or admin |
| POST /workspaces/:id/members | Add a member (`{ "userId": 5 }`) | Owner or admin |
| PATCH /workspaces/:id/members/:userId | Make someone owner or member | Owner or admin |
| DELETE /workspaces/:id/members/:userId | Remove a member | Owner or admin |
| GET /conversations | My conversations with unread counts | Logged in |
| POST /conversations | Start a direct or group conversation | Logged in |
| GET /conversations/:id/messages?before= or ?after= | A page of 50 messages | Participant |
| POST /conversations/:id/messages | Send a message, with `attachmentIds` for files in a workspace chat (the socket is the usual way) | Participant |
| PATCH /messages/:id | Edit your own message | Sender |
| DELETE /messages/:id | Delete your own message (it shows as removed) | Sender |
| GET /workspaces/:id/tasks | The task board | Member or admin |
| POST /workspaces/:id/tasks | Add a task | Member |
| PATCH /tasks/:id | Edit or move a task (send the `updatedAt` you last saw) | Creator, assignee, or owner |
| DELETE /tasks/:id | Delete a task | Creator or owner |
| GET /me/tasks | My tasks across workspaces | Logged in |
| GET /workspaces/:id/files | Files in a workspace (`?taskId=` for one task) | Member |
| POST /workspaces/:id/files | Upload a file (multipart field `file`, optional `taskId`) | Member |
| GET /files/:id | Download a file | Member |
| DELETE /files/:id | Delete a file | Uploader or owner |

People outside a workspace get 404 instead of 403, so they can't tell which workspaces exist. Archived workspaces are read-only, and the last owner of a workspace can't be removed.

Live events over Socket.IO: `message:send`, `typing:start`, and `conversation:read` from the client; `message:new`, `message:updated`, `typing:start`, `task:created`, `task:updated`, `task:deleted`, `member:added`, `member:removed`, `member:updated`, and `workspace:updated` from the server.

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
  - `UPLOAD_DIR=/var/data/uploads` (where uploaded files go, see below)
- Disk: add a persistent disk to the web service with mount path `/var/data` (1 GB is plenty to start)

`--include=dev` is there because Vite is a dev dependency and `npm ci` skips those when `NODE_ENV` is production. Migrations run on start so they always hit a reachable database. Ones that already ran are skipped.

Uploaded files need the persistent disk because a Render service's normal disk is wiped on every deploy. A disk needs a paid instance type, and a service with a disk can't run more than one instance or deploy with zero downtime, which is fine at this size.

In production Express serves the built React app, so the site and the API live on the same domain.

## Status

Done so far:

- Database schema for users, workspaces, conversations, messages, tasks, and files
- Login, logout, session check, account lockout after 5 failed attempts
- Sign up, with an optional email domain lock (`ALLOWED_EMAIL_DOMAINS`)
- Socket.IO connection that shares the login session
- Permission rules with unit tests
- CI running lint, tests, and the client build on every push
- Workspaces: create, list, open, rename, archive, and hand over ownership, all from the workspace screen, with live updates when someone else changes them
- Members: search the directory, add, remove, promote. New members join the workspace chat; removed members leave it and their tasks are unassigned
- Messaging: direct, group (up to 25 people), and workspace chat, live delivery, typing, unread counts, history in pages of 50, catch up after a dropped connection, edit and delete your own messages
- Dashboard with recent conversations and My Tasks, and a Directory to find people and message them
- Seed data with demo messages and tasks, a load test script, and a Postman collection
- Task board: four columns, drag and drop plus a Move menu for touch, live updates, overdue marking, My Tasks on the dashboard, and a warning when someone else changed a task first
- Files: upload, list, download, and delete, attach to tasks and to workspace chat messages (up to 5 per message). Only PDF, DOCX, XLSX, PPTX, PNG, and JPG up to 10 MB, checked by extension and by the file's first bytes
- Admin: create, edit, deactivate, and reactivate users, reset passwords, import users from CSV with a report of skipped rows. New and reset accounts get a temporary password that must be changed at first login
- 
- Profile: edit name and department, change password
- Mobile layout below 768 px with a bottom navigation bar
- Privacy Policy (`/privacy`) and Terms of Use (`/terms`), linked from the login screen and the footer. The wording is a draft until it is approved

Left to do:

- Run the load test against the Render deploy (before real people use it) and record the numbers in the test report
- Final wording for the Privacy Policy and Terms of Use once approved
