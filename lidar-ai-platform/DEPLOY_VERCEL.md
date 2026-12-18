# How to Host TerraScan AI on Vercel (Simple 2-Step Guide)

## Why 2 Parts?
- **Frontend (`frontend/`)** is a Next.js + Three.js web app -> hosts directly on **Vercel** (`https://your-app.vercel.app`).
- **Backend (`backend/`)** runs **Open3D, PyTorch, WebSockets, and SQLite** (~500+ MB native C++ libraries), which exceed Vercel's 250 MB serverless function limit. So you host `backend/` on **Render** (free/starter tier) or **Railway** using the included `render.yaml` / `backend/Dockerfile`, and connect them in 1 click.

---

## Step 1: Deploy Frontend to Vercel (Fastest Way)

### Option A — Double-Click Script (No GitHub setup needed)
1. Double-click **`Deploy-to-Vercel.bat`** inside `lidar-ai-platform\`.
2. Sign in to Vercel when prompted in your browser, and press **Enter** to accept the defaults.
3. Vercel will print your live public URL (e.g., `https://terrascan-ai.vercel.app`).

### Option B — From GitHub Dashboard (Recommended for auto-deploys)
1. Push this repo to GitHub (`git push`).
2. Go to [vercel.com/new](https://vercel.com/new) and import your repository.
3. Set **Root Directory** to:
   ```text
   lidar-ai-platform/frontend
   ```
4. Click **Deploy**.

---

## Step 2: Deploy the Python AI Backend (So 3D Processing Works Online)

1. Go to [dashboard.render.com](https://dashboard.render.com) -> **New +** -> **Blueprint**.
2. Connect the same GitHub repository — Render automatically detects `lidar-ai-platform/render.yaml` and `backend/Dockerfile`.
3. Click **Apply** and wait for it to build (gives you a URL like `https://terrascan-lidar-backend.onrender.com`).

---

## Step 3: Connect Them Together
You have two easy ways:
- **Without redeploying**: Open your live Vercel URL -> go to **Settings** -> paste your Render URL under **Custom Public Backend URL** -> click **Save & Reconnect**.
- **For all visitors permanently**: In Vercel Project Settings -> **Environment Variables**, add:
  - `NEXT_PUBLIC_API_URL` = `https://terrascan-lidar-backend.onrender.com`
  Then click **Redeploy** in Vercel.
