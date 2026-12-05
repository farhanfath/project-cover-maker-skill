/* The editor keeps only the current in-memory revision. */
const $ = id => document.getElementById(id);
const keys = ['base','accent','ink','surfaceA','surfaceB'];
const cssKeys = ['--base','--accent','--ink','--surface-a','--surface-b'];
let screens=[], logo=null, layout='auto', palette={mode:'auto'}, revision=0, readyRevision=-1, timer, rendering=false, exporting=false, pending=false;
let currentColors={base:'#244c39',accent:'#658a56',ink:'#253c31',surfaceA:'#edf4e8',surfaceB:'#dbe8d1'};
function text(tag, content, parent) { const el=document.createElement(tag);el.textContent=content;if(parent)parent.append(el);return el; }
function button(label, title, action, parent) { const b=text('button',label,parent);b.type='button';b.setAttribute('aria-label',title);b.addEventListener('click',action);return b; }
function config() {
  return CoverMaker.validate.validate({project:{name:$('title').value,tagline:$('tagline').value,logo:logo?.src||null},screens:screens.map(({src,role})=>({src,role})),layout,decor:$('decor').value,palette,output:{scale:2}}).data;
}
function valid() {
  if (!screens.length) return false;
  try { config();if(palette.mode==='manual' && keys.some(k=>!/^#[0-9a-f]{6}$/i.test(palette[k]))) return false;return true; } catch {return false;}
}
function updateDownload() { $('download').disabled=!valid()||rendering||exporting||readyRevision!==revision; }
function changed() { revision++;pending=true;clearTimeout(timer);updateDownload();timer=setTimeout(refresh,300); }
function resize() { $('preview').style.transform='scale('+($('preview-box').clientWidth/1600)+')'; }
new ResizeObserver(resize).observe($('preview-box'));
function showScreens() {
  $('count').textContent=screens.length+' of 6';$('screen-list').replaceChildren();
  screens.forEach((screen,i)=>{
    const li=text('li','',$('screen-list'));const img=document.createElement('img');img.src=screen.src;img.alt='';li.append(img);
    text('span',screen.name,li).className='screen-name';
    const label=text('label','',li), radio=document.createElement('input');radio.type='radio';radio.name='hero';radio.checked=screen.role==='hero';radio.setAttribute('aria-label','Use '+screen.name+' as hero');radio.addEventListener('change',()=>{screens.forEach((s,j)=>s.role=i===j?'hero':'support');showScreens();changed();});label.append(radio,document.createTextNode('Hero'));
    const move=direction=>{const j=i+direction;[screens[i],screens[j]]=[screens[j],screens[i]];showScreens();changed();$('screen-list').children[j].querySelector(direction<0?'button':'button:nth-last-child(2)').focus();};
    button('↑','Move '+screen.name+' earlier',()=>move(-1),li).disabled=i===0;
    button('↓','Move '+screen.name+' later',()=>move(1),li).disabled=i===screens.length-1;
    button('×','Remove '+screen.name,()=>{screens.splice(i,1);if(screens.length&&!screens.some(s=>s.role==='hero'))screens[0].role='hero';showScreens();changed();},li);
  });
  showLayouts();
}
const names={'auto':'Auto','solo':'Hero / Solo','duo':'Duo','centered':'Centered','split-right':'Split right','split-left':'Split left','diagonal':'Diagonal','scatter':'Scatter'};
function showLayouts() {
  const eligible=CoverMaker.layout.eligible(Math.max(1,screens.length));
  if(layout!=='auto'&&!eligible.includes(layout))layout='auto';
  $('layout-options').replaceChildren();
  ['auto','solo','centered','split-right','split-left','duo','diagonal','scatter'].filter(l=>l==='auto'||eligible.includes(l)).forEach(l=>{
    const label=text('label','',$('layout-options'));
    const thumb=text('span','',label);thumb.className='layout-thumb thumb-'+l;thumb.setAttribute('aria-hidden','true');
    if(l==='auto')thumb.textContent='↗';
    else {const n=l==='solo'?1:l==='duo'?2:3;for(let i=0;i<n;i++)text('i','',thumb);}
    const radio=document.createElement('input');radio.type='radio';radio.name='layout';radio.value=l;radio.checked=l===layout;radio.addEventListener('change',()=>{layout=l;changed();});label.append(radio,document.createTextNode(names[l]));
  });
}
async function readFile(file, logoFile=false) {
  if(file.size>8*1024*1024)throw new Error(file.name+': maximum file size is 8 MiB');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const png=bytes.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  const jpeg=bytes[0]===255&&bytes[1]===216;
  if((logoFile&&!png)||(!png&&!jpeg))throw new Error(file.name+': use an actual '+(logoFile?'PNG logo':'PNG or JPEG screenshot'));
  // The server also checks header dimensions before Chromium decodes an image.
  const src=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Could not read '+file.name));r.readAsDataURL(new Blob([bytes],{type:png?'image/png':'image/jpeg'}));});
  const result=await fetch('/api/preview', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:{name:'Image check',tagline:'Checking your image'},screens:[{src,role:'hero'}],layout:'solo',palette:{mode:'auto'}})});
  if(!result.ok){const e=await result.json();throw new Error(file.name+': '+e.error);}
  const image=new Image();image.src=src;await image.decode();
  return {src,name:file.name,bytes:file.size,pixels:image.naturalWidth*image.naturalHeight};
}
function checkTotal(nextScreens,nextLogo) {const all=nextScreens.concat(nextLogo?[nextLogo]:[]);if(all.reduce((n,s)=>n+s.bytes,0)>32*1024*1024||all.reduce((n,s)=>n+s.pixels,0)>24_000_000)throw new Error('Combined images must fit within 32 MiB and 24 million pixels');}
async function upload(input, isLogo) {
  if(rendering||exporting){$('file-error').textContent='A render is finishing. Select the files again shortly.';input.value='';return;}
  const files=[...input.files];if(!files.length)return;
  rendering=true;updateDownload();
  try {
    if(!isLogo&&screens.length+files.length>6)throw new Error('Use at most six screenshots. Remove one before adding more.');
    const incoming=[];for(const file of files)incoming.push(await readFile(file,isLogo));
    if(isLogo){checkTotal(screens,incoming[0]);logo=incoming[0];$('remove-logo').hidden=false;}
    else {const next=screens.concat(incoming.map(s=>({...s,role:'support'})));if(!screens.length)next[0].role='hero';checkTotal(next,logo);screens=next;}
    $('file-error').textContent='';showScreens();changed();
  } catch(error){$('file-error').textContent=error.message;} finally {input.value='';rendering=false;updateDownload();if(pending)refresh();}
}
$('screens').addEventListener('change',()=>upload($('screens'),false));$('logo').addEventListener('change',()=>upload($('logo'),true));
$('remove-logo').addEventListener('click',()=>{logo=null;$('remove-logo').hidden=true;changed();});
for(const id of ['title','tagline','decor'])$(id).addEventListener('input',changed);
function hex(css) {const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.fillStyle=css;x.fillRect(0,0,1,1);return '#'+[...x.getImageData(0,0,1,1).data].slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join('');}
function colorFields() {
  $('color-fields').replaceChildren();keys.forEach(k=>{
    const label=text('label',k,$('color-fields')), picker=document.createElement('input'), field=document.createElement('input');
    picker.type='color';picker.value=currentColors[k];picker.setAttribute('aria-label',k+' color picker');field.type='text';field.value=palette.mode==='manual'?palette[k]:currentColors[k];field.maxLength=7;field.pattern='#[0-9a-fA-F]{6}';field.setAttribute('aria-label',k+' HEX');
    function edit(value){if(palette.mode==='auto')palette={mode:'manual',...currentColors};palette[k]=value;field.value=value;const ok=/^#[0-9a-f]{6}$/i.test(value);field.setAttribute('aria-invalid',String(!ok));if(ok)picker.value=value;$('palette-state').textContent=ok?'Manual palette':'Invalid color: use exact HEX #RRGGBB';changed();}
    picker.addEventListener('input',()=>edit(picker.value));field.addEventListener('input',()=>edit(field.value));label.append(picker,field);
  });
}
$('reset-palette').addEventListener('click',()=>{palette={mode:'auto'};colorFields();changed();});
function waitForPreview(version) {
  return new Promise((resolve,reject)=>{
    const deadline=Date.now()+20000;
    function check() {
      if(version!==revision)return resolve(false);
      const doc=$('preview').contentDocument;
      if(doc?.documentElement.dataset.editorRevision===String(version)) {
        if(doc.documentElement.dataset.ready==='error')return reject(new Error('Preview failed to decode; edit a field to retry'));
        if(doc.documentElement.dataset.ready==='1')return resolve(true);
      }
      if(Date.now()>deadline)return reject(new Error('Preview did not become ready within 20 seconds; edit a field to retry'));
      setTimeout(check,50);
    }
    check();
  });
}
async function refresh() {
  if(rendering||exporting)return;
  pending=false;
  if(!screens.length){$('preview').hidden=true;$('empty').hidden=false;$('preview-state').textContent='Add mobile screenshots to begin.';updateDownload();return;}
  let data;try{data=config();if(!valid())throw new Error('Manual colors must be exact HEX #RRGGBB');}catch(error){$('preview-state').textContent=error.message+' Last valid preview is preserved.';updateDownload();return;}
  const version=revision;rendering=true;updateDownload();$('preview-state').textContent='Rendering your cover…';
  try {
    const response=await fetch('/api/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error);
    if(version!==revision)return;
    $('preview').srcdoc=result.html.replace('<html>','<html data-editor-revision="'+version+'">');$('preview').hidden=false;$('empty').hidden=true;resize();
    if(!await waitForPreview(version))return;
    readyRevision=version;
    $('preview-state').textContent='Live preview · '+names[result.layout]+' · 1600 × 900 logical canvas';
    $('warnings').replaceChildren();result.warnings.forEach(w=>text('li',w,$('warnings')));
    $('palette-state').textContent=palette.mode==='manual'?'Manual palette':result.palette.fallback?'Auto · fallback blue (no dominant brand hue)':'Auto · from your hero screenshot';
    $('swatches').replaceChildren();keys.forEach((k,i)=>{const swatch=text('span','',$('swatches'));swatch.style.background=result.palette.css[cssKeys[i]];swatch.title=k;currentColors[k]=hex(result.palette.css[cssKeys[i]]);});
    if(palette.mode==='auto')colorFields();
  }catch(error){$('preview-state').textContent=error.message+' Last valid preview is preserved. Edit a field to retry.';}
  finally{rendering=false;updateDownload();if(pending||version!==revision)refresh();}
}
$('download').addEventListener('click',async()=>{
  if(readyRevision!==revision)return;
  let data;try{data=JSON.parse(JSON.stringify(config()));}catch(error){$('export-status').textContent=error.message;return;}
  exporting=true;updateDownload();$('export-status').textContent='Preparing your 3200 × 1800 PNG…';
  try{const response=await fetch('/api/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(!response.ok)throw new Error((await response.json()).error);const url=URL.createObjectURL(await response.blob());const a=document.createElement('a');a.href=url;a.download='project-cover.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);$('export-status').textContent='PNG downloaded from the revision you selected.';}
  catch(error){$('export-status').textContent=error.message+' Click Download PNG to retry.';}
  finally{exporting=false;updateDownload();if(pending)refresh();}
});
$('controls').addEventListener('submit',event=>event.preventDefault());showLayouts();colorFields();
