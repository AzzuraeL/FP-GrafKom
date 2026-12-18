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

import asyncio
import io
import json
import os
import sys
import tempfile
import types
import uuid
from pathlib import Path
from typing import Optional

import cv2
import numpy as np
from fastapi import Body, FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
import httpx
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
DMVTON_DIR = BASE_DIR / "DM-VTON"
DMVTON_WARP_CKPT = DMVTON_DIR / "checkpoints" / "dmvton_pf_warp.pt"
DMVTON_GEN_CKPT = DMVTON_DIR / "checkpoints" / "dmvton_pf_gen.pt"
_colab_url: str = os.environ.get("COLAB_VTON_URL", "").strip().rstrip("/")
_http_client: Optional[httpx.AsyncClient] = None
_mh_video_jobs: dict[str, dict] = {}


def _load_local_env():
    """Loads `.env` from repo root or backend dir without overriding shell environment vars."""
    for env_path in (BASE_DIR.parent / ".env", BASE_DIR / ".env"):
        if not env_path.is_file():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                key = k.strip()
                val = v.strip().strip('"').strip("'")
                if key:
                    os.environ.setdefault(key, val)
        except Exception as exc:
            print(f"[Env] Could not read {env_path}: {exc}")


_load_local_env()


def _get_magichour_api_key() -> str:
    return os.environ.get("MAGIC_HOUR_API_KEY", "").strip()


def _mh_headers(api_key: str) -> dict[str, str]:
    return {"accept": "application/json", "authorization": f"Bearer {api_key}"}


async def _mh_upload_bytes(data_bytes: bytes, file_type: str, ext: str, api_key: str) -> str:
    client = _get_http_client()
    r = await client.post(
        "https://api.magichour.ai/v1/files/upload-urls",
        headers={**_mh_headers(api_key), "content-type": "application/json"},
        json={"items": [{"type": file_type, "extension": ext}]},
        timeout=30.0,
    )
    if r.status_code >= 400:
        raise RuntimeError(f"Magic Hour upload-urls HTTP {r.status_code}: {r.text[:180]}")
    items = r.json().get("items") or []
    if not items:
        raise RuntimeError("Magic Hour upload-urls returned no items")
    upload_url = items[0].get("upload_url")
    file_path = items[0].get("file_path")
    if not upload_url or not file_path:
        raise RuntimeError("Magic Hour upload-urls response incomplete")
    put_r = await client.put(upload_url, content=data_bytes, timeout=120.0)
    if put_r.status_code >= 400:
        raise RuntimeError(f"Magic Hour storage upload HTTP {put_r.status_code}")
    return file_path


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


def _composite_garment_rgb(garment_img: Image.Image) -> Image.Image:
    rgba = garment_img.convert("RGBA")
    bg = Image.new("RGB", rgba.size, (246, 244, 240))
    bg.paste(rgba, mask=rgba.split()[3])
    return bg


def _extract_video_frame0_and_duration(video_bytes: bytes) -> tuple[Optional[Image.Image], float]:
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tf:
            tf.write(video_bytes)
            tmp_path = tf.name
        cap = cv2.VideoCapture(tmp_path)
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 24.0)
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = (total / fps) if (fps > 0.1 and total > 0) else 5.0
        ok, frame = cap.read()
        cap.release()
        if not ok or frame is None:
            return None, duration
        return Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)), duration
    except Exception as exc:
        print(f"[Video Keyframe] Failed: {exc}")
        return None, 5.0
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


async def run_magichour_clothes_changer(
    person_img: Image.Image, garment_img: Image.Image, cut_id: str = "kemeja"
) -> tuple[Optional[Image.Image], Optional[str], Optional[bytes]]:
    api_key = _get_magichour_api_key()
    if not api_key:
        return None, "MAGIC_HOUR_API_KEY not configured in .env", None

    p_buf = io.BytesIO()
    person_img.convert("RGB").save(p_buf, format="JPEG", quality=92)
    g_buf = io.BytesIO()
    _composite_garment_rgb(garment_img).save(g_buf, format="PNG")
    g_type = {"kain": "lower_body", "set": "entire_outfit"}.get(cut_id, "upper_body")

    try:
        p_path, g_path = await asyncio.gather(
            _mh_upload_bytes(p_buf.getvalue(), "image", "jpg", api_key),
            _mh_upload_bytes(g_buf.getvalue(), "image", "png", api_key),
        )
        client = _get_http_client()
        r = await client.post(
            "https://api.magichour.ai/v1/ai-clothes-changer",
            headers={**_mh_headers(api_key), "content-type": "application/json"},
            json={
                "name": f"Pendopo Batik {cut_id}",
                "assets": {
                    "person_file_path": p_path,
                    "garment_file_path": g_path,
                    "garment_type": g_type,
                },
            },
            timeout=30.0,
        )
        if r.status_code >= 400:
            err_msg = r.text[:180]
            try:
                err_msg = r.json().get("message") or err_msg
            except Exception:
                pass
            return None, f"Magic Hour HTTP {r.status_code}: {err_msg}", None
        proj_id = r.json().get("id")
        if not proj_id:
            return None, "Magic Hour did not return an image project id", None

        for _ in range(60):
            await asyncio.sleep(2.0)
            st_r = await client.get(
                f"https://api.magichour.ai/v1/image-projects/{proj_id}",
                headers=_mh_headers(api_key),
                timeout=20.0,
            )
            if st_r.status_code >= 400:
                return None, f"Magic Hour status HTTP {st_r.status_code}: {st_r.text[:160]}", None
            st_data = st_r.json()
            status = st_data.get("status", "")
            if status == "complete":
                downloads = st_data.get("downloads") or []
                if not downloads or not downloads[0].get("url"):
                    return None, "Magic Hour completed without download URL", None
                dl_r = await client.get(downloads[0]["url"], timeout=60.0)
                dl_r.raise_for_status()
                out_pil = Image.open(io.BytesIO(dl_r.content)).convert("RGB")
                if out_pil.size != person_img.size:
                    out_pil = out_pil.resize(person_img.size, Image.Resampling.LANCZOS)
                return out_pil, None, dl_r.content
            if status in ("error", "canceled"):
                err_obj = st_data.get("error") or {}
                err_msg = err_obj.get("message") or str(err_obj) or f"Magic Hour status={status}"
                return None, err_msg[:180], None
        return None, "Magic Hour image clothes-changer timed out", None
    except Exception as exc:
        print(f"[MagicHour Image] Error: {exc}")
        return None, str(exc)[:180], None


@app.get("/api/magichour/account")
async def magichour_account():
    api_key = _get_magichour_api_key()
    if not api_key:
        return Response(status_code=503, content=b"MAGIC_HOUR_API_KEY not configured")
    client = _get_http_client()
    r = await client.get("https://api.magichour.ai/v1/account", headers=_mh_headers(api_key), timeout=15.0)
    return Response(content=r.content, status_code=r.status_code, media_type="application/json")


@app.get("/api/health")
async def health():
    dm_ready = is_dmvton_ready()
    return {
        "status": "ok",
        "gpu": detect_gpu_name(),
        "dmvton_ready": dm_ready,
        "magichour_ready": bool(_get_magichour_api_key()),
        "colab_url": _colab_url,
        "colab_ready": bool(_colab_url),
        "active_engine": "dm-vton" if dm_ready else "idm-vton-cloud",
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

    if engine == "magichour":
        result_img, mh_err, _ = await run_magichour_clothes_changer(
            person_img, garment_img, cut_id
        )
        if result_img is not None:
            used_engine = "magichour-clothes-changer"
        elif mh_err:
            error_note = mh_err[:180].replace("\n", " ")

    if result_img is None and engine == "colab":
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

    if result_img is None and engine in ("auto", "dmvton"):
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


async def _run_mh_video_job(
    job_id: str,
    video_bytes: bytes,
    video_ext: str,
    garment_bytes: bytes,
    cut_id: str,
    quality: str,
    api_key: str,
):
    def _set(progress: float, msg: str):
        if job_id in _mh_video_jobs:
            _mh_video_jobs[job_id]["progress"] = round(float(progress), 3)
            _mh_video_jobs[job_id]["message"] = msg

    try:
        _set(0.06, "Extracting keyframe from video...")
        frame0, duration = _extract_video_frame0_and_duration(video_bytes)
        if frame0 is None:
            raise RuntimeError("Could not read first frame from uploaded video")

        if quality == "fast":
            cap_s, resolution = 4.0, "480p"
        elif quality == "ultra":
            cap_s, resolution = 10.0, "720p"
        else:
            cap_s, resolution = 6.0, "480p"
        end_s = max(1.0, min(duration, cap_s))

        _set(0.14, "Dressing Frame 0 via Magic Hour Clothes Changer...")
        garment_pil = Image.open(io.BytesIO(garment_bytes)).convert("RGBA")
        dressed_pil, mh_err, dressed_bytes = await run_magichour_clothes_changer(
            frame0, garment_pil, cut_id
        )
        if dressed_pil is None or not dressed_bytes:
            raise RuntimeError(mh_err or "Magic Hour Frame 0 clothes changer failed")

        _set(0.34, "Uploading video & dressed keyframe to Magic Hour...")
        v_path, img_path = await asyncio.gather(
            _mh_upload_bytes(video_bytes, "video", video_ext, api_key),
            _mh_upload_bytes(dressed_bytes, "image", "png", api_key),
        )

        _set(0.46, f"Starting Magic Hour Wan-Animate ({end_s:.1f}s @ {resolution})...")
        client = _get_http_client()

        async def _post_character_replace(target_res: str):
            return await client.post(
                "https://api.magichour.ai/v1/character-replace",
                headers={**_mh_headers(api_key), "content-type": "application/json"},
                json={
                    "name": f"Pendopo Batik Video {cut_id}",
                    "start_seconds": 0.0,
                    "end_seconds": round(end_s, 2),
                    "model": "wan-animate",
                    "resolution": target_res,
                    "assets": {
                        "video_file_path": v_path,
                        "image_file_path": img_path,
                    },
                },
                timeout=45.0,
            )

        cr_r = await _post_character_replace(resolution)
        if (
            cr_r.status_code == 402
            and resolution != "480p"
            and ("plan_upgrade_required" in cr_r.text or "720p" in cr_r.text)
        ):
            resolution = "480p"
            _set(0.47, f"Free tier: retrying Wan-Animate ({end_s:.1f}s @ 480p)...")
            cr_r = await _post_character_replace("480p")

        if cr_r.status_code >= 400:
            err_msg = cr_r.text[:180]
            try:
                err_msg = cr_r.json().get("message") or err_msg
            except Exception:
                pass
            raise RuntimeError(f"Magic Hour HTTP {cr_r.status_code}: {err_msg}")
        proj_id = cr_r.json().get("id")
        if not proj_id:
            raise RuntimeError("Magic Hour did not return a video project id")

        for step in range(140):
            await asyncio.sleep(3.0)
            st_r = await client.get(
                f"https://api.magichour.ai/v1/video-projects/{proj_id}",
                headers=_mh_headers(api_key),
                timeout=20.0,
            )
            if st_r.status_code >= 400:
                raise RuntimeError(f"Video status HTTP {st_r.status_code}: {st_r.text[:160]}")
            st_data = st_r.json()
            status = st_data.get("status", "")
            if status == "complete":
                downloads = st_data.get("downloads") or []
                if not downloads or not downloads[0].get("url"):
                    raise RuntimeError("Magic Hour completed without video download URL")
                _set(0.95, "Downloading Magic Hour video...")
                dl_r = await client.get(downloads[0]["url"], timeout=120.0)
                dl_r.raise_for_status()
                _mh_video_jobs[job_id]["mp4"] = dl_r.content
                _mh_video_jobs[job_id]["progress"] = 1.0
                _mh_video_jobs[job_id]["status"] = "done"
                _mh_video_jobs[job_id]["message"] = "Video Try-On Ready!"
                return
            if status in ("error", "canceled"):
                err_obj = st_data.get("error") or {}
                err_msg = err_obj.get("message") or str(err_obj) or f"Magic Hour status={status}"
                raise RuntimeError(err_msg[:180])
            pct = min(0.94, 0.52 + 0.42 * (step / 45.0))
            _set(pct, f"Magic Hour Wan-Animate rendering ({status or 'queued'})...")

        raise RuntimeError("Magic Hour video job timed out after 7 minutes")
    except Exception as exc:
        print(f"[MagicHour Video Job {job_id}] Error: {exc}")
        if job_id in _mh_video_jobs:
            _mh_video_jobs[job_id]["status"] = "error"
            _mh_video_jobs[job_id]["error"] = str(exc)[:180]
            _mh_video_jobs[job_id]["message"] = f"Error: {exc}"


@app.post("/api/tryon/video/start")
async def tryon_video_start(
    person_video: UploadFile = File(...),
    garment_image: UploadFile = File(...),
    garment_back_image: Optional[UploadFile] = File(None),
    batik_tile_image: Optional[UploadFile] = File(None),
    is_fashion_photo: str = Form("0"),
    motif_id: str = Form("parang"),
    motif_name: str = Form("Indonesian Batik"),
    cut_id: str = Form("kemeja"),
    quality: str = Form("balanced"),
    engine: str = Form("raft-uv"),
):
    video_bytes = await person_video.read()
    garment_bytes = await garment_image.read()
    if engine == "magichour":
        api_key = _get_magichour_api_key()
        if not api_key:
            return Response(
                status_code=503,
                content=b"MAGIC_HOUR_API_KEY not set in .env.",
                media_type="text/plain",
                headers={"X-VTON-Error": "MAGIC_HOUR_API_KEY not set in .env"},
            )
        if len(_mh_video_jobs) > 8:
            _mh_video_jobs.pop(next(iter(_mh_video_jobs)), None)
        job_id = "mh_" + uuid.uuid4().hex[:10]
        ext = (Path(person_video.filename or "person.mp4").suffix.lstrip(".") or "mp4").lower()
        _mh_video_jobs[job_id] = {
            "status": "running",
            "progress": 0.02,
            "message": "Queued for Magic Hour AI...",
            "engine": f"magichour-{quality}",
            "mp4": None,
            "error": "",
        }
        asyncio.create_task(
            _run_mh_video_job(job_id, video_bytes, ext, garment_bytes, cut_id, quality, api_key)
        )
        return {"job_id": job_id, "status": "running", "engine": f"magichour-{quality}"}

    if not _colab_url:
        return Response(
            status_code=503,
            content=b"Colab Pro Tunnel URL not set. Run colab/BatikVTON_Colab_Pro_Server.ipynb and click Link.",
            media_type="text/plain",
            headers={"X-VTON-Error": "Colab Tunnel URL not set"},
        )
    back_bytes = await garment_back_image.read() if garment_back_image is not None else None
    tile_bytes = await batik_tile_image.read() if batik_tile_image is not None else None
    video_name = person_video.filename or "person.mp4"
    video_mime = person_video.content_type or "video/mp4"
    files = {
        "person_video": (video_name, video_bytes, video_mime),
        "garment_image": ("garment_front.png", garment_bytes, "image/png"),
    }
    if back_bytes:
        files["garment_back_image"] = ("garment_back.png", back_bytes, "image/png")
    if tile_bytes:
        files["batik_tile_image"] = ("batik_tile.png", tile_bytes, "image/png")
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
                "is_fashion_photo": is_fashion_photo,
            },
            timeout=90.0,
        )
        return Response(content=r.content, status_code=r.status_code, media_type="application/json")
    except Exception as exc:
        err = f"Colab Video VTON start error: {exc}"[:180].replace("\n", " ")
        return Response(status_code=502, content=err.encode("utf-8"), media_type="text/plain")


@app.get("/api/tryon/video/status/{job_id}")
async def tryon_video_status(job_id: str):
    if job_id.startswith("mh_"):
        job = _mh_video_jobs.get(job_id)
        if not job:
            return Response(status_code=404, content=b"Magic Hour job not found")
        return {
            "job_id": job_id,
            "status": job["status"],
            "progress": job["progress"],
            "message": job["message"],
            "engine": job["engine"],
            "error": job["error"],
        }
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
    if job_id.startswith("mh_"):
        job = _mh_video_jobs.get(job_id)
        if not job or job["status"] != "done" or not job["mp4"]:
            return Response(status_code=404, content=b"Result not ready")
        return Response(
            content=job["mp4"],
            media_type="video/mp4",
            headers={"X-VTON-Engine": job["engine"]},
        )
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
    batik_tile_image: Optional[UploadFile] = File(None),
    is_fashion_photo: str = Form("0"),
    motif_id: str = Form("parang"),
    motif_name: str = Form("Indonesian Batik"),
    cut_id: str = Form("kemeja"),
    quality: str = Form("balanced"),
    engine: str = Form("raft-uv"),
):
    """
    Proxies uploaded person video + garment image to the Colab Pro RAFT-UV / Wan2.1-VACE / CatVTON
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
    tile_bytes = await batik_tile_image.read() if batik_tile_image is not None else None
    video_name = person_video.filename or "person.mp4"
    video_mime = person_video.content_type or "video/mp4"
    files = {
        "person_video": (video_name, video_bytes, video_mime),
        "garment_image": ("garment_front.png", garment_bytes, "image/png"),
    }
    if back_bytes:
        files["garment_back_image"] = ("garment_back.png", back_bytes, "image/png")
    if tile_bytes:
        files["batik_tile_image"] = ("batik_tile.png", tile_bytes, "image/png")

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
                "is_fashion_photo": is_fashion_photo,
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


DIST_DIR = BASE_DIR.parent / "dist"
if (DIST_DIR / "index.html").is_file():
    app.mount("/", StaticFiles(directory=str(DIST_DIR), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("HOST", "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run(app, host=host, port=port)
