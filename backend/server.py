"""
Virtual Try-On Backend Bridge for Pendopo Batik 3D Room.
Primary Selected Model (from minar09/awesome-virtual-try-on):
  - DM-VTON (KiseKloset/DM-VTON, ISMAR 2023) — ~38MB VRAM, ideal for RTX 2050 (4GB).
    Includes a pure-PyTorch GPU fallback for FunctionCorrelation when cupy is absent on Windows,
    plus a live webcam streaming endpoint (/api/tryon/live).
Optional Cloud Fallback:
  - Gradio Client -> IDM-VTON HuggingFace Space.
Local Geometric Fallback:
  - OpenCV / Pillow Alpha & Shading Composite.
"""

import io
import os
import sys
import types
from pathlib import Path
from typing import Optional

import cv2
import numpy as np
from fastapi import Body, FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
import httpx
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
DMVTON_DIR = BASE_DIR / "DM-VTON"
DMVTON_WARP_CKPT = DMVTON_DIR / "checkpoints" / "dmvton_pf_warp.pt"
DMVTON_GEN_CKPT = DMVTON_DIR / "checkpoints" / "dmvton_pf_gen.pt"
_colab_url: str = os.environ.get("COLAB_VTON_URL", "").strip().rstrip("/")
_http_client: Optional[httpx.AsyncClient] = None


def _get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None:
        _http_client = httpx.AsyncClient(timeout=60.0)
    return _http_client

app = FastAPI(title="Pendopo Batik VTON Bridge")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-VTON-Engine", "X-VTON-Error"],
)


def detect_gpu_name() -> str:
    try:
        import torch

        if torch.cuda.is_available():
            return torch.cuda.get_device_name(0)
        return "CPU (CUDA unavailable)"
    except Exception:
        return "PyTorch not installed (Browser/OpenCV mode)"


def is_dmvton_ready() -> bool:
    return DMVTON_DIR.exists() and DMVTON_WARP_CKPT.exists() and DMVTON_GEN_CKPT.exists()


def _install_torch_correlation_shim():
    """
    Replaces DM-VTON's cupy-based FunctionCorrelation with a pure-PyTorch GPU/CPU
    cost-volume implementation when cupy is unavailable on Windows.
    """
    try:
        import cupy  # noqa: F401
        return
    except ImportError:
        pass

    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    def torch_function_correlation(tenFirst, tenSecond, intStride=1):
        f_sub = tenFirst[:, :, ::intStride, ::intStride]
        out_h, out_w = f_sub.shape[2], f_sub.shape[3]
        pad = 3 * intStride
        sec_pad = F.pad(tenSecond, (pad, pad, pad, pad))
        outs = []
        for dy in range(-3, 4):
            y0 = (dy + 3) * intStride
            for dx in range(-3, 4):
                x0 = (dx + 3) * intStride
                s_sub = sec_pad[
                    :,
                    :,
                    y0 : y0 + out_h * intStride : intStride,
                    x0 : x0 + out_w * intStride : intStride,
                ]
                outs.append((f_sub * s_sub).mean(dim=1, keepdim=True))
        return torch.cat(outs, dim=1)

    class ModuleCorrelation(nn.Module):
        def forward(self, tenFirst, tenSecond, intStride=1):
            return torch_function_correlation(tenFirst, tenSecond, intStride)

    shim = types.ModuleType("models.common.correlation")
    shim.FunctionCorrelation = torch_function_correlation
    shim.ModuleCorrelation = ModuleCorrelation
    sys.modules["models.common.correlation"] = shim


_dmvton_runner = None
_garment_tensor_cache = {}


def _get_dmvton_pipeline():
    global _dmvton_runner
    if _dmvton_runner is not None:
        return _dmvton_runner

    if not is_dmvton_ready():
        return None

    import torch
    import torchvision.transforms as transforms

    if str(DMVTON_DIR) not in sys.path:
        sys.path.insert(0, str(DMVTON_DIR))

    _install_torch_correlation_shim()
    import utils.torch_utils as dm_torch_utils

    # PyTorch 2.6+ defaults torch.load(..., weights_only=True), which rejects legacy
    # numpy scalars saved inside DM-VTON's official pretrained checkpoints.
    dm_torch_utils.get_ckpt = lambda ckpt_path: (
        torch.load(ckpt_path, map_location="cpu", weights_only=False) if ckpt_path else None
    )

    from pipelines import DMVTONPipeline

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    pipeline = (
        DMVTONPipeline(
            align_corners=True,
            checkpoints={
                "warp": str(DMVTON_WARP_CKPT),
                "gen": str(DMVTON_GEN_CKPT),
            },
        )
        .to(device)
        .eval()
    )

    tfm = transforms.Compose(
        [
            transforms.Resize((256, 192)),
            transforms.ToTensor(),
            transforms.Normalize((0.5, 0.5, 0.5), (0.5, 0.5, 0.5)),
        ]
    )
    _dmvton_runner = (device, pipeline, tfm)
    return _dmvton_runner


def _prepare_garment_tensors(garment_img: Image.Image, cache_key: Optional[str] = None):
    import torch
    import torchvision.transforms as transforms

    if cache_key and cache_key in _garment_tensor_cache:
        return _garment_tensor_cache[cache_key]

    runner = _get_dmvton_pipeline()
    if runner is None:
        return None
    device, _, tfm = runner

    g_rgba = garment_img.convert("RGBA").resize((192, 256))
    alpha_np = np.array(g_rgba)[:, :, 3]
    g_mask = Image.fromarray((alpha_np > 20).astype(np.uint8) * 255).convert("L")
    g_rgb = Image.new("RGB", g_rgba.size, (255, 255, 255))
    g_rgb.paste(g_rgba, mask=g_rgba.split()[3])

    c_t = tfm(g_rgb).unsqueeze(0).to(device)
    cm_t = transforms.ToTensor()(g_mask).unsqueeze(0).to(device)

    if cache_key:
        if len(_garment_tensor_cache) > 16:
            _garment_tensor_cache.clear()
        _garment_tensor_cache[cache_key] = (c_t, cm_t)
    return c_t, cm_t


def run_dmvton_inference(
    person_img: Image.Image,
    garment_img: Optional[Image.Image] = None,
    cache_key: Optional[str] = None,
    out_size: Optional[tuple[int, int]] = None,
) -> Optional[Image.Image]:
    """
    Runs DM-VTON student inference (192x256 VITON format) on RTX 2050 GPU/CPU.
    Supports garment tensor caching for real-time webcam streaming.
    """
    if not is_dmvton_ready():
        return None

    try:
        import torch

        runner = _get_dmvton_pipeline()
        if runner is None:
            return None
        device, pipeline, tfm = runner

        if cache_key and cache_key in _garment_tensor_cache:
            c_t, cm_t = _garment_tensor_cache[cache_key]
        elif garment_img is not None:
            c_t, cm_t = _prepare_garment_tensors(garment_img, cache_key)
        else:
            return None

        p_rgb = person_img.convert("RGB")
        p_t = tfm(p_rgb).unsqueeze(0).to(device)

        with torch.inference_mode():
            if device.type == "cuda":
                with torch.amp.autocast("cuda"):
                    p_tryon, _ = pipeline(p_t, c_t, cm_t, phase="test")
            else:
                p_tryon, _ = pipeline(p_t, c_t, cm_t, phase="test")

        out_np = (
            ((p_tryon[0].float().clamp(-1, 1) + 1) * 127.5)
            .permute(1, 2, 0)
            .cpu()
            .numpy()
            .astype(np.uint8)
        )
        target_size = out_size or person_img.size
        return Image.fromarray(out_np).resize(target_size, Image.Resampling.BILINEAR)
    except Exception as exc:
        print(f"[DM-VTON] Fallback triggered due to: {exc}")
        return None


def run_gradio_cloud_vton(
    person_img: Image.Image, garment_img: Image.Image, cut_id: str = "kemeja"
) -> tuple[Optional[Image.Image], Optional[str]]:
    """
    Optional Cloud AI Virtual Try-On using IDM-VTON HuggingFace Space via gradio_client.
    """
    try:
        import tempfile
        from gradio_client import Client, handle_file

        descriptions = {
            "kemeja": "Indonesian Batik collared button-up short sleeve shirt, continuous seamless pattern",
            "tunik": "Indonesian Batik traditional long tunic blouse, continuous seamless pattern",
            "kain": "Indonesian Batik traditional pleated wrap skirt, continuous seamless pattern",
            "set": "Indonesian Batik traditional collared shirt, continuous seamless pattern",
        }
        garment_des = descriptions.get(cut_id, descriptions["kemeja"])

        with tempfile.TemporaryDirectory() as tmp:
            p_path = os.path.join(tmp, "person.png")
            g_path = os.path.join(tmp, "garment.png")
            person_img.convert("RGB").save(p_path)
            g_bg = Image.new("RGB", garment_img.size, (255, 255, 255))
            if garment_img.mode == "RGBA":
                g_bg.paste(garment_img, mask=garment_img.split()[3])
            else:
                g_bg.paste(garment_img)
            g_bg.save(g_path)

            client = Client("yisol/IDM-VTON")
            result = client.predict(
                dict={"background": handle_file(p_path), "layers": [], "composite": None},
                garm_img=handle_file(g_path),
                garment_des=garment_des,
                is_checked=True,
                is_checked_crop=False,
                denoise_steps=25,
                seed=42,
                api_name="/tryon",
            )
            out_path = result[0] if isinstance(result, (list, tuple)) else result
            return Image.open(out_path).convert("RGB").resize(person_img.size), None
    except Exception as exc:
        err_msg = f"{type(exc).__name__}: {exc}"
        print(f"[Gradio IDM-VTON] Unavailable: {err_msg}")
        return None, err_msg


def run_opencv_composite(person_img: Image.Image, garment_img: Image.Image, cut_id: str) -> Image.Image:
    """
    Fast deterministic OpenCV garment overlay with subtle luminance fold blending.
    """
    p_rgb = np.array(person_img.convert("RGB"))
    ph, pw = p_rgb.shape[:2]

    g_rgba = np.array(garment_img.convert("RGBA"))
    if cut_id == "kain":
        target_w, target_h = int(pw * 0.54), int(ph * 0.44)
        top_y = int(ph * 0.48)
    else:
        target_w, target_h = int(pw * 0.62), int(ph * 0.46)
        top_y = int(ph * 0.21)

    g_resized = cv2.resize(g_rgba, (target_w, target_h), interpolation=cv2.INTER_AREA)
    left_x = (pw - target_w) // 2

    y1, y2 = max(0, top_y), min(ph, top_y + target_h)
    x1, x2 = max(0, left_x), min(pw, left_x + target_w)
    gy1, gy2 = y1 - top_y, y2 - top_y
    gx1, gx2 = x1 - left_x, x2 - left_x

    alpha = (g_resized[gy1:gy2, gx1:gx2, 3:4].astype(np.float32) / 255.0) * 0.94
    fg = g_resized[gy1:gy2, gx1:gx2, :3].astype(np.float32)
    bg = p_rgb[y1:y2, x1:x2].astype(np.float32)

    person_luma = cv2.cvtColor(p_rgb[y1:y2, x1:x2], cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    shade = np.clip(0.72 + person_luma[:, :, None] * 0.36, 0.72, 1.08)
    fg_shaded = np.clip(fg * shade, 0, 255)

    blended = fg_shaded * alpha + bg * (1.0 - alpha)
    out = p_rgb.copy()
    out[y1:y2, x1:x2] = blended.astype(np.uint8)
    return Image.fromarray(out)


@app.get("/api/health")
def health():
    dm_ready = is_dmvton_ready()
    return {
        "status": "ok",
        "gpu": detect_gpu_name(),
        "dmvton_ready": dm_ready,
        "colab_url": _colab_url,
        "colab_ready": bool(_colab_url),
        "active_engine": "dm-vton" if dm_ready else "opencv-shading-warp",
    }


@app.post("/api/colab-url")
async def set_colab_url(payload: dict = Body(...)):
    global _colab_url
    raw_url = str(payload.get("url", "")).strip().rstrip("/")
    if not raw_url:
        _colab_url = ""
        return {"status": "cleared", "colab_url": "", "colab_ready": False}
    if not raw_url.startswith(("http://", "https://")):
        raw_url = "https://" + raw_url
    try:
        client = _get_http_client()
        r = await client.get(f"{raw_url}/health", timeout=6.0)
        r.raise_for_status()
        _colab_url = raw_url
        return {"status": "ok", "colab_url": _colab_url, "colab_ready": True, "colab_info": r.json()}
    except Exception as exc:
        return {"status": "error", "colab_url": _colab_url, "colab_ready": False, "error": str(exc)}


@app.post("/api/tryon")
async def tryon(
    person_image: UploadFile = File(...),
    garment_image: UploadFile = File(...),
    motif_id: str = Form("parang"),
    cut_id: str = Form("kemeja"),
    engine: str = Form("gradio"),
):
    person_bytes = await person_image.read()
    garment_bytes = await garment_image.read()

    person_img = Image.open(io.BytesIO(person_bytes)).convert("RGB")
    garment_img = Image.open(io.BytesIO(garment_bytes)).convert("RGBA")

    result_img = None
    used_engine = "opencv-shading-warp"
    error_note = ""

    if engine == "colab":
        if not _colab_url:
            error_note = "Colab Tunnel URL not set"
        else:
            try:
                client = _get_http_client()
                r = await client.post(
                    f"{_colab_url}/tryon",
                    files={
                        "person_image": ("person.jpg", person_bytes, "image/jpeg"),
                        "garment_image": ("garment.png", garment_bytes, "image/png"),
                    },
                    data={"motif_id": motif_id, "cut_id": cut_id},
                    timeout=45.0,
                )
                r.raise_for_status()
                return Response(
                    content=r.content,
                    media_type="image/jpeg",
                    headers={"X-VTON-Engine": r.headers.get("X-VTON-Engine", "fluxrt-colab")},
                )
            except Exception as exc:
                error_note = f"Colab FluxRT error: {exc}"[:180].replace("\n", " ")

    if engine in ("auto", "dmvton"):
        result_img = run_dmvton_inference(
            person_img, garment_img, cache_key=f"{motif_id}_{cut_id}"
        )
        if result_img is not None:
            used_engine = "dm-vton-rtx2050"

    if result_img is None and engine == "gradio":
        result_img, gradio_err = run_gradio_cloud_vton(person_img, garment_img, cut_id)
        if result_img is not None:
            used_engine = "idm-vton-cloud"
        elif gradio_err:
            error_note = gradio_err[:180].replace("\n", " ")

    if result_img is None:
        result_img = run_opencv_composite(person_img, garment_img, cut_id)
        used_engine = "opencv-shading-warp"

    buf = io.BytesIO()
    result_img.save(buf, format="JPEG", quality=92)
    headers = {"X-VTON-Engine": used_engine}
    if error_note:
        headers["X-VTON-Error"] = error_note
    return Response(
        content=buf.getvalue(),
        media_type="image/jpeg",
        headers=headers,
    )


@app.post("/api/tryon/live")
async def tryon_live(
    person_image: UploadFile = File(...),
    garment_image: Optional[UploadFile] = File(None),
    motif_id: str = Form("parang"),
    cut_id: str = Form("kemeja"),
):
    """
    Low-latency webcam streaming endpoint for DM-VTON (~384x512 JPEG response).
    Caches garment tensors per (motif_id, cut_id) so clients only send garment_image
    when the selected Batik or cut changes.
    """
    person_bytes = await person_image.read()
    person_img = Image.open(io.BytesIO(person_bytes)).convert("RGB")
    cache_key = f"{motif_id}_{cut_id}"

    garment_img = None
    if garment_image is not None:
        garment_bytes = await garment_image.read()
        garment_img = Image.open(io.BytesIO(garment_bytes)).convert("RGBA")

    if is_dmvton_ready():
        result_img = run_dmvton_inference(
            person_img, garment_img, cache_key=cache_key, out_size=(384, 512)
        )
        if result_img is not None:
            buf = io.BytesIO()
            result_img.save(buf, format="JPEG", quality=82)
            return Response(
                content=buf.getvalue(),
                media_type="image/jpeg",
                headers={"X-VTON-Engine": "dm-vton-live"},
            )

    if garment_img is None:
        return Response(status_code=409, content=b"Garment cache miss")

    result_img = run_opencv_composite(person_img.resize((384, 512)), garment_img, cut_id)
    buf = io.BytesIO()
    result_img.save(buf, format="JPEG", quality=82)
    return Response(
        content=buf.getvalue(),
        media_type="image/jpeg",
        headers={"X-VTON-Engine": "dmvton-weights-missing"},
    )


@app.post("/api/tryon/video/start")
async def tryon_video_start(
    person_video: UploadFile = File(...),
    garment_image: UploadFile = File(...),
    garment_back_image: Optional[UploadFile] = File(None),
    motif_id: str = Form("parang"),
    motif_name: str = Form("Indonesian Batik"),
    cut_id: str = Form("kemeja"),
    quality: str = Form("balanced"),
    engine: str = Form("wan-vace"),
):
    if not _colab_url:
        return Response(
            status_code=503,
            content=b"Colab Pro Tunnel URL not set. Run colab/BatikVTON_Colab_Pro_Server.ipynb and click Link.",
            media_type="text/plain",
            headers={"X-VTON-Error": "Colab Tunnel URL not set"},
        )
    video_bytes = await person_video.read()
    garment_bytes = await garment_image.read()
    back_bytes = await garment_back_image.read() if garment_back_image is not None else None
    video_name = person_video.filename or "person.mp4"
    video_mime = person_video.content_type or "video/mp4"
    files = {
        "person_video": (video_name, video_bytes, video_mime),
        "garment_image": ("garment_front.png", garment_bytes, "image/png"),
    }
    if back_bytes:
        files["garment_back_image"] = ("garment_back.png", back_bytes, "image/png")
    try:
        client = _get_http_client()
        r = await client.post(
            f"{_colab_url}/tryon/video/start",
            files=files,
            data={
                "motif_id": motif_id,
                "motif_name": motif_name,
                "cut_id": cut_id,
                "quality": quality,
                "engine": engine,
            },
            timeout=90.0,
        )
        return Response(content=r.content, status_code=r.status_code, media_type="application/json")
    except Exception as exc:
        err = f"Colab Video VTON start error: {exc}"[:180].replace("\n", " ")
        return Response(status_code=502, content=err.encode("utf-8"), media_type="text/plain")


@app.get("/api/tryon/video/status/{job_id}")
async def tryon_video_status(job_id: str):
    if not _colab_url:
        return Response(status_code=503, content=b"Colab Tunnel URL not set")
    try:
        client = _get_http_client()
        r = await client.get(f"{_colab_url}/tryon/video/status/{job_id}", timeout=20.0)
        return Response(content=r.content, status_code=r.status_code, media_type="application/json")
    except Exception as exc:
        return Response(status_code=502, content=str(exc).encode("utf-8"), media_type="text/plain")


@app.get("/api/tryon/video/result/{job_id}")
async def tryon_video_result(job_id: str):
    if not _colab_url:
        return Response(status_code=503, content=b"Colab Tunnel URL not set")
    try:
        client = _get_http_client()
        r = await client.get(f"{_colab_url}/tryon/video/result/{job_id}", timeout=120.0)
        return Response(
            content=r.content,
            status_code=r.status_code,
            media_type="video/mp4",
            headers={"X-VTON-Engine": r.headers.get("X-VTON-Engine", "wan-vace")},
        )
    except Exception as exc:
        return Response(status_code=502, content=str(exc).encode("utf-8"), media_type="text/plain")


@app.post("/api/tryon/video")
async def tryon_video(
    person_video: UploadFile = File(...),
    garment_image: UploadFile = File(...),
    garment_back_image: Optional[UploadFile] = File(None),
    motif_id: str = Form("parang"),
    motif_name: str = Form("Indonesian Batik"),
    cut_id: str = Form("kemeja"),
    quality: str = Form("balanced"),
    engine: str = Form("wan-vace"),
):
    """
    Proxies uploaded person video + garment image to the Colab Pro Wan2.1-VACE / CatVTON
    Video VTON endpoint (/tryon/video) and returns an H.264 MP4 for 3D Smart Mirror playback.
    """
    if not _colab_url:
        return Response(
            status_code=503,
            content=b"Colab Pro Tunnel URL not set. Run colab/BatikVTON_Colab_Pro_Server.ipynb and click Link.",
            media_type="text/plain",
            headers={"X-VTON-Error": "Colab Tunnel URL not set"},
        )

    video_bytes = await person_video.read()
    garment_bytes = await garment_image.read()
    back_bytes = await garment_back_image.read() if garment_back_image is not None else None
    video_name = person_video.filename or "person.mp4"
    video_mime = person_video.content_type or "video/mp4"
    files = {
        "person_video": (video_name, video_bytes, video_mime),
        "garment_image": ("garment_front.png", garment_bytes, "image/png"),
    }
    if back_bytes:
        files["garment_back_image"] = ("garment_back.png", back_bytes, "image/png")

    try:
        client = _get_http_client()
        r = await client.post(
            f"{_colab_url}/tryon/video",
            files=files,
            data={
                "motif_id": motif_id,
                "motif_name": motif_name,
                "cut_id": cut_id,
                "quality": quality,
                "engine": engine,
            },
            timeout=600.0,
        )
        r.raise_for_status()
        return Response(
            content=r.content,
            media_type="video/mp4",
            headers={"X-VTON-Engine": r.headers.get("X-VTON-Engine", f"{engine}-{quality}")},
        )
    except Exception as exc:
        err = f"Colab Video VTON error: {exc}"[:180].replace("\n", " ")
        return Response(
            status_code=502,
            content=err.encode("utf-8"),
            media_type="text/plain",
            headers={"X-VTON-Error": err},
        )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
