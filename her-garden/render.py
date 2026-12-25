import sys, os, time, subprocess, shutil
from playwright.sync_api import sync_playwright
import imageio_ffmpeg
FPS, DUR = 30, 20
# start the site first (npm run dev), then: python render.py
# needs: pip install playwright imageio-ffmpeg && playwright install chromium
PORT = os.environ.get('PORT', '5173')
JOBS = [(f'http://localhost:{PORT}/?reel&code&render&q=high', 'her_garden_reel.mp4')]
ff = imageio_ffmpeg.get_ffmpeg_exe()
for url, name in JOBS:
    HERE = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(HERE, 'frames'); os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--ignore-gpu-blocklist', '--enable-gpu'])   # on a laptop without a GPU add: '--use-angle=swiftshader', '--enable-unsafe-swiftshader'
        pg = b.new_page(viewport={'width': 720, 'height': 1280}, device_scale_factor=1.5)
        pg.goto(url, wait_until='networkidle', timeout=180000)
        pg.wait_for_function('window.reelReady === true && window.__heartsReady === true', timeout=180000)
        pg.evaluate('document.fonts.ready'); pg.evaluate('window.setTime(0)'); pg.wait_for_timeout(2000)
        t0 = time.time()
        for i in range(FPS * DUR):
            f = f'{out}/f{i:04d}.jpg'
            if os.path.exists(f): continue
            pg.evaluate(f'window.setTime({i / FPS})')
            pg.screenshot(path=f, type='jpeg', quality=92)
            if i % 30 == 0: print(name, i, f'{time.time() - t0:.0f}s', flush=True)
        b.close()
    subprocess.run([ff, '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', f'{out}/f%04d.jpg', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '16M', '-bufsize', '32M', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', os.path.join(HERE, name)], check=True)
    print('DONE', name, flush=True)
