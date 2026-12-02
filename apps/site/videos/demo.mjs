// What the recorded videos share: the overlay drawn into the page (cursor, click ripple, caption, title card), the
// scripted cursor that moves and clicks (Scene), and the encoder that turns Chrome's screencast frames into an MP4.
// Used by record.mjs (the role videos) and fixed.mjs (the Praxisbeispiel "Pauschale mit Akonto").
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import ffmpeg from '@ffmpeg-installer/ffmpeg';

export const W = 1440;
export const H = 900;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------
// Overlay drawn into the page: cursor, click ripple, caption and title card. Above everything,
// never clickable.
export function overlay() {
  const css = `
  #__demo, #__demo * { pointer-events: none !important; box-sizing: border-box; }
  #__demo { position: fixed; inset: 0; z-index: 2147483647; font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
  #__demo .cursor { position: absolute; left: 0; top: 0; width: 28px; height: 28px; transform: translate(720px, 450px);
    transition-property: transform, opacity; transition-timing-function: cubic-bezier(.4,.0,.2,1); filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
  #__demo .ripple { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
    background: rgba(26,86,219,.35); border: 2px solid rgba(26,86,219,.8); transform: scale(.2); opacity: 0; }
  #__demo .ripple.go { animation: __demo-ripple .55s ease-out; }
  @keyframes __demo-ripple { 0% { transform: scale(.2); opacity: 1; } 100% { transform: scale(1.4); opacity: 0; } }
  #__demo .caption { position: absolute; left: 50%; bottom: 40px; max-width: 980px; transform: translate(-50%, 12px);
    padding: 16px 26px; border-radius: 14px; background: rgba(15,23,42,.88); color: #fff; font-size: 24px; line-height: 1.35;
    font-weight: 500; letter-spacing: -.01em; text-align: center; box-shadow: 0 12px 40px rgba(0,0,0,.25);
    opacity: 0; transition: opacity .35s ease, transform .35s ease; }
  #__demo .caption.on { opacity: 1; transform: translate(-50%, 0); }
  #__demo .title { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; gap: 14px; color: #fff;
    /* Translucent: the app's first screen shows through behind the title. */
    background: radial-gradient(900px 500px at 80% 0%, rgba(255,255,255,.12), transparent 70%), linear-gradient(135deg, rgba(26,86,219,.72), rgba(15,63,168,.80));
    backdrop-filter: blur(3px); text-shadow: 0 2px 12px rgba(0,0,0,.25);
    opacity: 0; transition: opacity .6s ease; }
  #__demo .title.on { opacity: 1; }
  #__demo .title.on ~ .cursor { opacity: 0; }
  #__demo .title .brand { font-size: 26px; font-weight: 500; opacity: .85; letter-spacing: -.02em; }
  #__demo .title .brand b { font-weight: 750; }
  #__demo .title h1 { margin: 0; font-size: 76px; letter-spacing: -.035em; font-weight: 750; }
  #__demo .title p { margin: 0; font-size: 30px; opacity: .92; }`;
  const cursorSvg = `<svg viewBox="0 0 28 28" width="28" height="28"><path d="M5 3l17 9.5-7.4 1.8 4.3 8-3.2 1.7-4.3-8L6 21z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  const install = () => {
    if (document.getElementById('__demo')) return;
    const root = document.createElement('div');
    root.id = '__demo';
    root.innerHTML = `<style>${css}</style><div class="title"><div class="brand">a<b>pensum</b></div><h1></h1><p></p></div><div class="caption"></div><div class="ripple"></div><div class="cursor">${cursorSvg}</div>`;
    document.documentElement.appendChild(root);
    const s = window.__demoState;
    if (s) {
      root.querySelector('.cursor').style.transform = `translate(${s.x}px, ${s.y}px)`;
      if (s.caption) {
        root.querySelector('.caption').textContent = s.caption;
        root.querySelector('.caption').classList.add('on');
      }
    }
  };
  const q = (sel) => (install(), document.querySelector(`#__demo ${sel}`));
  window.__demoState = window.__demoState || { x: 720, y: 450, caption: '' };
  window.__demo = {
    move(x, y, ms) {
      const c = q('.cursor');
      c.style.transitionDuration = `${ms}ms`;
      c.style.transform = `translate(${x}px, ${y}px)`;
      Object.assign(window.__demoState, { x, y });
    },
    pulse() {
      const r = q('.ripple');
      const { x, y } = window.__demoState;
      r.style.left = `${x + 6}px`;
      r.style.top = `${y + 4}px`;
      r.classList.remove('go');
      void r.offsetWidth;
      r.classList.add('go');
    },
    caption(text) {
      const c = q('.caption');
      window.__demoState.caption = text;
      if (!text) return c.classList.remove('on');
      c.classList.remove('on');
      setTimeout(() => {
        c.textContent = text;
        c.classList.add('on');
      }, c.textContent ? 250 : 0);
    },
    title(h, p) {
      const t = q('.title');
      if (h === null) return t.classList.remove('on');
      t.querySelector('h1').textContent = h;
      t.querySelector('p').textContent = p;
      t.classList.add('on');
    },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
}

// ---------------------------------------------------------------------------------------------
export class Scene {
  constructor(page) {
    this.page = page;
    this.x = W / 2;
    this.y = H / 2;
  }
  wait(ms) {
    return sleep(ms);
  }
  async caption(text, hold = 0) {
    await this.page.evaluate((t) => window.__demo.caption(t), text);
    if (hold) await sleep(hold);
  }
  async title(h, p, hold = 2600) {
    await this.page.evaluate(([a, b]) => window.__demo.title(a, b), [h, p]);
    await sleep(hold);
    await this.page.evaluate(() => window.__demo.title(null));
    await sleep(700);
  }
  /** Glides the visible cursor (and the real mouse, for hover effects) to a point of the element. */
  async moveTo(locator, fx = 0.5, fy = 0.5) {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    if (!b) throw new Error(`not visible: ${locator}`);
    const x = Math.round(b.x + b.width * fx);
    const y = Math.round(b.y + b.height * fy);
    const dist = Math.hypot(x - this.x, y - this.y);
    const ms = Math.round(Math.min(1000, Math.max(350, dist * 0.9)));
    await this.page.evaluate(([a, c, d]) => window.__demo.move(a, c, d), [x, y, ms]);
    await this.page.mouse.move(x, y, { steps: 8 });
    await sleep(ms + 120);
    this.x = x;
    this.y = y;
  }
  /** `fx` = where across the element to click (0..1), e.g. 0.1 for a date field's day section. */
  async click(locator, pause = 700, fx = 0.5) {
    await this.moveTo(locator, fx);
    await this.page.evaluate(() => window.__demo.pulse());
    await sleep(140);
    if (fx === 0.5) await locator.click();
    else {
      const b = await locator.boundingBox();
      await locator.click({ position: { x: Math.max(4, b.width * fx), y: b.height / 2 } });
    }
    await sleep(pause);
  }
  async type(locator, text, pause = 400) {
    await this.click(locator, 200);
    await locator.pressSequentially(text, { delay: 55 });
    await sleep(pause);
  }
  /** MUI select: open it, then click the option. */
  async choose(combo, option) {
    await this.click(combo, 500);
    const name = option instanceof RegExp ? option : new RegExp(`^${option.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(\\s|$)`);
    await this.click(this.page.getByRole('option', { name }).first(), 600);
  }
  /** A navbar entry (a button; the group headings have the same words but are not clickable). */
  async nav(label) {
    const name = new RegExp(`^${label}(\\s*\\d+)?$`);
    await this.click(this.page.locator('.MuiDrawer-root').getByRole('button', { name }).first(), 1200);
  }
}

/**
 * Frames ({ data: base64 jpeg, t: seconds }) to `<file>.mp4` (H.264, 30 fps) and a poster `<file>.jpg` taken at
 * `posterAt` seconds; `work` is a scratch folder.
 */
export function encode(frames, endTime, file, work, posterAt = 1.6) {
  const dir = join(work, '.frames');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let list = '';
  frames.forEach((f, i) => {
    const name = `f${String(i).padStart(5, '0')}.jpg`;
    writeFileSync(join(dir, name), Buffer.from(f.data, 'base64'));
    const next = i + 1 < frames.length ? frames[i + 1].t : endTime;
    list += `file '${name}'\nduration ${Math.max(0.001, next - f.t).toFixed(3)}\n`;
  });
  list += `file 'f${String(frames.length - 1).padStart(5, '0')}.jpg'\n`;
  writeFileSync(join(dir, 'list.txt'), list);
  const run = (args) => {
    const r = spawnSync(ffmpeg.path, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`ffmpeg failed for ${file}`);
  };
  run(['-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-vf', `fps=30,scale=${W}:${H}:flags=lanczos,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-tune', 'stillimage', '-movflags', '+faststart', '-an', `${file}.mp4`]);
  run(['-ss', String(posterAt), '-i', `${file}.mp4`, '-frames:v', '1', '-vf', 'scale=1440:-2', '-q:v', '3', `${file}.jpg`]);
  rmSync(dir, { recursive: true, force: true });
}
