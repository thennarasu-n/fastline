# Deploy Fastline (MERN)

Fastline's deployed web application is a MERN application: React with JavaScript/JSX in `frontend/`, and Node.js, Express, and Mongoose in `backend/`. The deployment below uses no Python runtime or TypeScript.

## 1. Create a MongoDB Atlas database

1. Create an Atlas project and cluster, then create a database user with a strong password.
2. In **Network Access**, allow the Render service's outbound IP ranges. If those ranges are not available for your plan, a temporary `0.0.0.0/0` rule allows connections from anywhere; use a strong database password and replace this with a restricted rule when possible.
3. Select **Connect > Drivers**, copy the Node.js connection string, replace the password placeholder, and append `/fastline` as the database name. URL-encode special characters in the password.
4. Keep the connection string private; add it only as the Render `MONGODB_URI` environment variable.

## 2. Deploy the API to Render

1. Push the project to GitHub.
2. In Render, choose **New > Blueprint**, select the repository, and use the root-level `render.yaml` Blueprint file.
3. Create the service and enter the requested values:
   - `MONGODB_URI`: the Atlas connection string from step 1.
   - `JWT_SECRET`: a private random value of at least 32 bytes. Generate one locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
   - `FRONTEND_URL`: set this after deploying the frontend in step 3 to its exact HTTPS origin, with no trailing slash.
4. Add optional backend-only secrets in the Render service's **Environment** settings if using those features: `GEMINI_API_KEY`, `GEMINI_MODEL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.
5. Deploy and wait for the service to become healthy. Verify `https://<your-render-service>.onrender.com/api/health` reports `"status":"ok"` and `"database":"connected"`.

Render supplies `PORT`; do not hard-code it. The API's health-check path is `/api/health`.

## 3. Deploy the React frontend to Vercel

1. In Vercel, import the same GitHub repository.
2. Set **Root Directory** to `frontend`. Keep the detected Vite framework preset and default build/output settings.
3. Add the environment variable `VITE_API_URL` with the full API URL, for example `https://<your-render-service>.onrender.com/api`.
4. Deploy and copy the production site's exact HTTPS origin (for example `https://your-site.vercel.app`).
5. In Render, set `FRONTEND_URL` to that origin and redeploy the API. For a second custom production origin, add it as a comma-separated value.

`frontend/vercel.json` sends frontend routes to `index.html`, so refreshing a React route continues to work. Vite embeds `VITE_API_URL` at build time; redeploy the frontend after changing it. Never put backend secrets in `VITE_*` variables.

## 4. Verify the deployment

1. Open the Vercel site and register/sign in.
2. In browser developer tools, confirm requests go to the Render API and succeed. The API uses credentialed requests and a secure `SameSite=None` auth cookie for the separate Vercel/Render origins.
3. If a browser blocks cross-site cookies, use custom frontend/API domains under the same registrable domain (for example `app.example.com` and `api.example.com`) and set `VITE_API_URL` and `FRONTEND_URL` to those origins.
4. Check Render logs for startup or database errors. Do not share deployment secrets in logs, screenshots, or GitHub.

## 5. Push changes to GitHub

From the repository root, review the staged files before committing:

```powershell
git status --short
git add .gitignore DEPLOYMENT.md render.yaml frontend/vercel.json backend/security/tokens.js backend/test/tokens.test.js
git diff --cached --stat
git commit -m "Prepare Fastline for Vercel and Render deployment"
git push origin main
```

Only stage those deployment files if you want to exclude other pending changes. Never stage `.env` files or commit API keys, database credentials, or JWT secrets.
