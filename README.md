# Fastline Race Management

Fastline is a React/JavaScript race-management workspace backed by an Express API and MongoDB/Mongoose. It includes account login, simulated car telemetry, and a Gemini-powered conversational assistant.

## Requirements

- Node.js 18 or newer
- MongoDB Community Server running locally, or a MongoDB Atlas connection string

MongoDB Compass is a desktop client for viewing the database; it does not run the MongoDB server.

## Start the services (Windows PowerShell)

Start MongoDB Server first. For a local installation, check that port 27017 is accepting connections:

```powershell
Test-NetConnection 127.0.0.1 -Port 27017
```

In terminal 1, start the API:

```powershell
cd backend
Copy-Item .env.example .env
npm install
```

Before starting the API, configure `MONGODB_URI` in `backend/.env` for your local MongoDB or Atlas database, set `JWT_SECRET` to a unique random value of at least 32 bytes, and set `GEMINI_API_KEY` to your Gemini API key. Generate a JWT secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and keep both secrets private. Never put the Gemini key in frontend variables or commit it. The default model is `gemini-flash-lite-latest`; change `GEMINI_MODEL` only if your project has access to a different model. Then run `npm start` in the backend terminal. The API listens at `http://localhost:5000`.

In terminal 2, start the frontend:

```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```

Open the Vite URL printed in the terminal (usually `http://localhost:5173`). Register an account; passwords are salted and hashed with scrypt, and the API uses signed JWTs in HttpOnly cookies for authentication.

## Build the frontend with Docker

From the `frontend` directory, build the image with the public URL of your deployed API:

```powershell
docker build --build-arg VITE_API_URL=https://your-api.example.com/api -t fastline-frontend .
docker run --rm -p 8080:80 fastline-frontend
```

Open `http://localhost:8080`. `VITE_API_URL` is included in the frontend build, so provide it when building the image; it is not a place for secrets. The backend must be deployed separately and allow the frontend's origin.

Under **Race control**, PulseAI can chat about general topics, cars, and Fastline. If a simulated car is selected, its latest simulated telemetry is sent as optional context. Chat history stays in the browser; messages are sent to Gemini to generate replies. Google's API data policies apply.

## Cloudinary photos

1. Create a Cloudinary account and open the dashboard.
2. Copy the **Cloud name**, **API Key**, and **API Secret** into `backend/.env` as `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`. Keep the API Secret on the backend; do not add it to frontend environment variables or commit it.
3. Restart the backend so it loads the new environment values.
4. Sign in to Fastline. Under **Team**, add JPEG, PNG, or WebP employee profile photos up to 5 MB. Under **Projects**, choose a car photo in the same formats and size limit.

The browser uploads directly to Cloudinary using signed requests from the authenticated backend. The API secret is never sent to the browser. Projects and tasks can still be created without uploads; requesting an upload signature returns a clear configuration error if Cloudinary is not configured.

## MongoDB Compass

Connect Compass using the same MongoDB connection URI as `MONGODB_URI` in `backend/.env`. Once you register and create race data, view the `fastline` database and its `users`, `teams`, `tasks`, and `raceprojects` collections. Atlas users must allow their current IP in Atlas Network Access.

## API and Postman

Import `backend/postman/Fastline API.postman_collection.json` into Postman. Register or sign in first; Postman keeps the JWT cookie for subsequent requests.

- `POST` `/api/auth/register`, `POST` `/api/auth/login`, `GET` `/api/auth/me`, `POST` `/api/auth/logout`
- `GET` `/api/health`
- `GET` / `POST` `/api/tasks`, `/api/teams`, `/api/projects`
- `GET` / `PUT` / `PATCH` / `DELETE` `/api/tasks/:id`, `/api/teams/:id`, `/api/projects/:id`
- `GET` `/api/tasks/assignees` lists assignable employee placeholders and any linked accounts for admins/managers
- `GET` `/api/employees/join-requests`, `POST` `/api/employees/join-requests/:id/approve`, and `POST` `/api/employees/join-requests/:id/reject` manage workspace join requests (admins/managers only)
- `POST` `/api/employees/link` links an existing Employee login to a workspace Employee ID (admins/managers only)
- `GET` `/api/employees`; `PUT` `/api/employees/:name/profile-photo`
- `GET` `/api/notifications`, `PATCH` `/api/notifications/:id/read`, and `POST` `/api/notifications/read-all` provide the signed-in user's workspace notification feed
- `POST` `/api/cloudinary/project-image-signature`, `/api/cloudinary/employee-photo-signature`
- `GET` `/api/telemetry` returns clearly labelled simulated car details
- `POST` `/api/pulseai/chat` sends recent conversation messages and optional simulated car context to Gemini
- Socket.IO event `pulseai:chat` sends authenticated chat messages and acknowledges with a complete Gemini reply; the HTTP chat endpoint remains available as a fallback

PulseAI accepts up to 20 alternating user/assistant messages, removes control and invisible formatting characters, and limits each message to 2,000 characters and each conversation to 12,000 characters. Both Socket.IO and HTTP requests share a limit of 10 chat requests per signed-in account per minute. Socket.IO connections require the same authenticated HttpOnly session cookie as the API. The limiter is in-memory and applies per backend process, so deployments running multiple instances should use a shared rate-limit store.

### Task roles

Registration asks users to choose **Admin** or **Employee**. Choosing Admin only creates an Admin access request; the account remains an Employee until an administrator approves it in MongoDB. Employees enter their workspace admin's email to request access. Their account becomes active only after an admin or manager approves the request and assigns an Employee ID. The login form also asks for the account type, and the API checks it against the stored role—it never grants permissions based on the selection. **Admin** accounts can create, view, update, and delete workspace tasks and projects. **Employee** accounts can view all tasks in their workspace, update progress/status only on tasks assigned to their Employee ID, and view workspace projects; they cannot change task details or projects. Manager accounts use the Admin login option and share Admin permissions. Existing accounts without a role remain admins for compatibility.

Admin role approval is managed in MongoDB rather than allowing self-assigned privileges. Employee join requests appear in the admin header's notification menu:

1. Register the account that will administer the workspace and choose Admin. For the initial admin, approve the request directly in the `fastline.users` collection by setting `role` to `admin`, removing `requestedRole`, and leaving `workspaceId` unset. Its `_id` is the workspace ID. Sign out and sign back in after changing the role.
2. The task form provides four placeholders: Employee 01 (`EMP-001`) through Employee 04 (`EMP-004`). Admins can assign tasks to them without creating login accounts.
3. An employee registers with their name, email, password, and the workspace admin's email. The request appears in that admin's notification menu. Approve it by choosing an available Employee ID (`EMP-001` through `EMP-004`); approval links the account to the workspace.
4. For later Admin requests, an existing admin can review `requestedRole: "admin"` in MongoDB, then set `role` to `admin`, remove `requestedRole`, and set `workspaceId` to the workspace admin's `_id` if the new admin should share that workspace.
5. The **Link an Employee account** form on the Team page remains available to admins for linking an existing approved Employee account.
6. Employees sign in after approval. They can view every task on the workspace board, while only the assigned employee can change a task's progress. Existing tasks without an Employee ID remain manageable by admins/managers; edit them to assign a placeholder.

The in-app notification center shows unread task creation, assignment, edits, deletion and progress changes, plus team/project changes. Join requests remain actionable by admins/managers in the same menu. Workspace activity excludes the person who performed the action; notifications are retained per user as read/unread and refresh automatically.

Create a team before creating a task. Tasks, teams, and projects are scoped to the shared workspace; other records remain scoped to their creating account.

## Tests

```powershell
cd backend
npm test
```
