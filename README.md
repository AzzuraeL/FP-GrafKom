# Pendopo Batik Atelier (3D Virtual Try-On Boutique)

Interactive 3D Javanese Batik Boutique built with **Three.js**, **MediaPipe Vision AR**, **Cloud IDM-VTON / Local DM-VTON**, optional **Magic Hour AI**, and **Google Colab GPU** (`RAFT-UV`, `Wan2.1-VACE 3D DiT`, `CatVTON`) for recorded video virtual try-on.

## Features
- **Immersive 3D Pendopo Room** (`src/scene/BatikRoom.js`): Full-bleed viewport with FPP walk (`WASD`, `F` pointer lock) and Orbit camera modes, interactive Batik racks, heritage archive wall, and clickable 3D Smart Mirror.
- **Skinned 3D Avatar Fitting Stage** (`src/scene/AvatarTryOn.js`): ReadyPlayerMe rigged human model with adjustable height, build, skin tone, 4 poses, turntable rotation, and 4 shader-tailored Batik cuts (`Kemeja`, `Tunik`, `Kain Wrap`, `Full Set`).
- **Smart Mirror & SAO Floating Status Window** (`src/scene/SmartMirror.js`): Click the 3D Mirror (or press `V`) to open a compact floating status window beside the mirror for **Recorded Video VTON**, **2D Photo Try-On** (primary: `Cloud IDM-VTON`), and **Live Webcam AR**.
- **System Settings Menu** (`Tab` / `M` / top-left `≡` button): Configure Colab tunnel URL, Video/Photo/Live AI models, Batik Folio (including custom swatch & garment photo uploads), Fast Travel waypoints, Commission Satchel, and controls.
- **Optional Magic Hour API Alternative**: Selectable in Settings (`Magic Hour AI Clothes Changer` for Photo, `Magic Hour AI (Clothes + Wan-Animate)` for Video) when `MAGIC_HOUR_API_KEY` is configured in `.env`.

## Quick Start (Local Development)

Requires **Node.js 18+** and optionally **Python 3.10+**.

```powershell
git clone https://github.com/AzzuraeL/FP-GrafKom.git
cd FP-GrafKom
npm install
```

*(Optional)* Set up the Python backend (required for `Cloud IDM-VTON`, `Local DM-VTON`, `Magic Hour AI`, and proxying Colab):

```powershell
# Windows PowerShell
.\backend\setup_dmvton.ps1
```

Or on macOS/Linux:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cd ..
```

*(Optional)* Copy `.env.example` to `.env` and add `MAGIC_HOUR_API_KEY=` if you want to use Magic Hour AI as an alternative engine.

Start both Vite and FastAPI together:

```powershell
npm run dev
```

Open `http://localhost:5173`. All 3D models (`public/models/`) and Batik textures (`public/textures/`) are included in the repository.

## Controls

### Keyboard

| Key | Action |
|---|---|
| `W` `A` `S` `D` / Arrow keys | Walk around the boutique (First-Person mode) |
| `Shift` (hold) | Walk faster |
| `F` | Toggle pointer lock (mouse-look with center crosshair) |
| `E` | Interact with the object under the cursor / crosshair |
| `Tab` / `M` | Open / close the Settings menu |
| `H` | Open the Batik Folio section |
| `B` | Open the Satchel (shopping bag) section |
| `V` | Walk to the Smart Mirror and open / close its status window (HUD) |
| `Esc` | Close the Settings menu or Smart Mirror HUD; release pointer lock |

### Mouse

| Input | Action |
|---|---|
| Drag (left button) | Look around (First-Person) or rotate the view (Orbit mode) |
| Hover an object | Show its tooltip |
| Click an object | Interact (same as `E`); in pointer lock, click interacts with the object under the crosshair |
| Click the top-left `≡ MENU` button | Open the Settings menu |

### In-world interactive objects

| Object | Action |
|---|---|
| Gallery frames, rack hangers, mannequins, textile bolts, scarf ladder, heritage cloth, lookbook, folded batik on the counter | Equip that Batik motif (and cut) on the avatar and Smart Mirror |
| Avatar | Cycle the avatar pose |
| Stage buttons `CUT` / `SIZE` / `POSE` / `SPIN` | Change garment cut, cycle size (S/M/L/XL), change pose, toggle the 360° turntable |
| Smart Mirror screen | Open the Smart Mirror HUD |
| Mirror buttons `LIVE AR` / `SNAP AI` / `PHOTO` / `VIDEO` / `RESET` | Start live webcam AR, snap a webcam frame for AI try-on, open photo try-on, open video try-on, reset the mirror |
| `OPEN BAG` kiosk on the checkout counter | Open the Satchel |

### Settings menu sections

| Section | What you can do |
|---|---|
| Mirror & AI | Link the Colab tunnel URL; choose video, photo, and live try-on models; preview the mirror; take a snapshot |
| Batik Folio | Pick a motif, cut, and size; upload a custom swatch or garment photo; add to Satchel |
| Automaton Fit | Adjust avatar height, build, skin tone, and posture; toggle the turntable |
| Fast Travel | Jump to Boutique Entrance, Atelier Stage, Garment Racks, Brass Smart Mirror, or Archive Wall |
| Satchel | Review and remove items, see the total, confirm the order |
| System | Switch camera mode (First-Person / Orbit), toggle pointer lock, adjust exposure, show the bottom equip bar |

Close the menu with **Resume**, `Esc`, or `Tab`.

## Recorded Video VTON (Google Colab GPU)

1. Upload `colab/BatikVTON_Colab_Pro_Server.ipynb` to [Google Colab](https://colab.research.google.com/).
2. Set **Runtime -> Change runtime type -> T4 GPU** (Free), **L4**, or **A100**.
3. Run Cells 1 through 4 in order and copy the `https://xxxx.trycloudflare.com` URL from Cell 4.
4. In the web app, open Settings (`Tab` or top-left `≡`), go to **Mirror & AI**, paste the URL into **Colab Tunnel URL**, and click **Link**.
5. Click the 3D Smart Mirror (or press `V`), upload a recorded video, and click **Generate Video**.

## Full-Stack Deployment Guide

The repository includes a multi-stage `Dockerfile` that builds the Vite frontend (`dist/`) and serves both the static website and FastAPI `/api/*` backend from one container (`backend/server.py` automatically serves `dist/` when built).

### Option A: Single-Service Cloud Deploy (Render, Railway, or Fly.io)
1. Push your repo to GitHub and create a new **Web Service / Docker Service** connected to your repository.
2. Select **Docker** as the build method (uses `Dockerfile` automatically; listens on `$PORT` or `8000`).
3. Set environment variables in your host's dashboard (do not commit `.env`):
   - `MAGIC_HOUR_API_KEY` *(optional)*: Your Magic Hour API key if using the Magic Hour alternative engine.
   - `COLAB_VTON_URL` *(optional)*: Default Cloudflare tunnel URL if pre-linked (can also be linked live in the UI).
4. Deploy and open the public HTTPS URL.

### Option B: Self-Hosted VPS / Docker
```bash
docker build -t pendopo-batik .
docker run -d -p 8000:8000 --env-file .env --name pendopo-batik pendopo-batik
```
Then open `http://<server-ip>:8000` (put Nginx or Caddy in front for HTTPS if using Webcam Live AR in browsers).

### Option C: Production Preview Locally
```powershell
npm run build
backend\.venv\Scripts\python.exe backend\server.py
```
Then open `http://127.0.0.1:8000`.
