import fs from 'node:fs/promises';
import path from 'node:path';
import { normalize, inlineFiles, model, documentFor, launchBrowser, render, atomicWrite } from './core.mjs';
let browser;
try {
  const config = path.resolve(process.argv[2] || 'cover.json');
  const input = JSON.parse((await fs.readFile(config,'utf8')).replace(/^\uFEFF/,''));
  const data = await inlineFiles(input, path.dirname(config));
  const output = path.resolve(path.dirname(config), data.output.dir);
  const layouts = model.layout.renderSet(data);
  await fs.mkdir(output,{recursive:true});
  try { browser = await launchBrowser(); }
  catch (error) { console.warn('warn: ' + error.message); }
  for (const layout of layouts) {
    const html = path.join(output,'render-' + layout + '.html');
    if (browser) {
      const result = await render(browser,data,layout,data.output.scale);
      for (const warning of result.warnings) console.warn('WARN ' + warning);
      await atomicWrite(html,documentFor(data,layout,data.output.scale));
      const png = path.join(output,layout+'.png'); await atomicWrite(png,result.buffer); console.log('png:  ' + png);
    } else await atomicWrite(html,documentFor(data,layout,data.output.scale));
    console.log('html: ' + html);
  }
  if (!browser) { console.warn('warn: Open the self-contained HTML pages in a browser and screenshot manually. Existing PNGs were preserved.'); process.exitCode = 2; }
} catch (error) { console.error('error: ' + error.message); process.exitCode=1; }
finally { await browser?.close(); }
