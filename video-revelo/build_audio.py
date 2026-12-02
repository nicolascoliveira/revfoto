import json
import os
import subprocess
import sys
import wave
import numpy as np
from scipy import signal

sys.path.insert(0, r"C:\Users\user\.gemini\config\skills\onetake\scripts")
import sfx_palette as SP

ROOT = r"c:\Users\user\Documents\sistemas\fotogem\video-revelo"
AUDIO_DIR = os.path.join(ROOT, "audio")
MUSIC_SRC = r"C:\Users\user\.gemini\config\skills\brag\assets\music\happy-beats-business-moves-vol-12-by-ende-dot-app.mp3"
SFX_DIR = r"C:\Users\user\.gemini\config\skills\video-edit\assets\template\assets\sfx"

SR = 48000


def load_wav_stereo(path, sr=SR, start=0.0, dur=None):
    cmd = ["ffmpeg", "-v", "error"]
    if start > 0:
        cmd += ["-ss", f"{start:.3f}"]
    cmd += ["-i", path]
    if dur is not None:
        cmd += ["-t", f"{dur:.3f}"]
    cmd += ["-ac", "2", "-ar", str(sr), "-f", "f32le", "-"]
    raw = subprocess.check_output(cmd)
    arr = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()
    return arr


def load_mono(path, sr=SR):
    arr = load_wav_stereo(path, sr=sr)
    return arr.mean(axis=1)


def find_word(words, substr, after=0.0, fallback=0.0):
    sub = substr.lower()
    for w in words:
        if w["start"] >= after - 0.05 and sub in w["word"].lower():
            return float(w["start"])
    return float(fallback)


def main():
    meta = json.load(open(os.path.join(AUDIO_DIR, "words.json"), encoding="utf-8"))
    words = meta["words"]
    blocks = {b["name"]: b for b in meta["blocks"]}
    dur = float(meta["duration"])
    n_samples = int(round(dur * SR))

    print("[██░░░░░░░░] 20% - Calculando cues sincronizados pela voz...", flush=True)

    # Extract exact key timestamps from word alignment
    cues = {
        "dur": round(dur, 3),
        "t_marina": find_word(words, "marina", 0.0, 0.86),
        "t_foto": find_word(words, "fotograf", 1.5, 2.30),
        "t_mas": find_word(words, "mas", 3.5, 4.06),
        "t_pastas": find_word(words, "pastas", 4.5, 5.30),
        "t_drive": find_word(words, "drive", 5.0, 5.90),
        "t_whats": find_word(words, "whats", 6.0, 7.20),
        "t_planilhas": find_word(words, "planilh", 7.4, 8.08),
        "t_cobrancas": find_word(words, "cobran", 8.0, 8.56),
        "t_agenda_enche": blocks["b2_pain"]["start"],
        "t_mais_facil": find_word(words, "fácil", 10.5, 11.54),
        "t_sinal": find_word(words, "sinal", 11.5, 12.50),
        "t_escolha": find_word(words, "escolha", 12.6, 13.46),
        "t_fotos": find_word(words, "fotos", 13.4, 13.96),
        "t_travar": find_word(words, "travar", 14.5, 15.10),
        "t_turn": blocks["b3_turn"]["start"],
        "t_bagunca": find_word(words, "bagun", 16.5, 17.50),
        "t_revelo_intro": find_word(words, "rev", 17.8, 18.55),
        "t_orbit_start": blocks["b4_orbit"]["start"] - 0.15,
        "t_mod_1": find_word(words, "orçament", 18.8, 19.34),
        "t_mod_2": find_word(words, "contrat", 19.8, 20.30),
        "t_mod_3": find_word(words, "galeri", 20.7, 21.18),
        "t_mod_4": find_word(words, "extras", 21.6, 22.10),
        "t_mod_5": find_word(words, "agend", 22.5, 23.02),
        "t_mod_6": find_word(words, "financeir", 23.2, 23.68),
        "t_tudo_org": blocks["b5_mobile"]["start"],
        "t_celular": find_word(words, "direto", 25.5, 26.55),
        "t_tour_orc": blocks["b6_tour"]["start"],
        "t_tour_assin": find_word(words, "assinat", 29.0, 29.94),
        "t_tour_gal": find_word(words, "entreg", 30.2, 30.72),
        "t_tour_pix": find_word(words, "venda", 31.8, 32.28),
        "t_tour_dia": find_word(words, "veja", 33.8, 34.54),
        "t_cada_dia": find_word(words, "cada", 35.5, 36.60),
        "t_menos": blocks["b7_close"]["start"],
        "t_mais_ctrl": find_word(words, "mais", blocks["b7_close"]["start"] + 0.5, blocks["b7_close"]["start"] + 1.5),
        "t_outro": blocks["b8_outro"]["start"],
        "t_outro_end": blocks["b8_outro"]["end"],
    }

    cues_path = os.path.join(AUDIO_DIR, "cues.json")
    with open(cues_path, "w", encoding="utf-8") as f:
        json.dump(cues, f, indent=2)
    print("  Cues salvos em:", cues_path, flush=True)
    for k, v in cues.items():
        print(f"    {k:16s} = {v:.3f}s", flush=True)

    print("[████░░░░░░] 40% - Montando trilha de SFX coesa (spatial room)...", flush=True)
    s = SP.Score(dur=dur, T60=0.85)

    # Load crisp studio recorded SFX clips
    sfx_whoosh = load_mono(os.path.join(SFX_DIR, "whoosh-short.mp3"))
    sfx_pop = load_mono(os.path.join(SFX_DIR, "pop.mp3"))
    sfx_click = load_mono(os.path.join(SFX_DIR, "click.mp3"))
    sfx_click_soft = load_mono(os.path.join(SFX_DIR, "click-soft.mp3"))
    sfx_impact = load_mono(os.path.join(SFX_DIR, "impact-bass-1.mp3"))
    sfx_sparkle = load_mono(os.path.join(SFX_DIR, "sparkle.mp3"))

    # Normalize loaded clips
    def norm(x):
        return x / (np.abs(x).max() + 1e-9)

    sfx_whoosh = norm(sfx_whoosh)
    sfx_pop = norm(sfx_pop)
    sfx_click = norm(sfx_click)
    sfx_click_soft = norm(sfx_click_soft)
    sfx_impact = norm(sfx_impact)
    sfx_sparkle = norm(sfx_sparkle)

    # Beat 1: Marina + Camera shutter
    s.place(SP.bubble(480, 0.18), 0.15, gain=0.22, send=0.25)
    s.place(sfx_pop, cues["t_marina"], gain=0.26, pan=-0.1, send=0.2)
    # Camera shutter double-click on "fotografia"
    s.place(SP.wood(320, 0.08), cues["t_foto"], gain=0.45, pan=0.05, send=0.15)
    s.place(SP.wood(210, 0.09), cues["t_foto"] + 0.055, gain=0.35, pan=0.05, send=0.20)

    # Beat 2: Full-bleed dark contrast "Mas organiza tudo em"
    s.place(sfx_whoosh, max(0, cues["t_mas"] - 0.12), gain=0.35, pan=-0.3, pan_to=0.3, send=0.3)
    s.place(SP.sub(68, 0.45), cues["t_mas"], gain=0.38, send=0.15)

    # Beat 3: Chaos pile pops
    s.place(sfx_whoosh, max(0, cues["t_pastas"] - 0.14), gain=0.28, pan=0.2, pan_to=-0.2, send=0.25)
    s.place(sfx_pop, cues["t_pastas"], gain=0.28, pan=-0.25, send=0.2)
    s.place(sfx_pop, cues["t_whats"], gain=0.30, pan=0.25, send=0.2)
    s.place(SP.bubble(540, 0.16), cues["t_planilhas"], gain=0.28, pan=-0.2, send=0.2)
    s.place(SP.bubble(620, 0.16), cues["t_cobrancas"], gain=0.30, pan=0.2, send=0.2)

    # Beat 4: Rising chart
    s.place(SP.air(0.55, 240, 2000, 1.3, 0.6), cues["t_agenda_enche"], gain=0.32, send=0.35)
    for k in range(4):
        s.place(sfx_click_soft, cues["t_agenda_enche"] + 0.25 + k * 0.14, gain=0.18 + k * 0.03, pan=-0.3 + k * 0.2, send=0.15)

    # Beat 5: Worried Marina + alert pings
    s.place(sfx_whoosh, max(0, cues["t_mais_facil"] - 0.15), gain=0.25, send=0.2)
    s.place(SP.glass(520, 0.45, 0.6), cues["t_sinal"], gain=0.22, pan=0.35, send=0.35)
    s.place(SP.glass(466, 0.45, 0.6), cues["t_escolha"], gain=0.22, pan=-0.35, send=0.35)
    s.place(SP.glass(587, 0.45, 0.6), cues["t_fotos"], gain=0.22, pan=-0.25, send=0.35)
    s.place(SP.glass(415, 0.50, 0.6), cues["t_travar"], gain=0.24, pan=0.30, send=0.35)

    # Beat 6: Turn / Drop ("Pra acabar com essa BAGUNÇA -> Revelo")
    s.place(SP.air(0.45, 220, 3200, 1.4, 0.85), max(0, cues["t_turn"] - 0.28), gain=0.45, send=0.4)
    s.place(sfx_impact, cues["t_bagunca"], gain=0.42, send=0.3)
    s.place(SP.sub(58, 0.7), cues["t_revelo_intro"], gain=0.50, send=0.25)
    s.place(sfx_sparkle, cues["t_revelo_intro"] + 0.05, gain=0.24, send=0.45)

    # Beat 7: 6 orbital modules passing front
    for idx, key in enumerate(["t_mod_1", "t_mod_2", "t_mod_3", "t_mod_4", "t_mod_5", "t_mod_6"]):
        pan = -0.25 if idx % 2 == 0 else 0.25
        s.place(SP.air(0.24, 300, 1800, 1.2, 0.4), max(0, cues[key] - 0.08), gain=0.18, pan=pan, pan_to=-pan, send=0.25)
        s.place(sfx_click_soft, cues[key], gain=0.22, pan=0.0, send=0.2)

    # Beat 8: Tudo em um só lugar + Mobile phone rise
    s.place(sfx_whoosh, max(0, cues["t_tudo_org"] - 0.10), gain=0.30, send=0.3)
    s.place(SP.air(0.35, 250, 2200), max(0, cues["t_celular"] - 0.12), gain=0.32, send=0.3)
    s.place(SP.glass(659, 0.7, 0.7), cues["t_celular"] + 0.10, gain=0.22, send=0.4)

    # Beat 9A: Proposals & Contracts
    s.place(sfx_whoosh, max(0, cues["t_tour_orc"] - 0.10), gain=0.28, send=0.25)
    s.place(sfx_pop, cues["t_tour_orc"] + 0.12, gain=0.24, pan=-0.2, send=0.2)
    s.place(SP.air(0.30, 400, 2600), cues["t_tour_assin"] - 0.25, gain=0.24, pan=-0.3, pan_to=0.3, send=0.3)
    s.place(sfx_click, cues["t_tour_assin"] + 0.12, gain=0.32, pan=0.15, send=0.2)

    # Beat 9B: Gallery in phone (hearts tapping + extra photos!)
    s.place(sfx_whoosh, max(0, cues["t_tour_gal"] - 0.10), gain=0.28, send=0.25)
    s.place(SP.bubble(560, 0.14), cues["t_tour_gal"] + 0.22, gain=0.24, pan=-0.2, send=0.2)
    s.place(SP.bubble(660, 0.14), cues["t_tour_gal"] + 0.48, gain=0.26, pan=0.2, send=0.2)
    s.place(SP.bubble(780, 0.16), cues["t_tour_gal"] + 0.74, gain=0.28, pan=0.0, send=0.25)

    # Beat 9C: Pix Automático full-bleed Lime
    s.place(sfx_whoosh, max(0, cues["t_tour_pix"] - 0.12), gain=0.36, send=0.3)
    s.place(SP.sub(65, 0.5), cues["t_tour_pix"], gain=0.40, send=0.2)
    s.place(SP.glass(880, 0.6, 0.8), cues["t_tour_pix"] + 0.55, gain=0.25, send=0.45)
    s.place(SP.glass(1318, 0.8, 0.8), cues["t_tour_pix"] + 0.68, gain=0.28, send=0.50)

    # Beat 9D: Odometer day counter
    s.place(sfx_whoosh, max(0, cues["t_tour_dia"] - 0.10), gain=0.28, send=0.25)
    for step in range(9):
        # Decelerating mechanical ticks
        dt = 0.25 + (step ** 1.25) * 0.11
        if cues["t_tour_dia"] + dt < cues["t_menos"] - 0.2:
            s.place(SP.wood(280 + step * 18, 0.06), cues["t_tour_dia"] + dt, gain=0.20, send=0.15)
    s.place(SP.glass(784, 0.6, 0.7), cues["t_cada_dia"] + 0.15, gain=0.22, send=0.35)

    # Beat 10: Menos improviso -> Mais controle
    s.place(sfx_whoosh, max(0, cues["t_menos"] - 0.10), gain=0.28, send=0.25)
    s.place(sfx_whoosh, max(0, cues["t_mais_ctrl"] - 0.12), gain=0.38, send=0.3)
    s.place(SP.sub(62, 0.55), cues["t_mais_ctrl"], gain=0.42, send=0.2)

    # Beat 11: Revelo final lockup
    s.place(SP.air(0.35, 260, 2000), max(0, cues["t_outro"] - 0.16), gain=0.30, send=0.35)
    s.place(SP.sub(55, 0.9), cues["t_outro"], gain=0.44, send=0.3)
    s.place(SP.glass(523.25, 1.2, 0.7), cues["t_outro"] + 0.04, gain=0.22, send=0.55)
    s.place(SP.glass(783.99, 1.4, 0.7), cues["t_outro"] + 0.12, gain=0.24, send=0.60)
    s.place(sfx_sparkle, cues["t_outro"] + 0.25, gain=0.22, send=0.5)

    sfx_path = os.path.join(AUDIO_DIR, "sfx.wav")
    s.write(sfx_path, peak_db=-10.0)

    print("[██████░░░░] 65% - Mixando Voz + Música (ducking dinâmico + drop sincronizado) + SFX...", flush=True)
    vo_stereo = load_wav_stereo(os.path.join(AUDIO_DIR, "narration.wav"), sr=SR)
    sfx_stereo = load_wav_stereo(sfx_path, sr=SR)

    # Align music vol-12 so its full beat drop (at ~16.0s in original file) lands right at cues["t_revelo_intro"] (~18.5s)
    # In vol-12, 0..16s is light plucky groove, 16.0s is full beat drop.
    # If we start music from 0.0s, at t=16.0s it builds right into t_turn (16.59s) and drops cleanly!
    # Wait: let's measure exact offset: if t_bagunca is ~17.5s, delaying or starting at 0.0s puts the 16s drop right on "Foi pra acabar com essa bagunça"!
    music = load_wav_stereo(MUSIC_SRC, sr=SR, start=0.0, dur=dur + 2.0)

    def fit(arr, n):
        if len(arr) >= n:
            return arr[:n].copy()
        out = np.zeros((n, 2), dtype=np.float32)
        out[:len(arr)] = arr
        return out

    vo = fit(vo_stereo, n_samples)
    sfx = fit(sfx_stereo, n_samples)
    mus = fit(music, n_samples)

    # Smooth voice activity envelope for natural sidechain music ducking
    vo_mono = np.abs(vo.mean(axis=1))
    win = int(SR * 0.14)
    kernel = np.ones(win, dtype=np.float32) / win
    env = np.convolve(vo_mono, kernel, mode="same")
    env_norm = np.clip(env / (np.percentile(env, 95) + 1e-6), 0.0, 1.0)
    # Smooth envelope with lowpass
    b, a = signal.butter(2, 4.0 / (SR / 2))
    env_smooth = np.clip(signal.filtfilt(b, a, env_norm), 0.0, 1.0)

    # Music automation curve: gentle during problem setup, rises slightly at solution drop, fades smoothly at end
    t_arr = np.arange(n_samples, dtype=np.float32) / SR
    base_gain = np.where(t_arr < cues["t_turn"] - 0.35, 0.22, 0.28)
    # Brief breath dip right before drop
    dip_mask = (t_arr >= cues["t_turn"] - 0.38) & (t_arr < cues["t_turn"] - 0.02)
    base_gain = np.where(dip_mask, 0.11, base_gain)
    # Smooth gain transitions
    b2, a2 = signal.butter(2, 5.0 / (SR / 2))
    base_gain = np.clip(signal.filtfilt(b2, a2, base_gain), 0.08, 0.32)

    # Fade in (0.6s) and fade out (1.4s)
    fade_in = np.clip(t_arr / 0.6, 0.0, 1.0)
    fade_out = np.clip((dur - t_arr) / 1.4, 0.0, 1.0)
    # Sidechain ducking: reduce music by ~42% while Marina speaks
    duck = 1.0 - 0.42 * env_smooth
    mus_gain = (base_gain * fade_in * fade_out * duck)[:, None]

    # High-pass music slightly so low end stays super clean on phone speakers
    mus_clean = np.stack([SP.hp(mus[:, c], 45) for c in (0, 1)], axis=1)

    mix = vo * 0.96 + mus_clean * mus_gain + sfx * 0.68
    # Gentle soft limiter
    peak = np.abs(mix).max() + 1e-9
    if peak > 0.92:
        mix = mix / peak * 0.92

    raw_master = os.path.join(AUDIO_DIR, "master_raw.wav")
    with wave.open(raw_master, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(mix, -1, 1) * 32767).astype(np.int16).tobytes())

    # Final broadcast loudness master (-14 LUFS, -1.5 dBTP)
    master_wav = os.path.join(AUDIO_DIR, "master_mix.wav")
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-i", raw_master,
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=9",
        "-ar", "48000", "-ac", "2", master_wav
    ], check=True)

    # Measure final loudness
    res = subprocess.run([
        "ffmpeg", "-i", master_wav,
        "-af", "ebur128=peak=true", "-f", "null", "-"
    ], capture_output=True, text=True)
    for line in res.stderr.splitlines():
        if any(k in line for k in ["I:", "Peak:", "LRA:"]):
            print("  Master:", line.strip(), flush=True)

    print(f"[██████████] 100% - Master de áudio finalizado: {master_wav}", flush=True)


if __name__ == "__main__":
    main()
