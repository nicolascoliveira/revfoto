import asyncio
import io
import os
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright

ROOT = r"c:\Users\user\Documents\sistemas\fotogem\video-revelo"
COMP = "file:///" + os.path.join(ROOT, "comp.html").replace("\\", "/")
OUT_GRID = os.path.join(ROOT, "work", "preview_stills.jpg")
OUT_INDIV = os.path.join(ROOT, "work", "stills")
os.makedirs(OUT_INDIV, exist_ok=True)

TIMES = [
    (1.25, "01 Marina"),
    (3.10, "02 Fotografia"),
    (4.65, "03 Tudo em"),
    (8.95, "04 Caos"),
    (10.85, "05 Agenda"),
    (15.60, "06 Sobrecarga"),
    (17.95, "07 Bagunca"),
    (20.24, "08 Orbit Contratos"),
    (22.16, "09 Orbit Extras"),
    (25.60, "10 Um So Lugar"),
    (27.20, "11 Celular"),
    (30.18, "12 Orc+Contrato"),
    (31.70, "13 Galeria"),
    (33.35, "14 Pix Auto"),
    (36.75, "15 Cada Dia"),
    (40.10, "16 Estudio Crescer"),
    (44.50, "17 Outro Revelo"),
]


async def main():
    imgs = []
    async with async_playwright() as p:
        br = await p.chromium.launch()
        ctx = await br.new_context(viewport={"width": 1080, "height": 1920}, device_scale_factor=1)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        await pg.goto(COMP)
        await pg.evaluate("window.__ready")

        for idx, (t, label) in enumerate(TIMES, 1):
            await pg.evaluate(f"window.__seek({t})")
            raw = await pg.screenshot(type="png")
            im = Image.open(io.BytesIO(raw)).convert("RGB")
            im.save(os.path.join(OUT_INDIV, f"{idx:02d}_{label.replace(' ', '_')}.jpg"), quality=90)
            thumb = im.resize((270, 480), Image.Resampling.LANCZOS)
            draw = ImageDraw.Draw(thumb)
            draw.rectangle([0, 0, 270, 34], fill=(13, 42, 36))
            draw.text((10, 8), f"{t:05.2f}s · {label}", fill=(149, 234, 99))
            imgs.append(thumb)
        await br.close()
        if errs:
            print("PAGE ERRORS:", errs)

    cols = 6
    rows = (len(imgs) + cols - 1) // cols
    grid = Image.new("RGB", (cols * 270, rows * 480), (15, 20, 18))
    for i, im in enumerate(imgs):
        r, c = divmod(i, cols)
        grid.paste(im, (c * 270, r * 480))
    grid.save(OUT_GRID, quality=92)
    print("Wrote:", OUT_GRID, f"({grid.size})")


if __name__ == "__main__":
    asyncio.run(main())
