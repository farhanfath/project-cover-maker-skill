import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, normalize, model, documentFor, launchBrowser, render, limits } from './core.mjs';
export async function startEditor(port = 0) {
  let browser, busy = false;
  const files = { '/':'editor/index.html', '/editor.js':'editor/editor.js', '/editor.css':'editor/editor.css', '/validate.js':'assets/js/validate.js', '/layout.js':'assets/js/layout.js' };
  const server = http.createServer(async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; font-src data:; frame-src 'self' about:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      const origin = 'http://127.0.0.1:' + server.address().port;
      if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) throw new Error('Only the local editor origin is allowed');
      if (req.method === 'GET' && files[req.url]) {
        const filename=files[req.url]; res.setHeader('Content-Type', filename.endsWith('.html')?'text/html; charset=utf-8':filename.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8');
        return res.end(await fs.readFile(path.join(root,filename)));
      }
      if (req.method !== 'POST' || !['/api/preview','/api/export'].includes(req.url)) { res.statusCode=404; return res.end('Not found'); }
      if (req.headers['content-type'] !== 'application/json' || req.headers.origin !== origin) throw new Error('Use the local editor with an application/json request');
      if (busy) { res.statusCode=429; return res.end(JSON.stringify({error:'Another render is finishing. Retry shortly.'})); }
      let size=0, chunks=[];
      for await (const chunk of req) { size+=chunk.length; if (size>Math.ceil(limits.totalBytes*4/3)+100_000) throw new Error('Upload exceeds 32 MiB of image data'); chunks.push(chunk); }
      const data=normalize(JSON.parse(Buffer.concat(chunks).toString('utf8')),true);
      const layout=data.layout === 'auto'? model.layout.autoLayout(data):data.layout;
      busy=true;
      try {
        browser ||= await launchBrowser();
        const result=await render(browser,data,layout,req.url==='/api/export'?2:1,req.url==='/api/export');
        if (req.url==='/api/export') { res.setHeader('Content-Type','image/png'); res.setHeader('Content-Disposition','attachment; filename="project-cover.png"'); return res.end(result.buffer); }
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify({html:documentFor(data,layout,1),layout,warnings:result.warnings,palette:result.palette}));
      } finally { busy=false; }
    } catch (error) { if (!res.headersSent) { res.statusCode=400;res.setHeader('Content-Type','application/json'); } res.end(JSON.stringify({error:error.message})); }
  });
  server.requestTimeout=30_000; server.headersTimeout=10_000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return { server, url:'http://127.0.0.1:'+server.address().port, close:async()=>{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));} };
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const editor=await startEditor(); console.log('Project Cover Maker: '+editor.url+' (Ctrl+C to stop)');
  process.on('SIGINT',async()=>{await editor.close();process.exit(0);});
}
