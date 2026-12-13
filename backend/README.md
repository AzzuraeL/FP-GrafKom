# Pendopo Batik VTON Backend Bridge

This optional Python FastAPI backend connects the **Three.js Smart Mirror** in `D:\GRAFKOM\FP` to:

1. **DM-VTON (`KiseKloset/DM-VTON`)** *(selected from `minar09/awesome-virtual-try-on`)* — lightweight distilled real-time virtual try-on (~38 MB VRAM, ~40 FPS) tailored for your **NVIDIA GeForce RTX 2050 (4 GB VRAM)**.
2. **IDM-VTON Cloud Bridge** *(via `gradio_client`)* — high-realism diffusion try-on using the public `yisol/IDM-VTON` HuggingFace Space when online.
3. **OpenCV Luminance-Shaded Warp** *(built-in zero-weight fallback)*.

## Running

```powershell
cd D:\GRAFKOM\FP\backend
.\.venv\Scripts\python.exe server.py
```

*(If setting up fresh on another machine, run `.\setup_dmvton.ps1` first.)*

### Enabling Local Neural DM-VTON
To run DM-VTON locally on your RTX 2050 instead of Cloud IDM-VTON / fallback:
1. Download the pretrained parser-free checkpoints linked in `backend\DM-VTON\README.md`.
2. Save them to:
   - `backend\DM-VTON\checkpoints\dmvton_pf_warp.pt`
   - `backend\DM-VTON\checkpoints\dmvton_pf_gen.pt`

The Vite frontend (`npm run dev`) automatically proxies `/api/*` to `http://127.0.0.1:8000`.
