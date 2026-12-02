import asyncio
import json
import os
import subprocess
import sys
import time
import numpy as np
import wave
import edge_tts

asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

ROOT = r"c:\Users\user\Documents\sistemas\fotogem\video-revelo"
AUDIO_DIR = os.path.join(ROOT, "audio")
WORK_DIR = os.path.join(ROOT, "work")
os.makedirs(AUDIO_DIR, exist_ok=True)
os.makedirs(WORK_DIR, exist_ok=True)

VOICE = "pt-BR-ThalitaMultilingualNeural"
RATE = "+7%"

BLOCKS = [
    ("b1_intro", "Essa é a Marina. Ela vive de fotografia e ensaios, mas ainda organiza tudo entre pastas no Drive, mensagens no WhatsApp, planilhas e cobranças soltas.", 0.30),
    ("b2_pain", "E quanto mais a agenda enche, mais fácil é esquecer um sinal, perder a escolha das fotos ou simplesmente travar na edição.", 0.42),
    ("b3_turn", "Foi pra acabar com essa bagunça que existe o Revélo.", 0.22),
    ("b4_orbit", "Orçamentos, contratos, galerias, fotos extras, agenda e financeiro.", 0.22),
    ("b5_mobile", "Tudo organizado em um só lugar, direto pelo celular.", 0.22),
    ("b6_tour", "Crie orçamentos, envie contratos pra assinatura, entregue galerias lindas, venda fotos extras no Pics automático e veja exatamente o que precisa acontecer em cada dia.", 0.30),
    ("b7_close", "Chega de improviso: mais controle para o seu estúdio crescer.", 0.34),
    ("b8_outro", "Conheça o Revélo. Do orçamento à foto entregue, tudo em um só lugar.", 1.25),
]


async def synth_block(name, text, out_mp3):
    if os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 2000:
        print(f"  cached: {name} ({os.path.getsize(out_mp3)} B)", flush=True)
        return
    for attempt in range(15):
        try:
            comm = edge_tts.Communicate(text, VOICE, rate=RATE)
            await comm.save(out_mp3)
            if os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 2000:
                return
        except Exception as e:
            wait_s = min(4.0, 1.0 + attempt * 0.4)
            print(f"  retry {attempt+1} for {name}: {type(e).__name__} (wait {wait_s:.1f}s)", flush=True)
            await asyncio.sleep(wait_s)
    raise RuntimeError(f"Failed to synthesize {name}")


def mp3_to_pcm_trimmed(mp3_path, sr=48000):
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", mp3_path,
        "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"
    ])
    x = np.frombuffer(raw, dtype=np.float32).copy()
    # Trim leading/trailing silence (< -42 dB)
    thr = 10 ** (-42 / 20.0)
    nz = np.where(np.abs(x) > thr)[0]
    if len(nz) > 0:
        pad = int(0.03 * sr)
        i0 = max(0, nz[0] - pad)
        i1 = min(len(x), nz[-1] + pad)
        x = x[i0:i1]
    return x


async def main():
    sr = 48000
    lead_in = 0.25
    chunks = [np.zeros(int(lead_in * sr), dtype=np.float32)]
    block_meta = []
    cur_t = lead_in

    total = len(BLOCKS)
    for idx, (name, text, pause_after) in enumerate(BLOCKS, 1):
        pct = int(idx / total * 50)
        bar = "█" * (pct // 10) + "░" * (10 - pct // 10)
        print(f"[{bar}] {pct}% ({idx}/{total}) - Gerando bloco de voz: {name}", flush=True)
        mp3_path = os.path.join(WORK_DIR, f"{name}.mp3")
        await synth_block(name, text, mp3_path)
        x = mp3_to_pcm_trimmed(mp3_path, sr)
        dur = len(x) / sr
        block_meta.append({
            "name": name,
            "text": text,
            "start": round(cur_t, 3),
            "end": round(cur_t + dur, 3),
            "dur": round(dur, 3),
            "pause_after": pause_after,
        })
        chunks.append(x)
        chunks.append(np.zeros(int(pause_after * sr), dtype=np.float32))
        cur_t += dur + pause_after

    full = np.concatenate(chunks)
    # Normalize peak slightly before loudness mastering
    peak = np.abs(full).max() + 1e-9
    full = full / peak * 0.88

    wav_path = os.path.join(AUDIO_DIR, "narration_raw.wav")
    with wave.open(wav_path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((np.clip(full, -1, 1) * 32767).astype(np.int16).tobytes())

    # Clean & loudness normalize voice track
    clean_wav = os.path.join(AUDIO_DIR, "narration.wav")
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-i", wav_path,
        "-af", "highpass=f=85,acompressor=threshold=-18dB:ratio=2.5:attack=8:release=120,loudnorm=I=-15:TP=-1.5:LRA=9",
        "-ar", "48000", "-ac", "1", clean_wav
    ], check=True)

    print(f"[██████░░░░] 60% - Transcrevendo tempos por palavra (faster-whisper)...", flush=True)
    raw16 = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", clean_wav,
        "-ac", "1", "-ar", "16000", "-f", "f32le", "-"
    ])
    audio_16k = np.frombuffer(raw16, dtype=np.float32).copy()
    from faster_whisper import WhisperModel
    model = WhisperModel("base", device="cpu", compute_type="int8")
    segments, _ = model.transcribe(audio_16k, language="pt", word_timestamps=True)
    words = []
    for seg in segments:
        if seg.words:
            for wd in seg.words:
                words.append({
                    "word": wd.word.strip(),
                    "start": round(float(wd.start), 3),
                    "end": round(float(wd.end), 3),
                })

    total_dur = round(len(full) / sr, 3)
    out_json = {
        "voice": VOICE,
        "rate": RATE,
        "duration": total_dur,
        "blocks": block_meta,
        "words": words,
    }
    json_path = os.path.join(AUDIO_DIR, "words.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(out_json, f, ensure_ascii=False, indent=2)

    print(f"[██████████] 100% - Narração pronta! Duração total: {total_dur:.2f}s ({len(words)} palavras)", flush=True)
    print("\n=== TIMELINE DOS BLOCOS ===", flush=True)
    for b in block_meta:
        print(f"  {b['start']:5.2f}s -> {b['end']:5.2f}s  [{b['name']:10s}]  {b['text']}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
