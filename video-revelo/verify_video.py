import json
import os
import re
import subprocess
import sys

ROOT = r"c:\Users\user\Documents\sistemas\fotogem\video-revelo"
MP4 = os.path.join(ROOT, "output", "revelo-motion-9x16.mp4")
SHEET = os.path.join(ROOT, "output", "folha_conferencia.jpg")
REPORT = os.path.join(ROOT, "output", "CONFERENCIA_FINAL.txt")
CUES = json.load(open(os.path.join(ROOT, "audio", "cues.json"), encoding="utf-8"))


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def main():
    lines = ["=== CONFERÊNCIA FINAL — REVELO MOTION 9:16 ==="]
    ok_all = True

    if not os.path.exists(MP4):
        print("ERRO: MP4 não encontrado:", MP4)
        sys.exit(1)

    # 1. Probe streams
    pr = run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", MP4])
    info = json.loads(pr.stdout)
    v = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
    a = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    dur = float(info["format"]["duration"])
    expected = float(CUES["dur"])

    res_ok = bool(v and v["width"] == 1080 and v["height"] == 1920)
    fps_ok = bool(v and v["r_frame_rate"] in ("30/1", "30000/1000"))
    dur_ok = abs(dur - expected) <= 0.5
    aud_ok = bool(a and int(a["channels"]) == 2)

    lines.append(f"[{'APROVADO' if res_ok else 'REPROVADO'}] Resolução: {v['width']}x{v['height']} (esperado 1080x1920)")
    lines.append(f"[{'APROVADO' if fps_ok else 'REPROVADO'}] FPS: {v['r_frame_rate']} (esperado 30/1)")
    lines.append(f"[{'APROVADO' if dur_ok else 'REPROVADO'}] Duração: {dur:.2f}s vs áudio {expected:.2f}s")
    lines.append(f"[{'APROVADO' if aud_ok else 'REPROVADO'}] Áudio estéreo: {a['codec_name']} {a['sample_rate']}Hz {a['channels']}ch")

    # 2. Black frame detection
    bd = run(["ffmpeg", "-i", MP4, "-vf", "blackdetect=d=0.1:pix_th=0.10", "-an", "-f", "null", "-"])
    blacks = [ln for ln in bd.stderr.splitlines() if "blackdetect" in ln and "black_start" in ln]
    blk_ok = len(blacks) == 0
    lines.append(f"[{'APROVADO' if blk_ok else 'REPROVADO'}] Tela preta no meio: {len(blacks)} ocorrências")

    # 3. Loudness & True Peak
    ld = run(["ffmpeg", "-i", MP4, "-af", "ebur128=peak=true", "-vn", "-f", "null", "-"])
    lufs = None
    peak = None
    for ln in ld.stderr.splitlines():
        m1 = re.search(r"^\s*I:\s*(-?\d+\.\d+)\s*LUFS", ln)
        if m1:
            lufs = float(m1.group(1))
        m2 = re.search(r"^\s*Peak:\s*(-?\d+\.\d+)\s*dBFS", ln)
        if m2:
            peak = float(m2.group(1))
    lufs_ok = lufs is not None and (-15.5 <= lufs <= -12.5)
    peak_ok = peak is not None and (peak <= -1.0)
    lines.append(f"[{'APROVADO' if lufs_ok else 'REPROVADO'}] Loudness integrado: {lufs} LUFS (alvo -14 ± 1.5)")
    lines.append(f"[{'APROVADO' if peak_ok else 'REPROVADO'}] Pico de áudio: {peak} dBFS (limite <= -1.0)")

    # 4. Extract contact sheet from the ACTUAL rendered MP4 (every 2.0s -> 6x4 grid)
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-i", MP4,
        "-vf", "fps=1/2.0,scale=270:-1,tile=6x4",
        "-q:v", "2", SHEET
    ], check=True)
    lines.append(f"[APROVADO] Folha de conferência gerada: {SHEET}")

    ok_all = all([res_ok, fps_ok, dur_ok, aud_ok, blk_ok, lufs_ok, peak_ok])
    lines.append(f"\nRESULTADO GERAL: {'APROVADO' if ok_all else 'REPROVADO'}")
    report_txt = "\n".join(lines)
    with open(REPORT, "w", encoding="utf-8") as f:
        f.write(report_txt + "\n")
    print(report_txt, flush=True)


if __name__ == "__main__":
    main()
