import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const asset = name => fs.readFile(path.join(root, 'assets', name), 'utf8');
const sandbox = { window: {} }; vm.createContext(sandbox);
for (const name of ['validate', 'layout']) vm.runInContext(await asset('js/' + name + '.js'), sandbox);
export const model = sandbox.window.CoverMaker;
export const limits = { fileBytes: 8 * 1024 * 1024, totalBytes: 32 * 1024 * 1024, pixels: 8_000_000, totalPixels: 24_000_000, renderMs: 20_000 };
export function imageSize(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { type: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes[0] === 255 && bytes[1] === 216) {
    let i = 2;
    while (i + 8 < bytes.length) {
      if (bytes[i++] !== 255) break;
      let marker = bytes[i++]; while (marker === 255) marker = bytes[i++];
      if (marker === 217 || marker === 218) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      const length = bytes.readUInt16BE(i);
      if (length < 2 || i + length > bytes.length) break;
      if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)) return { type: 'image/jpeg', height: bytes.readUInt16BE(i + 3), width: bytes.readUInt16BE(i + 5) };
      i += length;
    }
  }
  throw new Error('Use an actual PNG or JPEG image; this file has an invalid image header');
}
export function checkImage(bytes, label = 'Image') {
  if (bytes.length > limits.fileBytes) throw new Error(label + ': maximum file size is 8 MiB');
  const info = imageSize(bytes);
  if (!info.width || !info.height || info.width * info.height > limits.pixels) throw new Error(label + ': maximum image size is 8 million pixels');
  return info;
}
export function normalize(input, local = false) {
  const data = JSON.parse(JSON.stringify(model.validate.validate(input).data));
  if (local) {
    let bytes = 0, pixels = 0;
    const images = data.screens.map(s => s.src).concat(data.project.logo ? [data.project.logo] : []);
    if (data.badges.length || data.meta) throw new Error('Badges and metadata are available through cover.json only');
    for (const [i, src] of images.entries()) {
      const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
      if (!match) throw new Error('Upload PNG/JPEG files using the file picker');
      const buffer = Buffer.from(match[2], 'base64'); const info = checkImage(buffer, 'Image ' + (i + 1));
      if (info.type !== match[1]) throw new Error('Image content does not match its type');
      if (i >= data.screens.length && info.type !== 'image/png') throw new Error('Logo must be PNG');
      bytes += buffer.length; pixels += info.width * info.height;
    }
    if (bytes > limits.totalBytes || pixels > limits.totalPixels) throw new Error('Combined images exceed 32 MiB or 24 million pixels');
    if (data.palette.mode === 'manual') for (const key of ['base','accent','ink','surfaceA','surfaceB']) if (!/^#[0-9a-f]{6}$/i.test(data.palette[key])) throw new Error(key + ': use exact HEX #RRGGBB');
    data.output = { dir: 'cover-output', scale: 2 };
    if (data.project.name.length > 200) throw new Error('Title must be at most 200 characters');
  }
  return data;
}
const styles = await asset('fonts.css') + '\n' + await asset('cover.css');
const scripts = (await Promise.all(['palette','validate','layout','decor','render'].map(n => asset('js/' + n + '.js')))).join('\n');
const notices = (await fs.readFile(path.join(root, 'LICENSE'), 'utf8') + '\n' + await asset('fonts/OFL.txt')).replace(/-->/g, '-- >');
const json = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
export function documentFor(data, layout, scale = 1) {
  return '<!doctype html><!--\n' + notices + '\n--><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;unsafe-inline&#39;; style-src &#39;unsafe-inline&#39;; img-src data:; font-src data:"><title>Project cover</title><style>' + styles + '</style></head><body><div id="stage"></div><script>window.COVER_DATA=' + json(data) + ';window.COVER_LAYOUT=' + json(layout) + ';window.COVER_SCALE=' + json(scale) + ';</script><script>' + scripts + '</script></body></html>';
}
export async function launchBrowser() {
  if (process.env.COVER_BROWSER === 'none') throw new Error('No Chromium browser configured');
  const candidates = [process.env.COVER_BROWSER, ...(process.platform === 'win32' ? [process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe', process.env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe'] : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'] : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'])];
  for (const executablePath of candidates.filter(Boolean)) {
    try { await fs.access(executablePath); } catch { continue; }
    return chromium.launch({ executablePath, headless: true, args: ['--do-not-de-elevate'], timeout: limits.renderMs });
  }
  throw new Error('Chromium not found. Install Chrome/Edge/Chromium, or set COVER_BROWSER to its executable path');
}
export async function render(browser, data, layout, scale = 2, png = true) {
  const context = await browser.newContext({ viewport: { width: 1600 * scale, height: 900 * scale }, deviceScaleFactor: 1, offline: true });
  const page = await context.newPage();
  const timer = setTimeout(() => context.close().catch(() => {}), limits.renderMs);
  try {
    await page.setContent(documentFor(data, layout, scale), { timeout: limits.renderMs });
    await page.waitForFunction(() => document.documentElement.dataset.ready, null, { timeout: limits.renderMs });
    const state = await page.evaluate(() => ({ ready: document.documentElement.dataset.ready, error: document.documentElement.dataset.error }));
    if (state.ready !== '1') throw new Error(state.error || 'Render did not finish');
    const details = await page.evaluate(() => {
      const maker = window.CoverMaker; const warnings = maker.validate.validate(window.COVER_DATA).warnings;
      document.querySelectorAll('.phone img').forEach(i => { const warning = maker.render.checkScreenQuality(i.naturalWidth, i.naturalHeight); if (warning) warnings.push(warning); });
      const name = document.querySelector('.copy__name'), tag = document.querySelector('.copy__tagline');
      if (name.scrollWidth > name.clientWidth || tag.scrollHeight > tag.clientHeight) warnings.push('Text may be clipped; shorten the title or tagline');
      warnings.push('Phones may overlap or crop at the canvas edge by layout design; inspect the preview');
      const canvas = document.querySelector('.canvas'); const p = maker.render.lastPalette;
      const probe = document.createElement('canvas'); probe.width = probe.height = 1; const ctx = probe.getContext('2d');
      const luminance = color => { ctx.fillStyle = color; ctx.fillRect(0,0,1,1); const rgb = ctx.getImageData(0,0,1,1).data; return [...rgb].slice(0,3).reduce((sum, v, i) => { v /= 255; return sum + (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) * [.2126,.7152,.0722][i]; },0); };
      for (const text of ['--base','--ink']) for (const surface of ['--surface-a','--surface-b']) { const a=luminance(p.css[text]), b=luminance(p.css[surface]); if ((Math.max(a,b)+.05)/(Math.min(a,b)+.05)<4.5) warnings.push('Low contrast: ' + text + ' against ' + surface); }
      return { warnings: [...new Set(warnings)], palette: p, images: [...document.images].map(i => ({ width:i.naturalWidth,height:i.naturalHeight,complete:i.complete })), fonts:document.fonts.status };
    });
    const buffer = png ? await page.screenshot({ type: 'png', timeout: limits.renderMs }) : null;
    return { buffer, ...details };
  } catch (error) { throw new Error('Cover could not render within 20 seconds. Check the images and retry. ' + error.message); }
  finally { clearTimeout(timer); await context.close(); }
}
export async function atomicWrite(filename, content) {
  const temp = filename + '.' + process.pid + '.tmp';
  try { await fs.writeFile(temp, content); await fs.rename(temp, filename); }
  finally { await fs.rm(temp, { force:true }); }
}
export async function inlineFiles(input, directory) {
  const data = normalize(input);
  const refs = data.screens.concat(data.badges);
  if (data.project.logo) refs.push({ get src() { return data.project.logo; }, set src(value) { data.project.logo=value; } });
  for (const ref of refs) {
    const filename = path.resolve(directory, ref.src);
    const bytes = await fs.readFile(filename).catch(() => { throw new Error('Image not found or unreadable: ' + ref.src); });
    const ext = path.extname(filename).toLowerCase();
    const mime = { '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml' }[ext];
    if (!mime) throw new Error('Unsupported image type: ' + ref.src);
    if (mime === 'image/png' || mime === 'image/jpeg') checkImage(bytes, ref.src);
    if (mime === 'image/webp' && !(bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP')) throw new Error('Invalid WebP: ' + ref.src);
    if (mime === 'image/svg+xml' && !/<svg[\s>]/i.test(bytes.toString('utf8'))) throw new Error('Invalid SVG: ' + ref.src);
    ref.src = 'data:' + mime + ';base64,' + bytes.toString('base64');
  }
  return data;
}
