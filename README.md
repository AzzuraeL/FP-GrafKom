# Pendopo Batik Atelier (3D Virtual Try-On Boutique)

Interactive 3D Javanese Batik Boutique built with **Three.js**, **MediaPipe Vision AR**, **DM-VTON / IDM-VTON**, and **Wan2.1-VACE 3D Video DiT + CatVTON** for temporally consistent recorded video virtual try-on.

## Features
- **Immersive 3D Pendopo Room** (`src/scene/BatikRoom.js`): Full-bleed AAA viewport with FPP walk (`WASD`, `F` pointer lock) and Orbit camera modes, interactive Batik racks, heritage archive wall, and clickable 3D Smart Mirror.
- **Skinned 3D Avatar Fitting Stage** (`src/scene/AvatarTryOn.js`): ReadyPlayerMe rigged human model with adjustable height, build, skin tone, 4 poses, turntable rotation, and 4 shader-tailored Batik cuts (`Kemeja`, `Tunik`, `Kain Wrap`, `Full Set`).
- **Smart Mirror & SAO Floating Status Window** (`src/scene/SmartMirror.js`): Click the 3D Mirror (or press `V`) to open a compact floating status window beside the mirror for **Recorded Video VTON**, **2D Photo Try-On**, and **Live Webcam AR**.
- **System Settings Menu** (`Tab` / `M` / top-left `≡` button): Configure Colab Pro tunnel URL, Video/Photo/Live AI models, Batik Folio (including custom swatch & garment photo uploads), Fast Travel waypoints, Commission Satchel, and controls.
- **Zero-Flicker Recorded Video VTON** (`colab/BatikVTON_Colab_Pro_Server.ipynb`): Dual-anchor (front + button-free back) **Wan2.1-VACE-1.3B 3D Video DiT + CatVTON** pipeline with temporally smoothed SegFormer-B2 masking.

## Quick Start (Frontend + Browser AR)

Requires **Node.js 18+**.

```powershell
git clone <your-repo-url>
cd <repo-folder>
npm install
npm run dev
```

Open the Vite URL printed in the terminal (default `http://localhost:5173`).
All 3D models (`public/models/`) and Batik textures (`public/textures/`) are included in the repository so the 3D boutique and browser AR work immediately.

## Optional: Local Python Backend (DM-VTON + Cloud IDM-VTON Bridge)

Requires **Python 3.10+** (optional NVIDIA CUDA GPU for local DM-VTON).

```powershell
# Windows PowerShell (creates backend/.venv, installs requirements, clones DM-VTON)
.\backend\setup_dmvton.ps1
```

Or install manually on macOS/Linux:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python server.py
```

To enable local neural **DM-VTON**, download the parser-free checkpoints from `KiseKloset/DM-VTON` and save them to:
- `backend/DM-VTON/checkpoints/dmvton_pf_warp.pt`
- `backend/DM-VTON/checkpoints/dmvton_pf_gen.pt`

`npm run dev` automatically starts `backend/server.py` (port `8000`) alongside Vite when `backend/.venv` is present.

## Recorded Video VTON & LiveMirror (Google Colab Pro GPU)

1. Upload `colab/BatikVTON_Colab_Pro_Server.ipynb` to [Google Colab](https://colab.research.google.com/).
2. Set **Runtime -> Change runtime type -> A100** (recommended) or **L4** (T4 also supported with auto CPU offload).
3. *(Optional)* Set `USE_GDRIVE_CACHE = True` in Cell 1 to cache HuggingFace weights on Google Drive (~12 GB free space) so future sessions do not re-download models.
4. Run Cells 1 through 4 in order and copy the `https://xxxx.trycloudflare.com` URL from Cell 4.
5. In the web app, open Settings (`Tab` or top-left `≡`), go to **Mirror & AI**, paste the URL into **Colab Tunnel URL**, and click **Link**.
6. Click the 3D Smart Mirror (or press `V`), upload a 3 to 6s recorded video, and click **Generate Video**.

## Production Build

```powershell
npm run build
npm run preview
```
