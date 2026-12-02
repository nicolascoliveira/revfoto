import asyncio
import io
import json
import multiprocessing
import os
import shutil
import subprocess
import time
from concurrent.futures import ProcessPoolExecutor, wait
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

ROOT = r"c:\Users\user\Documents\sistemas\fotogem\video-revelo"
COMP = "file:///" + os.path.join(ROOT, "comp.html").replace("\\", "/")
AUDIO = os.path.join(ROOT, "audio", "master_mix.wav")
OUT_DIR = os.path.join(ROOT, "output")
FRAMES_DIR = os.path.join(ROOT, "work", "_render_frames")
OUT_MP4 = os.path.join(OUT_DIR, "revelo-motion-9x16.mp4")
OUT_POSTER = os.path.join(OUT_DIR, "poster.jpg")

WIDTH = 1080
HEIGHT = 1920
FPS = 30
SHUTTER_DEG = 180.0
SAMPLES = 4

_u = np.arange(256) / 255.0
SRGB_TO_LIN = np.where(_u <= 0.04045, _u / 12.92, ((_u + 0.055) / 1.055) ** 2.4).astype(np.float32)
_l = np.arange(65536) / 65535.0
LIN_TO_SRGB = np.clip(
    np.rint(np.where(_l <= 0.0031308, _l * 12.92, 1.055 * np.power(_l, 1 / 2.4) - 0.055) * 255.0),
    0, 255
).astype(np.uint8)


def decode_rgb(png_bytes):
    return np.asarray(Image.open(io.BytesIO(png_bytes)).convert("RGB"))


def cut_side(small):
    n = len(small)
    if n < 4:
        return list(range(n))
    d = np.array([np.abs(small[k + 1] - small[k]).mean() for k in range(n - 1)])
    j = int(d.argmax())
    if d[j] <= 0 or d[j] < 3.0 * np.delete(d, j).max():
        return list(range(n))
    return list(range(j + 1, n)) if j < n // 2 else list(range(j + 1))


def integrate_pngs(pngs):
    small = [np.asarray(Image.open(io.BytesIO(p)).convert("L").reduce(8), np.int16) for p in pngs]
    keep = cut_side(small)
    acc = None
    for k in keep:
        lin = SRGB_TO_LIN[decode_rgb(pngs[k])]
        acc = lin if acc is None else (acc + lin)
    idx = np.clip(np.rint(acc * (65535.0 / len(keep))), 0, 65535).astype(np.uint16)
    return LIN_TO_SRGB[idx], len(keep) < len(pngs)


async def _worker(job):
    fps, dur, fr = job["fps"], job["dur"], job["fr"]
    open_s = (SHUTTER_DEG / 360.0) / fps
    stats = {"captures": 0, "still": 0, "cuts": 0, "errors": []}

    async with async_playwright() as p:
        br = await p.chromium.launch()
        ctx = await br.new_context(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1)
        pg = await ctx.new_page()
        pg.on("pageerror", lambda e: stats["errors"].append(str(e)))
        await pg.goto(job["comp"])
        await pg.evaluate("window.__ready")

        async def grab(t_val):
            await pg.evaluate(f"window.__seek({t_val:.6f})")
            stats["captures"] += 1
            return await pg.screenshot(type="png")

        for f in range(job["k"], job["N"], job["n"]):
            t = f / fps
            path = os.path.join(fr, f"{f:05d}.png")
            t0 = max(0.0, t - open_s * 0.5)
            t1 = min(dur - 1e-6, t + open_s * 0.5)

            moving = await pg.evaluate(f"window.__motion({t0:.6f}, {t1:.6f}) > 0")
            if not moving:
                raw = await grab(t)
                with open(path, "wb") as fp:
                    fp.write(raw)
                stats["still"] += 1
                continue

            times = [min(max(t + open_s * ((s + 0.5) / SAMPLES - 0.5), 0.0), dur - 1e-6) for s in range(SAMPLES)]
            first = await grab(times[0])
            last = await grab(times[-1])
            if first == last:
                with open(path, "wb") as fp:
                    fp.write(first)
                stats["still"] += 1
                continue

            pngs = [first] + [await grab(tk) for tk in times[1:-1]] + [last]
            img, cut = integrate_pngs(pngs)
            stats["cuts"] += int(cut)
            Image.fromarray(img).save(path, compress_level=1)

        await br.close()
    return stats


def worker_entry(job):
    return asyncio.run(_worker(job))


def progress_bar(pct, done, total, desc):
    filled = int(round(pct / 10.0))
    bar = "█" * filled + "░" * (10 - filled)
    print(f"[{bar}] {pct:3d}% ({done}/{total}) - {desc}", flush=True)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    shutil.rmtree(FRAMES_DIR, ignore_errors=True)
    os.makedirs(FRAMES_DIR, exist_ok=True)

    cues = json.load(open(os.path.join(ROOT, "audio", "cues.json"), encoding="utf-8"))
    dur = float(cues["dur"])
    total_frames = int(round(dur * FPS))
    nw = max(2, min(8, (os.cpu_count() or 4) - 2))

    print(f"Iniciando render 1080x1920 @ {FPS}fps · {dur:.2f}s ({total_frames} frames) em {nw} workers · shutter {SHUTTER_DEG:.0f}°", flush=True)
    progress_bar(0, 0, total_frames, "Inicializando navegadores Chromium paralelos")

    job_base = dict(comp=COMP, fr=FRAMES_DIR, fps=FPS, dur=dur, N=total_frames, n=nw)
    t0 = time.time()
    last_reported = -1

    with ProcessPoolExecutor(max_workers=nw, mp_context=multiprocessing.get_context("spawn")) as ex:
        futs = [ex.submit(worker_entry, dict(job_base, k=k)) for k in range(nw)]
        while wait(futs, timeout=2.5).not_done:
            done = len(os.listdir(FRAMES_DIR))
            pct = min(90, int(done / total_frames * 90))
            if pct >= last_reported + 5:
                elapsed = time.time() - t0
                progress_bar(pct, done, total_frames, f"Renderizando frames 1080x1920 ({elapsed:.0f}s)")
                last_reported = pct
        results = [f.result() for f in futs]

    render_secs = time.time() - t0
    caps = sum(r["captures"] for r in results)
    stills = sum(r["still"] for r in results)
    cuts = sum(r["cuts"] for r in results)
    errs = [e for r in results for e in r["errors"]]

    progress_bar(92, total_frames, total_frames, f"Frames prontos em {render_secs:.1f}s ({caps} capturas, {stills} estáticos, {cuts} cortes limpos)")
    if errs:
        print("AVISO page errors:", errs[:5], flush=True)

    # Save crisp hero poster thumbnail from Marina reveal frame (t = 1.25s)
    poster_frame = os.path.join(FRAMES_DIR, f"{int(round(1.25 * FPS)):05d}.png")
    if os.path.exists(poster_frame):
        Image.open(poster_frame).convert("RGB").save(OUT_POSTER, quality=94)

    progress_bar(95, total_frames, total_frames, "Codificando MP4 H.264 High + áudio masterizado (-14 LUFS)")
    cmd = [
        "ffmpeg", "-v", "error", "-y",
        "-framerate", str(FPS),
        "-i", os.path.join(FRAMES_DIR, "%05d.png"),
        "-i", AUDIO,
        "-c:v", "libx264", "-preset", "medium", "-crf", "17",
        "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.2",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
        "-movflags", "+faststart",
        "-shortest",
        OUT_MP4,
    ]
    subprocess.run(cmd, check=True)

    shutil.rmtree(FRAMES_DIR, ignore_errors=True)
    size_mb = os.path.getsize(OUT_MP4) / (1024 * 1024)
    total_secs = time.time() - t0
    progress_bar(100, total_frames, total_frames, f"Concluído em {total_secs:.1f}s -> {OUT_MP4} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
