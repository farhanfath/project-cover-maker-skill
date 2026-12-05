import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { model, normalize, imageSize, checkImage, documentFor, inlineFiles, launchBrowser, render } from '../skills/project-cover-maker/scripts/core.mjs';
import { startEditor } from '../skills/project-cover-maker/scripts/editor.mjs';
const good=()=>({project:{name:'Field Notes',tagline:'Keep your next adventure close'},screens:[{src:'home.png',role:'hero'},{src:'chat.png',role:'support'},{src:'detail.png',role:'support'}],palette:{mode:'auto'},layout:'auto'});
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'cover editor é '));
const output=path.resolve('test-results');await fs.mkdir(output,{recursive:true});
let browser;
test.after(async()=>{await browser?.close();await fs.rm(tmp,{recursive:true,force:true});});
test('normalized scales, explicit eligibility, JSON data encoding',()=>{
  assert.equal(normalize(good()).output.scale,2);
  assert.equal(normalize({...good(),output:{scale:'1'}}).output.scale,1);
  assert.throws(()=>normalize({...good(),output:{scale:3}}),/scale/);
  assert.throws(()=>normalize({...good(),layout:'scatter'}),/at least 5/);
  const d=good();d.project.name='</script><img src=x onerror=alert(1)>';const html=documentFor(normalize(d),'split-right');
  assert.ok(html.includes('\\u003c/script>'));assert.ok(!html.includes('<img src=x'));
  const b=Buffer.alloc(24);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(9000,16);b.writeUInt32BE(9000,20);
  assert.throws(()=>checkImage(b),/pixels/);assert.throws(()=>checkImage(Buffer.alloc(8*1024*1024+1)),/8 MiB/);assert.throws(()=>imageSize(Buffer.from('fake.png')),/header/);
});
async function fixtures(){
  browser ||= await launchBrowser();const page=await browser.newPage();
  const images=await page.evaluate(()=>Array.from({length:6},(_,i)=>{
    const c=document.createElement('canvas');c.width=1080;c.height=2340;const x=c.getContext('2d');x.fillStyle=['#126e59','#2155b0','#a8395a'][i%3];x.fillRect(0,0,c.width,c.height);x.fillStyle='#fff';x.font='bold 68px sans-serif';x.fillText('FIELD / '+(i+1),70,180);for(let j=0;j<7;j++){x.fillStyle=j%2?'#e2f5ed':'#fff';x.fillRect(60,300+j*255,960,210);x.fillStyle='#152b26';x.font='40px sans-serif';x.fillText('Explore the outdoors '+(j+1),95,420+j*255);}return c.toDataURL();}));
  const jpeg=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=1300;const x=c.getContext('2d');x.fillStyle='#42a174';x.fillRect(0,0,600,1300);return c.toDataURL('image/jpeg');});await fs.writeFile(path.join(tmp,'actual JPEG.jpg'),Buffer.from(jpeg.split(',')[1],'base64'));assert.equal(checkImage(Buffer.from(jpeg.split(',')[1],'base64')).type,'image/jpeg');
  await page.close();const files=[];for(let i=0;i<images.length;i++){const file=path.join(tmp,'screen '+i+' é.png');await fs.writeFile(file,Buffer.from(images[i].split(',')[1],'base64'));files.push(file);}return {files,images};
}
test('browser unit suite and legacy Auto/Manual render; readiness and offline pixels',async()=>{
  const {images}=await fixtures();const context=await browser.newContext();const page=await context.newPage();
  await page.goto(new URL('./test.html',import.meta.url).href);await page.waitForFunction(()=>document.getElementById('out').textContent.includes('TOTAL'));
  const units=await page.locator('#out').textContent();await fs.writeFile(path.join(output,'browser-unit.txt'),units);assert.ok(!units.includes('FAIL ::'),units);
  const old=await inlineFiles(JSON.parse(await fs.readFile('tests/fixture/cover.json','utf8')),path.resolve('tests/fixture'));
  const result=await render(browser,old,model.layout.autoLayout(old));assert.equal(result.buffer.readUInt32BE(16),3200);assert.equal(result.buffer.readUInt32BE(20),1800);assert.equal(result.fonts,'loaded');assert.ok(result.images.every(i=>i.complete));
  const manual={...old,palette:{mode:'manual',base:'navy',accent:'#f60',ink:'rgb(20, 30, 40)',surfaceA:'white',surfaceB:'oklch(.95 .02 200)'}};
  await render(browser,manual,'centered',1,false);
  await assert.rejects(render(browser,{...manual,palette:{...manual.palette,base:'nonsense'}},'centered',1,false),/valid CSS color/);
  await assert.rejects(render(browser,{...old,screens:[old.screens[0],{src:'data:image/png;base64,broken',role:'support'}]},'duo',1,false),/image.*decode/);
  const d=normalize({...good(),screens:images.map((src,i)=>({src,role:i?'support':'hero'})),layout:'scatter'},true);
  const first=await render(browser,d,'scatter');const second=await render(browser,d,'scatter');assert.deepEqual(first.buffer,second.buffer);await fs.writeFile(path.join(output,'six-screen.png'),first.buffer);
  await context.close();
});
function command(args){return new Promise(resolve=>{const child=spawn(args[0],args.slice(1),{stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);child.on('close',code=>resolve({code,log}));child.on('error',error=>resolve({code:-1,log:error.message}));});}
test('both wrappers: spaces, Unicode, defaults, scale, failures preserve PNG, missing-browser HTML',async()=>{
  const {files}=await fixtures();const d={...good(),screens:files.slice(0,3).map((src,i)=>({src,role:i?'support':'hero'})),layout:'split-right',output:{dir:'result é',scale:2}};
  const config=path.join(tmp,'cover é.json');await fs.writeFile(config,JSON.stringify(d));
  const wrappers=process.platform==='win32'?[['powershell','-NoProfile','-ExecutionPolicy','Bypass','-File','skills/project-cover-maker/scripts/render.ps1'],['C:/Program Files/Git/bin/bash.exe','skills/project-cover-maker/scripts/render.sh']]:[['bash','skills/project-cover-maker/scripts/render.sh'],['pwsh','-NoProfile','-File','skills/project-cover-maker/scripts/render.ps1']];
  for(const wrapper of wrappers){let run=await command([...wrapper,config]);assert.equal(run.code,0,run.log);const filename=path.join(tmp,'result é','split-right.png');const before=await fs.readFile(filename);assert.equal(before.readUInt32BE(16),3200);assert.equal(before.readUInt32BE(20),1800);
    await fs.writeFile(config,JSON.stringify({...d,palette:{mode:'manual',base:'invalid',accent:'#123456',ink:'#123456',surfaceA:'#fff',surfaceB:'#fff'}}));run=await command([...wrapper,config]);assert.equal(run.code,1);assert.deepEqual(await fs.readFile(filename),before);
    await fs.writeFile(config,JSON.stringify({...d,output:{...d.output,scale:'1'}}));run=await command([...wrapper,config]);assert.equal(run.code,0,run.log);assert.equal((await fs.readFile(filename)).readUInt32BE(16),1600);
    await fs.writeFile(config,JSON.stringify(d));
  }
  const previous=process.env.COVER_BROWSER;process.env.COVER_BROWSER='none';const fallback=await command(['node','skills/project-cover-maker/scripts/render.mjs',config]);if(previous===undefined)delete process.env.COVER_BROWSER;else process.env.COVER_BROWSER=previous;assert.equal(fallback.code,2,fallback.log);assert.ok((await fs.readFile(path.join(tmp,'result é','render-split-right.html'),'utf8')).includes('data:image/png'));
});
test('local editor upload → hero/reorder → palette → revision PNG; invalid edits, offline, 390px',async()=>{
  const {files}=await fixtures();const editor=await startEditor();const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});const page=await context.newPage();
  const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(editor.url)&&!r.url().startsWith('data:')&&!r.url().startsWith('about:'))requests.push(r.url());});
  const send=async(route,data,origin=editor.url)=>fetch(editor.url+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)});
  try{
    await page.goto(editor.url);await page.locator('#screens').setInputFiles(files.slice(0,3));await page.locator('#download').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('download').disabled,{timeout:30000});
    await page.frameLocator('#preview').locator('html[data-ready="1"]').waitFor();assert.equal(await page.locator('#screen-list li').count(),3);
    await page.locator('#screens').setInputFiles(path.join(tmp,'actual JPEG.jpg'));await page.waitForFunction(()=>document.getElementById('screen-list').children.length===4&&!document.getElementById('download').disabled);await page.getByRole('button',{name:'Remove actual JPEG.jpg',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('download').disabled);
    await page.locator('input[aria-label="Use screen 1 é.png as hero"]').check();await page.waitForFunction(()=>!document.getElementById('download').disabled);await page.getByRole('button',{name:'Move screen 1 é.png earlier',exact:true}).focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>!document.getElementById('download').disabled);
    await page.locator('details').evaluate(el=>el.open=true);await page.getByRole('textbox',{name:'base HEX',exact:true}).fill('#zzzzzz');await page.waitForTimeout(400);assert.ok(await page.locator('#download').isDisabled());assert.equal(await page.getByRole('textbox',{name:'base HEX',exact:true}).getAttribute('aria-invalid'),'true');
    await page.getByRole('textbox',{name:'base HEX',exact:true}).fill('#244c39');await page.waitForFunction(()=>!document.getElementById('download').disabled);await page.getByRole('button',{name:'Reset to auto'}).click();await page.waitForFunction(()=>!document.getElementById('download').disabled);
    const before=await page.locator('#preview').getAttribute('srcdoc');await page.locator('#screens').setInputFiles({name:'fake.png',mimeType:'image/png',buffer:Buffer.from('not an image')});await page.waitForFunction(()=>document.getElementById('file-error').textContent.length>0);assert.equal(await page.locator('#screen-list li').count(),3);assert.equal(await page.locator('#preview').getAttribute('srcdoc'),before);
    let exportCount=0;page.on('request',r=>{if(r.url().endsWith('/api/export'))exportCount++;});
    const blocked=await page.evaluate(()=>{const input=document.getElementById('title');input.value='Field Notes';input.dispatchEvent(new Event('input',{bubbles:true}));const button=document.getElementById('download');button.click();return button.disabled;});assert.equal(blocked,true);assert.equal(exportCount,0);
    await page.waitForFunction(()=>!document.getElementById('download').disabled);assert.equal(await page.frameLocator('#preview').locator('h1').textContent(),'Field Notes');
    const stale=page.waitForRequest(r=>r.url().endsWith('/api/preview')&&JSON.parse(r.postData()).project.name==='Intermediate');await page.locator('#title').fill('Intermediate');await stale;await page.locator('#title').fill('Field Notes');assert.ok(await page.locator('#download').isDisabled());await page.waitForFunction(()=>!document.getElementById('download').disabled);assert.equal(await page.frameLocator('#preview').locator('h1').textContent(),'Field Notes');
    await page.route('**/api/export',route=>route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'Synthetic export failure'})}),{times:1});await page.locator('#download').click();await page.waitForFunction(()=>document.getElementById('export-status').textContent.includes('retry'));assert.ok(await page.locator('#download').isEnabled());
    const oldTitle=await page.locator('#title').inputValue();const exportRequest=page.waitForRequest(r=>r.url().endsWith('/api/export'));const downloadPromise=page.waitForEvent('download');await page.locator('#download').click();await page.locator('#title').fill('Next revision');const captured=JSON.parse((await exportRequest).postData());assert.equal(captured.project.name,oldTitle);const download=await downloadPromise;await download.saveAs(path.join(output,'revision-click.png'));const png=await fs.readFile(path.join(output,'revision-click.png'));assert.equal(png.readUInt32BE(16),3200);assert.equal(png.readUInt32BE(20),1800);const expected=await render(browser,normalize(captured,true),captured.layout==='auto'?model.layout.autoLayout(captured):captured.layout);assert.deepEqual(png,expected.buffer);await page.waitForFunction(()=>!document.getElementById('download').disabled);
    const textBefore=await page.locator('#preview').getAttribute('srcdoc');await page.locator('#title').fill('');await page.waitForTimeout(400);assert.ok(await page.locator('#download').isDisabled());assert.equal(await page.locator('#preview').getAttribute('srcdoc'),textBefore);await page.locator('#title').fill('Field Notes');await page.waitForFunction(()=>!document.getElementById('download').disabled);
    await page.waitForFunction(()=>document.getElementById('preview').srcdoc.includes('Field Notes')&&!document.getElementById('download').disabled);await page.locator('#logo').setInputFiles(files[0]);await page.waitForFunction(()=>!document.getElementById('remove-logo').hidden);await page.getByRole('button',{name:'Remove logo',exact:true}).click();await page.waitForFunction(()=>document.getElementById('preview-state').textContent.startsWith('Live preview')&&!document.getElementById('download').disabled);await page.locator('details').evaluate(el=>el.open=false);const evidenceDownload=page.waitForEvent('download');assert.equal(await page.frameLocator('#preview').locator('h1').textContent(),'Field Notes');await page.locator('#download').click();await (await evidenceDownload).saveAs(path.join(output,'editor-cover.png'));await page.waitForFunction(()=>!document.getElementById('download').disabled);await page.screenshot({path:path.join(output,'editor-desktop.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'editor-390.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    const bad=good();bad.screens[0].src='http://example.com/image.png';assert.equal((await send('/api/export',bad)).status,400);assert.equal((await send('/api/export',good(),'https://example.com')).status,400);
    await context.setOffline(true);await page.frameLocator('#preview').locator('html[data-ready="1"]').waitFor();await page.screenshot({path:path.join(output,'editor-offline.png')});
  }finally{await context.close();await editor.close();}
});
test('six screenshots at combined 24M pixel bound; one through six auto layouts and palette fallback',async()=>{
  const {images}=await fixtures();
  for(let n=1;n<=6;n++){
    const data=normalize({...good(),screens:images.slice(0,n).map((src,i)=>({src,role:i?'support':'hero'}))},true);
    assert.ok(model.layout.eligible(n).includes(model.layout.autoLayout(data)));
    const result=await render(browser,data,model.layout.autoLayout(data),1,false);assert.equal(result.fonts,'loaded');assert.equal(result.images.length,n);
  }
  const page=await browser.newPage();const gray=await page.evaluate(()=>Array.from({length:6},(_,i)=>{const c=document.createElement('canvas');c.width=1000;c.height=4000;const x=c.getContext('2d');x.fillStyle='#777';x.fillRect(0,0,c.width,c.height);x.fillStyle='#eee';x.font='bold 60px sans-serif';x.fillText('SYNTHETIC / LIMIT '+i,50,150);return c.toDataURL();}));await page.close();
  // Pad valid PNGs to exercise the transport byte cap independently of compression.
  const padded=gray.map((src,i)=>{const bytes=Buffer.from(src.split(',')[1],'base64');const size=Math.floor(32*1024*1024/6)+(i===5?2:0);const buffer=Buffer.alloc(size);bytes.copy(buffer);return 'data:image/png;base64,'+buffer.toString('base64');});
  const data=normalize({...good(),screens:padded.map((src,i)=>({src,role:i?'support':'hero'})),layout:'scatter'},true);  const start=Date.now();const result=await render(browser,data,'scatter');const evidence={elapsedMs:Date.now()-start,pixels:24_000_000,inputBytes:padded.reduce((sum,src)=>sum+Buffer.from(src.split(',')[1],'base64').length,0),pngBytes:result.buffer.length,fonts:result.fonts,decoded:result.images.every(i=>i.complete),fallback:result.palette.fallback};
  assert.ok(evidence.elapsedMs<20_000);assert.equal(evidence.fallback,true);assert.throws(()=>normalize({...data,screens:data.screens.concat(data.screens[0])},true),/1-6/);
  assert.throws(()=>normalize({...data,project:{...data.project,logo:gray[0]}},true),/24 million pixels/);
  const editor=await startEditor();try{const begun=Date.now();const response=await fetch(editor.url+'/api/export',{method:'POST',headers:{Origin:editor.url,'Content-Type':'application/json'},body:JSON.stringify(data)});assert.equal(response.status,200,await response.clone().text().then(t=>t.slice(0,100)));const png=Buffer.from(await response.arrayBuffer());assert.equal(png.readUInt32BE(16),3200);evidence.apiElapsedMs=Date.now()-begun;}finally{await editor.close();}
  await fs.writeFile(path.join(output,'limit-evidence.json'),JSON.stringify(evidence,null,2));
});
