// Drives the real page in a hidden Chrome with a simulated USB (the browser's private file system). No real drive is touched,
// no site is contacted, and manager/downloads is never used: the test server gets its own empty downloads folder.
// Run from the manager folder: node tests/browser.test.mjs   (Node 22 or newer; set CHROME if it is not found)
// Faster: run parts side by side with SONICRETROARCH_TEST_PART=1/3, 2/3 and 3/3 (each part has its own ports, server and browser).
// Temporary files go to SONICRETROARCH_TEST_TMP when it is set, else the system's temp folder.
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createCipheriv,createHash,pbkdf2Sync} from 'node:crypto';
import {crc32,gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';

const ROOT=dirname(dirname(fileURLToPath(import.meta.url))),[PART,PARTS]=(process.env.SONICRETROARCH_TEST_PART||'1/1').split('/').map(Number),PORT=8795+PART,DEBUG=9335+PART;
const chrome=[process.env.CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
if(!chrome){console.error('Chrome was not found. Set CHROME to its path.');process.exit(2)}
const base=process.env.SONICRETROARCH_TEST_TMP||tmpdir();mkdirSync(base,{recursive:true});
const work=mkdtempSync(join(base,'arcade-test-')),profile=join(work,'profile'),downloads=join(work,'downloads');mkdirSync(downloads);
// The only "drive" the test server searches for a USB (/usb/match): a temporary folder. Real drives are never searched in tests.
const STICK=join(work,'stick');mkdirSync(STICK);
// The only "cabinet" the test server's cable reaches: a folder, through fake_adb.py. A real adb is never started in tests.
const CABINET=join(work,'cabinet'),CABLE=join(CABINET,'stick'),PYTHON=process.platform==='win32'?'python':'python3';mkdirSync(CABLE,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// The lists are never downloaded: urlopen fails, as if offline, and the page gets its lists from the test.
const server=spawn(process.platform==='win32'?'python':'python3',['-B','-c',`import server,urllib.request
def offline(*a,**k): raise OSError('offline in tests')
urllib.request.urlopen=offline
server.PORT=${PORT};server.DOWNLOADS=${JSON.stringify(downloads)};server.Server(("127.0.0.1",${PORT}),server.Handler).serve_forever()`],{cwd:ROOT,stdio:'ignore',env:{...process.env,SONICRETROARCH_TEST_DRIVE_ROOTS:STICK,FAKE_ADB_ROOT:CABLE,SONICRETROARCH_TEST_ADB:JSON.stringify([PYTHON,'-B',join(ROOT,'tests','fake_adb.py')])}});
const browser=spawn(chrome,['--headless=new',`--remote-debugging-port=${DEBUG}`,`--user-data-dir=${profile}`,'--no-first-run','about:blank'],{stdio:'ignore'});

let target;for(let i=0;i<160&&!target;i++){await wait(250);try{target=(await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find(t=>t.type==='page')}catch{}}
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
let id=0;const open=new Map(),problems=[];
// The page's /data/ratings.json comes from the test: RATINGS (an object) or 404 when it is null. So does /launchbox, asked once at the start:
// LAUNCHBOX is the average per system, or null for a manager without the list. No test uses the real list.
let RATINGS=null,LAUNCHBOX=null;
ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id)open.get(d.id)?.(d);else if(d.method==='Page.javascriptDialogOpening')ws.send(JSON.stringify({id:++id,method:'Page.handleJavaScriptDialog',params:{accept:true}}));else if(d.method==='Runtime.exceptionThrown')problems.push(d.params.exceptionDetails.exception?.description||d.params.exceptionDetails.text);
  else if(d.method==='Fetch.requestPaused'){const p=d.params,data=p.request.url.endsWith('/launchbox')?{ready:!!LAUNCHBOX,date:LAUNCHBOX?'2026-12-22':'',ratings:LAUNCHBOX||{}}:RATINGS;ws.send(JSON.stringify({id:++id,method:'Fetch.fulfillRequest',params:data?{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(data)).toString('base64')}:{requestId:p.requestId,responseCode:404,body:''}}))}};
const send=(method,params={})=>new Promise(r=>{open.set(++id,r);ws.send(JSON.stringify({id,method,params}))});
const run=async code=>{const r=await send('Runtime.evaluate',{expression:`(async()=>{${code}})()`,awaitPromise:true,returnByValue:true});if(r.result.exceptionDetails)throw new Error(r.result.exceptionDetails.exception?.description||'page error');return r.result.result.value};
await send('Page.enable');await send('Runtime.enable');await send('Fetch.enable',{patterns:[{urlPattern:'*/data/ratings.json*'},{urlPattern:'*/launchbox'}]});await send('Browser.setDownloadBehavior',{behavior:'deny'});await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});

// A fresh page and a fresh simulated USB that has Team Encoder's Sonic files (SonicCab and an update file named marker).
async function usb(marker='SonicUpdate.state',ratings=null,launchbox=null){
  RATINGS=ratings;LAUNCHBOX=launchbox;await send('Page.navigate',{url:`http://localhost:${PORT}/?${++id}`});await wait(700);
  for(let i=0;i<60&&!await run(`return document.readyState==='complete'&&!!document.getElementById('addFolderBtn')&&!/Loading/.test(document.getElementById('listsStatus').textContent)`).catch(()=>false);i++)await wait(100);
  await run(`await new Promise(r=>setTimeout(r,300));
    Object.assign(window,{$:i=>document.getElementById(i),wait:ms=>new Promise(r=>setTimeout(r,ms))});
    const real=window.fetch;window.realFetch=real;window.web={};window.fetch=(u,o)=>{u=String(u);for(const k in web)if(u.includes(k))return Promise.resolve(web[k](u,o));return /^\\/(artwork|thumbs)\\//.test(u)||u.startsWith('http')?Promise.reject(new Error('offline')):real(u,o)};
    const o=await navigator.storage.getDirectory();try{await o.removeEntry('USB',{recursive:true})}catch{}window.drive=await o.getDirectoryHandle('USB',{create:true});window.showDirectoryPicker=async()=>drive;
    window.put=async(d,n,b)=>{const w=await (await d.getFileHandle(n,{create:true})).createWritable();await w.write(b);await w.close()};
    window.sonic=await drive.getDirectoryHandle('SonicCab',{create:true});window.dir=n=>n?sonic.getDirectoryHandle(n,{create:true}):sonic;
    window.ls=async n=>{const a=[];for await(const k of (await dir(n)).keys())a.push(k);return a.sort()};window.read=async(d,n)=>(await (await (await dir(d)).getFileHandle(n)).getFile()).text();
    const pic=c=>{const e=document.createElement('canvas');e.width=400;e.height=300;const x=e.getContext('2d');x.fillStyle=c;x.fillRect(50,50,300,200);return new Promise(r=>e.toBlob(r))};window.red=await pic('#f00');
    if('${marker}')await put(drive,'${marker}','1');await put(sonic,'order.txt','Game One');await put(await dir('roms'),'Game One.md','x');
    window.until=async f=>{for(let i=0;i<300&&!f();i++)await wait(50);if(!f())throw new Error('waited too long: '+f+' | last message: '+$('toast')?.textContent)};
    window.type=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))};window.tick=(id,v)=>{$(id).checked=v;$(id).dispatchEvent(new Event('change',{bubbles:true}))};
    window.done=()=>$('progressModal').classList.contains('complete')&&!$('progressOverlay').classList.contains('hidden');
    window.written=()=>!$('writeResult').classList.contains('hidden')&&!document.body.dataset.writing;
    window.result=()=>[$('writeTitle').textContent,[...$('writeText').querySelectorAll('p:not(.muted)')].map(p=>p.textContent).join(' ')];
    window.tab=async t=>{$('tab-'+t).click();await wait(30)};window.search=async v=>{type('gameSearch',v);await wait(300)};
    window.rescan=async(sel)=>{$('rescanBtn').click();await wait(50);await until(()=>!$('addFolderBtn').disabled&&(!sel||document.querySelector(sel)))};`);
}
const tests=[];const test=(name,fn)=>tests.push([name,fn]);

// Arcade: tiny made-up zips and lists whose checksums match them. No real ROMs, and the lists never come from the internet.
const ROMS={goodfb:{'a.bin':'ROM A','b.bin':'ROM B'},clonefb:{'c.bin':'ROM C'},neogeo:{'n1.bin':'BIOS 1'},neogame:{'d.bin':'ROM D'},needsparent:{'e.bin':'ROM E'},wrongfb:{'f.bin':'NOT F'},robotron:{'r.bin':'ROM R'},gunfb:{'g.bin':'ROM G'},fourbtn:{'h.bin':'ROM H'},readme:{'readme.txt':'hello'}};
const crc=t=>crc32(Buffer.from(t)).toString(16).padStart(8,'0'),game=(t,r,more={})=>({t,y:'1990',m:'Maker',c:'',o:'',b:0,w:1,r,...more});
const LISTS={fbneo:{name:'FinalBurn Neo',saved:'2026-12-17',complete:true,games:{goodfb:game('Good Game',[crc('ROM A'),crc('ROM B')]),clonefb:game('Good Game (clone)',[crc('ROM C'),'*'+crc('ROM A')],{c:'goodfb',o:'goodfb'}),
  neogeo:game('Neo Geo',[crc('BIOS 1')],{b:1}),neogame:game('Neo Game',[crc('ROM D'),'*'+crc('BIOS 1'),'*'+crc('OTHER BIOS')],{o:'neogeo'}),missingparent:game('Missing Parent',[crc('X')]),
  needsparent:game('Needs Parent',[crc('ROM E'),'*'+crc('X')],{c:'missingparent',o:'missingparent'}),wrongfb:game('Wrong Version',[crc('ROM F')]),robotron:game('Robotron FB',[crc('ROM R')]),gunfb:game('Gun Game',[crc('ROM G')]),fourbtn:game('Four Buttons',[crc('ROM H')])}},
  mame2003plus:{name:'MAME 2003-Plus',saved:'2026-12-17',complete:false,games:{robotron:game('Robotron',[crc('ROM R')],{i:[1,0,'doublejoy8way'],m:'Williams',y:'1982'}),fourbtn:game('Four Buttons',[crc('ROM H')],{i:[2,6,'joy8way']})}},
  mame2010:{name:'MAME 2010',saved:'2026-12-17',complete:true,games:{goodfb:game('Good Game 2010',[crc('ROM A'),crc('ROM B')],{i:[2,6,'joy8way']}),m10game:game('MAME 2010 Game',[crc('ROM M')],{i:[2,2,'joy8way']}),
    m10dual:game('Two Sticks 2010',[crc('ROM T')],{i:[1,0,'doublejoy8way']}),m10wrong:game('Wrong 2010',[crc('ROM W')],{i:[2,1,'joy8way']}),m10parent:game('Parent 2010',[crc('ROM P')],{i:[2,3,'joy8way']}),
    m10clone:game('Clone 2010',[crc('ROM K'),'*'+crc('ROM P')],{c:'m10parent',o:'m10parent',i:[2,3,'joy8way']})}}};
const M10ROMS={m10game:{'m.bin':'ROM M'},m10dual:{'t.bin':'ROM T'},m10wrong:{'w.bin':'NOT W'},m10clone:{'k.bin':'ROM K'}};
const EXTRA={games:[{name:'goodfb',players:2,buttons:3,joystick:'8way',dual:false,special:[]},{name:'neogame',players:2,buttons:4,joystick:'joystick',dual:false,special:[]},{name:'gunfb',players:1,buttons:1,joystick:'none',dual:false,special:['gun']}]};
const FBHEAD='collection: Arcade (FinalBurn Neo)\nshortname: fbneo\nextensions: zip, 7z\nlaunch: am start\n  -e LIBRETRO /data/data/com.retroarch/cores/fbneo_libretro_android.so\n';
const MAMEHEAD='collection: Arcade (MAME 2003-Plus)\nshortname: mame\nextensions: zip\nlaunch: am start\n  -e LIBRETRO /data/data/com.retroarch/cores/mame2003_plus_libretro_android.so\n';
const M10HEAD='collection: Arcade (MAME 2010)\nshortname: mame2010\nextensions: zip\nlaunch: am start\n  -e LIBRETRO /data/data/com.retroarch/cores/mame2010_libretro_android.so\n';
const CORES={'cabinet-kit/cores/fbneo_libretro_android.so':'core','cabinet-kit/cores/mame2003_plus_libretro_android.so':'core'};
// The kit with our 19-inch update, which control pictures need.
const OURS={'cabinet-kit/arcade.version':'202612998\n','cabinet-kit/kit-features.txt':'builtin-launcher\n'};
const BASEKIT={...OURS,'SonicUpdate.state':'KIT STATE','cabinet-kit/kit.txt':'202612161',...CORES,'ROMs/fbneo/metadata.pegasus.txt':FBHEAD,'ROMs/mame/metadata.pegasus.txt':MAMEHEAD};
const arcadeSetup=(lists=LISTS,extra=EXTRA)=>`const zip=await import('/vendor/zipjs/index.min.js'),make=async files=>{const w=new zip.ZipWriter(new zip.BlobWriter('application/zip'),{level:0});for(const [n,t] of Object.entries(files))await w.add(n,new zip.TextReader(t));return w.close()};
  const o=await navigator.storage.getDirectory();try{await o.removeEntry('ROMS',{recursive:true})}catch{}window.roms=await o.getDirectoryHandle('ROMS',{create:true});
  for(const [n,f] of Object.entries(${JSON.stringify(ROMS)}))await put(roms,n+'.zip',await make(f));await put(roms,'game.7z','7z');await put(roms,'broken.zip','not a zip');
  const json=x=>()=>new Response(JSON.stringify(x));web['/arcade/lists']=json(${JSON.stringify(lists)});web['/arcade/refresh']=json(${JSON.stringify(lists)});web['/data/arcade-controls-extra.json']=json(${JSON.stringify(extra)});
  web['/usb/coins']=(u,o)=>{(window.coins??=[]).push(JSON.parse(o.body).games);return new Response(JSON.stringify(window.coinAnswer||{ok:true,changed:0}))};
  web['/data/arcade-button-overrides.json']=json({games:{neogame:{buttons_used:3,letters:['A','B','C'],labels:{A:'Shoot',B:'Jump',C:'Bomb'}}}});web['/data/arcade-button-labels.json']=json({games:{goodfb:{P1:['Punch','Kick']}}});
  window.showDirectoryPicker=async o=>o?.id==='sonicretroarch-roms'?roms:drive;
  // The kit as the user copies it: unzipped to the stick by hand, files that are there stay. With our 19-inch update.
  window.serveKit=async kit=>{const r=new zip.ZipReader(new zip.BlobReader(kit)),files={};for(const e of await r.getEntries())files[e.filename]=await e.getData(new zip.BlobWriter());
    Object.assign(files,${JSON.stringify(OURS)});
    for(const [p,x] of Object.entries(files)){const s=p.split('/'),n=s.pop();let d=drive;for(const y of s)d=await d.getDirectoryHandle(y,{create:true});try{await d.getFileHandle(n)}catch{await put(d,n,x)}}};
  window.make=make;window.snapshot=async()=>{const out={},walk=async(d,p)=>{for await(const [n,h] of d.entries())if(h.kind==='directory'){out[p+n+'/']='';await walk(h,p+n+'/')}else out[p+n]=await (await h.getFile()).text()};await walk(drive,'');return out};
  window.answer=list=>{window.titles=[];window.texts=[];const t=setInterval(()=>{if(!$('confirmOverlay').classList.contains('hidden')){titles.push($('confirmTitle').textContent);texts.push($('confirmText').textContent);(list.shift()?$('confirmOk'):$('confirmCancel')).click()}},30);return ()=>clearInterval(t)};
  $('refreshListsBtn').click();await until(()=>/sets/.test($('listsStatus').textContent));$('addFolderBtn').click();await until(()=>document.querySelector('.arcade-row'));
  window.openAll=()=>{let b;while(b=document.querySelector('.versions-btn[aria-expanded="false"]'))b.click()};window.collapsed=()=>[...document.querySelectorAll('.arcade-row')].map(r=>r.dataset.name+(r.querySelector('.versions-btn')?' | '+r.querySelector('.versions-btn').textContent:''));
  window.rows=()=>openAll()||[...document.querySelectorAll('.arcade-row')].map(r=>r.dataset.name+' | '+r.querySelector('.st').firstChild.textContent+(r.classList.contains('out')&&r.querySelector('small').textContent.includes('Left out')?' | '+r.querySelector('small').textContent.split('Left out: ')[1]:''));
  window.choose=n=>{openAll();const i=document.querySelector('.arcade-row[data-name="'+n+'"] input');i.checked=!i.checked;i.dispatchEvent(new Event('change'))};
  window.emu=(n,v)=>{openAll();const s=document.querySelector('.arcade-row[data-name="'+n+'"] select');s.value=v;s.dispatchEvent(new Event('change'))};
  window.options=n=>openAll()||[...document.querySelector('.arcade-row[data-name="'+n+'"] select').options].map(o=>(o.disabled?'x ':'')+o.textContent);
  window.write=async()=>{$('writeBtn').click();await wait(50);await until(written);return result()};`;

test('the page says when it does not run on its usual port',async()=>{
  // The tests never use 8795, so the note is always there.
  await usb();const r=await run(`const n=$('portNote');return [n.classList.contains('hidden'),n.textContent]`);
  assert.equal(r[0],false);assert.match(r[1],new RegExp(`runs on port ${PORT} this time`));
});
test('arcade: matches zips by checksum, and shows only games that fit the cabinet',async()=>{
  await usb();const r=await run(`${arcadeSetup()}const out={};out.collapsed=collapsed();out.lists=$('listsStatus').textContent;out.ready=$('readyCount').textContent;out.shown=rows();out.info=$('tabInfo').textContent;out.notes=$('scanNotes').textContent;
    out.unknown=[...document.querySelectorAll('#unknownList li')].map(l=>l.textContent);out.tabs=[...document.querySelectorAll('#tabs .tab')].map(t=>t.textContent);out.dual=document.querySelector('.arcade-row[data-name="robotron"] .tagx')?.textContent;
    tick('fitsOnly',false);out.all=rows();out.groups=[...document.querySelectorAll('.list-group')].map(g=>g.textContent);await search('robo');out.search=rows();await search('');tick('fitsOnly',true);
    $('selectAllBtn').click();out.count=$('tabCount').textContent;out.write=$('writeBtn').disabled;out.summary=$('writeSummary').textContent;out.tab=$('tab-arcade').textContent;
    $('clearBtn').click();out.none=[$('tabCount').textContent,$('writeBtn').disabled];return out`);
  assert.match(r.lists,/FinalBurn Neo: 10 sets \(saved 2026-12-17\)\. MAME 2003-Plus: 2 sets \(saved 2026-12-17\), the list is incomplete upstream\./);
  assert.equal(r.ready,'Cabinet Ready: 3 ARCADE Games!');
  assert.deepEqual(r.collapsed,['goodfb | ▸ 1 other version','neogame','robotron'],'versions of one game are one row');
  assert.deepEqual(r.shown,['goodfb | FinalBurn Neo ✓','clonefb | FinalBurn Neo ✓','neogame | FinalBurn Neo ✓','robotron | MAME 2003-Plus ✓ · FinalBurn Neo ✓']);
  assert.equal(r.dual,'two sticks · 1 player');assert.deepEqual(r.tabs,['Arcade3'],'a game with 2 versions counts once');
  assert.match(r.info,/^9 arcade zips read, 4 fit the cabinet .*4 more do not fit: untick "Fits the cabinet" to see why\.$/);
  assert.equal(r.notes,'');
  assert.deepEqual(r.unknown,['ROMS/readme.zip — not in the arcade lists, and no console game inside','ROMS/game.7z — not readable as a 7z','ROMS/broken.zip — not readable as a zip']);
  assert.deepEqual(r.all,[...r.shown,'fourbtn | FinalBurn Neo ✓ · MAME 2003-Plus ✓ | uses 6 buttons','gunfb | FinalBurn Neo ✓ | needs a light gun','needsparent | needs missingparent.zip | needs missingparent.zip',
    'wrongfb | wrong romset version | wrong romset version','neogeo | BIOS: copied when a game needs it']);
  assert.deepEqual(r.groups,['Left out: does not fit the cabinet (4)','BIOS and parent files (1)']);
  assert.deepEqual(r.search,['robotron | MAME 2003-Plus ✓ · FinalBurn Neo ✓']);
  assert.match(r.count,/^4 games selected · .* \(with 1 parent or BIOS zip\)$/);assert.equal(r.write,false);assert.match(r.summary,/Arcade: 4 games \(\+ 1 parent, BIOS or disk file\)/);assert.equal(r.tab,'Arcade3 · 4 picked');
  assert.deepEqual(r.none,['0 games selected',true]);
});
test('arcade: a game left out for its controls can be allowed; that is kept on the USB, used when writing, and can be taken back',async()=>{
  await usb();const r=await run(`${arcadeSetup()}await serveKit(await make(${JSON.stringify(BASEKIT)}));const out={},line=n=>rows().find(x=>x.startsWith(n+' |')),row=n=>document.querySelector('.arcade-row[data-name="'+n+'"]'),small=n=>row(n).querySelector('small'),btn=n=>row(n).querySelector('.allow'),said=async()=>{await until(()=>/USB/.test($('toast').textContent));const t=$('toast').textContent;$('toast').textContent='';return t},file=async()=>JSON.parse((await snapshot())['SonicRetroARCH-manager/console-marks.json']);
    tick('fitsOnly',false);out.can=[...document.querySelectorAll('.arcade-row')].filter(r=>r.querySelector('.allow')).map(r=>r.dataset.name);out.loud=[...document.querySelectorAll('.arcade-row .too-many')].map(x=>x.closest('.arcade-row').dataset.name+' '+x.textContent);out.hidden=$('marksInfo').classList.contains('hidden');
    $('toast').textContent='';btn('fourbtn').click();out.toast=await said();out.row=[line('fourbtn'),small('fourbtn').querySelector('.allowed').textContent,row('fourbtn').dataset.group,row('fourbtn').querySelector('.pick').checked,btn('fourbtn').textContent,small('fourbtn').querySelector('.too-many')?.textContent];out.info=[$('marksInfo').classList.contains('hidden'),$('marksInfo').textContent];
    $('usbBtn').click();await until(()=>/kept on the USB/.test($('marksInfo').textContent));out.file=await file();btn('gunfb').click();out.toast2=await said();out.two=Object.keys((await file()).marks);btn('gunfb').click();out.toast3=await said();out.gun=[line('gunfb'),row('gunfb').querySelector('.pick').disabled,Object.keys((await file()).marks)];
    tick('fitsOnly',true);out.fits=rows();out.wrote=await write();const s=await snapshot();out.there=!!s['ROMs/fbneo/fourbtn.zip'];out.menu=/fourbtn\\.zip/.test(s['ROMs/fbneo/metadata.pegasus.txt']);
    tick('fitsOnly',false);await mk(drive,'SonicRetroARCH-manager/console-marks.json',JSON.stringify({marks:{'arcade:gunfb':{fits:true}}}));$('usbBtn').click();await until(()=>/^2 games allowed/.test($('marksInfo').textContent));await until(()=>row('gunfb').dataset.group==='ready');out.reread=row('gunfb').dataset.group;
    btn('fourbtn').click();await said();out.back=[line('fourbtn'),row('fourbtn').querySelector('.pick').checked];return out`.replace("const out={}",`${mkfiles.split('const json')[0]}const out={}`));
  assert.deepEqual(r.can,['fourbtn','gunfb'],'only games that can start');assert.deepEqual(r.loud,['fourbtn 6 buttons']);assert.equal(r.hidden,true);assert.match(r.toast,/^Four Buttons: allowed and ticked\. Saved on the USB when you choose it\.$/);
  assert.deepEqual(r.row,['fourbtn | FinalBurn Neo ✓ · MAME 2003-Plus ✓','Allowed by you. The list says: uses 6 buttons.','ready',true,'Undo allow','6 buttons']);assert.deepEqual(r.info,[false,'1 game allowed by you, saved when you choose the USB.']);
  assert.deepEqual(r.file.marks,{'arcade:fourbtn':{fits:true,title:'Four Buttons',file:'fourbtn.zip'}});assert.match(r.toast2,/Saved on the USB\.$/);assert.deepEqual(r.two,['arcade:fourbtn','arcade:gunfb']);assert.match(r.toast3,/left out again/);assert.deepEqual(r.gun,['gunfb | FinalBurn Neo ✓ | needs a light gun',true,['arcade:fourbtn']]);
  assert.ok(r.fits.includes('fourbtn | FinalBurn Neo ✓ · MAME 2003-Plus ✓'));assert.equal(r.there,true);assert.equal(r.menu,true);assert.equal(r.reread,'ready');assert.deepEqual(r.back,['fourbtn | FinalBurn Neo ✓ · MAME 2003-Plus ✓ | uses 6 buttons',false]);
});
// A BIOS file is not a game's own file: the game fits the cabinet, it only waits for it.
const BIOS_LISTS={...LISTS,fbneo:{...LISTS.fbneo,games:{...LISTS.fbneo.games,bigneo:game('Big Neo',[crc('ROM Z'),'*'+crc('BIOS 1')],{o:'neogeo'}),neotwo:game('Neo Two',[crc('ROM Y'),'*'+crc('BIOS 1')],{o:'neogeo'})}}};
const BIOS_EXTRA={games:[...EXTRA.games,...[['bigneo',4],['neotwo',1],['needsparent',1]].map(([name,buttons])=>({name,players:2,buttons,joystick:'8way',dual:false,special:[]}))]};
const biosSetup=()=>`${arcadeSetup(BIOS_LISTS,BIOS_EXTRA)}${mkfiles.split('const json')[0]}await put(roms,'bigneo.zip',await make({'z.bin':'ROM Z'}));await put(roms,'neotwo.zip',await make({'y.bin':'ROM Y'}));for(let i=0;;i++)try{await roms.removeEntry('neogeo.zip');break}catch(e){if(i>40)throw e;await wait(50)}await rescan('.arcade-row');
  $('fitsOnly').checked=false;$('fitsOnly').dispatchEvent(new Event('change'));await serveKit(await make(${JSON.stringify(BASEKIT)}));const show=()=>rows().filter(x=>/^(bigneo|neo|needsparent)/.test(x)),head=()=>[...document.querySelectorAll('.list-group')].map(x=>x.textContent),biosZip=await make(${JSON.stringify(ROMS.neogeo)}),meta=async()=>(await snapshot())['ROMs/fbneo/metadata.pegasus.txt'],put2=(n,b)=>mk(drive,'ROMs/fbneo/'+n,b);
  const give=async files=>{const dt=new DataTransfer();for(const [n,b] of files)dt.items.add(new File([b],n));$('toast').textContent='';$('biosFile').files=dt.files;$('biosFile').dispatchEvent(new Event('change'));await until(()=>$('toast').textContent);return $('toast').textContent};`;
test('arcade: a BIOS or parent zip that is already on the USB counts, and is not copied again',async()=>{
  await usb();const r=await run(`${biosSetup()}const out={before:show()};
    await put2('NEOGEO.zip',biosZip);await put2('missingparent.zip',await make({'x.bin':'X'}));$('usbBtn').click();await until(()=>/is on the USB/.test($('gameList').textContent));out.rows=show();out.heads=head();
    for(const n of ['neogame','needsparent'])choose(n);out.count=$('tabCount').textContent;const stop=answer([]);out.result=await write();stop();out.titles=titles;const s=await snapshot();out.files=Object.keys(s).filter(k=>/^ROMs\\/fbneo\\/[^/]+\\.zip$/i.test(k)).sort();out.meta=await meta();
    // Without a stick to look at, it is missing again. A stick without it too.
    await drive.getDirectoryHandle('ROMs').then(d=>d.getDirectoryHandle('fbneo')).then(d=>d.removeEntry('NEOGEO.zip'));$('usbBtn').click();await until(()=>document.querySelector('.add-bios'));out.gone=show();return out`);
  assert.deepEqual(r.before,['neogame | will not start without neogeo.zip','neotwo | will not start without neogeo.zip','bigneo | needs neogeo.zip | needs neogeo.zip; uses 4 buttons','needsparent | needs missingparent.zip | needs missingparent.zip']);
  assert.deepEqual(r.rows,['neogame | FinalBurn Neo ✓ · neogeo.zip is on the USB','neotwo | FinalBurn Neo ✓ · neogeo.zip is on the USB','needsparent | FinalBurn Neo ✓ · missingparent.zip is on the USB','bigneo | FinalBurn Neo ✓ · neogeo.zip is on the USB | uses 4 buttons'].sort((a,b)=>r.rows.indexOf(a)-r.rows.indexOf(b)));
  assert.ok(!r.heads.some(h=>/BIOS file/.test(h)),r.heads.join());assert.match(r.count,/^2 games selected · [^(]*$/);assert.deepEqual(r.titles,[]);assert.equal(r.result[0],'Games added',r.result[1]);assert.doesNotMatch(r.result[1],/Will not start/);
  assert.deepEqual(r.files,['ROMs/fbneo/NEOGEO.zip','ROMs/fbneo/missingparent.zip','ROMs/fbneo/needsparent.zip','ROMs/fbneo/neogame.zip']);assert.match(r.meta,/\nignore-files:\n {2}missingparent\.zip\n {2}neogeo\.zip\n\ngame: /);
  assert.ok(r.gone.includes('neogame | will not start without neogeo.zip'),r.gone.join());
});
test('arcade: a game with too many buttons that also misses its BIOS file can be allowed, and then waits for that file',async()=>{
  await usb();const r=await run(`${biosSetup()}const row=()=>document.querySelector('.arcade-row[data-name="bigneo"]'),out={};out.before=[row().dataset.group,!!row().querySelector('.allow')];row().querySelector('.allow').click();await wait(200);out.after=[row().dataset.group,row().querySelector('.pick').checked,row().querySelector('.st').firstChild.textContent];row().querySelector('.allow').click();await wait(200);out.back=[row().dataset.group,row().querySelector('.pick').checked];return out`);
  assert.deepEqual(r.before,['out',true]);assert.deepEqual(r.after,['need',true,'will not start without neogeo.zip']);assert.deepEqual(r.back,['out',false]);
});
test('arcade: games that only miss a BIOS file have their own group, can be ticked, and one file makes them ready',async()=>{
  await usb();const r=await run(`${biosSetup()}$('usbBtn').click();await until(()=>/FinalBurn/.test($('usbInfo').textContent));await wait(200);const out={heads:head(),buttons:[...document.querySelectorAll('.add-bios')].map(b=>b.textContent),info:$('tabInfo').textContent};
    $('fitsOnly').checked=true;$('fitsOnly').dispatchEvent(new Event('change'));out.fitsOnly=show();$('fitsOnly').checked=false;$('fitsOnly').dispatchEvent(new Event('change'));
    document.querySelector('.top-btn[data-n="100"]').click();out.top=[...ARC()].sort();$('selectAllBtn').click();out.all=[...ARC()].sort();$('clearBtn').click();function ARC(){openAll();return [...document.querySelectorAll('.arcade-row input:checked')].map(i=>i.closest('.arcade-row').dataset.name)}
    choose('neogame');const before=await snapshot();let stop=answer([false]);$('writeBtn').click();await until(()=>titles.length&&!document.body.dataset.writing);stop();out.ask=[titles[0],texts[0]];const same=await snapshot();out.nothing=JSON.stringify(before)===JSON.stringify(same);
    stop=answer([true]);out.result=await write();stop();out.meta=await meta();out.zips=Object.keys(await snapshot()).filter(k=>/fbneo\\/[^/]+\\.zip$/.test(k));
    // Wrong files are refused by name; the right one makes the games ready, stays after a rescan, and goes along with the game.
    await until(()=>document.querySelector('.add-bios'));out.bad=[await give([['other.zip',biosZip]]),await give([['neogeo.zip',new Blob(['no'])]]),await give([['neogeo.zip',await make({'q.bin':'something else'})]])];out.still=show()[0];
    choose('neotwo');out.good=await give([['NeoGeo.zip',biosZip]]);out.rows=show();out.kept=ARC();await rescan('.arcade-row');out.rescan=show();$('clearBtn').click();choose('neogame');stop=answer([]);out.result2=await write();stop();out.titles2=titles;out.meta2=await meta();out.zips2=Object.keys(await snapshot()).filter(k=>/fbneo\\/[^/]+\\.zip$/.test(k)).sort();return out`);
  assert.match(r.heads[0],/^Fits the cabinet, needs a BIOS file \(2\)Add neogeo\.zip…$/);assert.deepEqual(r.buttons,['Add neogeo.zip…']);assert.match(r.info,/2 more would, but need a BIOS file\. The Top buttons and All shown leave them out\./);
  assert.deepEqual(r.fitsOnly,['neogame | will not start without neogeo.zip','neotwo | will not start without neogeo.zip']);assert.ok(r.top.length&&!r.top.some(n=>/neo/.test(n)),r.top.join());assert.ok(!r.all.some(n=>/neo/.test(n)),r.all.join());
  assert.equal(r.ask[0],'1 game will not start yet');assert.match(r.ask[1],/Neo Game \(needs neogeo\.zip\).*Not in your folders and not on the stick: neogeo\.zip\./);assert.ok(r.nothing,'Cancel wrote something');
  assert.equal(r.result[0],'Games added',r.result[1]);assert.match(r.result[1],/Will not start until you put neogeo\.zip in ROMs\/fbneo: Neo Game\./);assert.deepEqual(r.zips,['ROMs/fbneo/neogame.zip']);assert.match(r.meta,/\nignore-files:\n {2}neogeo\.zip\n\ngame: Neo Game\n/);
  assert.match(r.bad[0],/^other\.zip is not one of the files these games need: neogeo\.zip\.$/);assert.match(r.bad[1],/not a zip file, or it is damaged/);assert.match(r.bad[2],/does not hold the right files/);assert.match(r.still,/will not start/);
  assert.equal(r.good,'neogeo.zip added: 2 more games are ready.');assert.deepEqual(r.kept.sort(),['neogame','neotwo'],'a tick was lost');for(const x of [r.rows,r.rescan])assert.ok(x.includes('neogame | FinalBurn Neo ✓')&&x.includes('neotwo | FinalBurn Neo ✓'),x.join());
  assert.deepEqual(r.titles2,[]);assert.equal(r.result2[0],'Games added',r.result2[1]);assert.doesNotMatch(r.result2[1],/Will not start/);assert.deepEqual(r.zips2,['ROMs/fbneo/neogame.zip','ROMs/fbneo/neogeo.zip']);assert.equal(r.meta2,r.meta);
});
test('arcade: copies games and menu list into the kit, and keeps everything else, cabinet update included',async()=>{
  await usb();const r=await run(`${arcadeSetup()}const kit=await make({'SonicUpdate.state':'KIT STATE','README.txt':'kit','cabinet-kit/kit.txt':'202612161',...${JSON.stringify(CORES)},'ROMs/fbneo/metadata.pegasus.txt':${JSON.stringify(FBHEAD)},'ROMs/mame/metadata.pegasus.txt':${JSON.stringify(MAMEHEAD)}});await serveKit(kit);
    const usbRoms=await drive.getDirectoryHandle('ROMs',{create:true}),fb=await usbRoms.getDirectoryHandle('fbneo',{create:true});await put(fb,'mine.zip','my own zip');await put(await (await fb.getDirectoryHandle('media',{create:true})).getDirectoryHandle('goodfb',{create:true}),'logo.png',red);
    const files=async d=>{const a=[];for await(const [n,h] of d.entries())a.push(n+(h.kind==='directory'?'/':''));return a.sort()},text=async(d,n)=>(await (await d.getFileHandle(n)).getFile()).text(),sub=async(...p)=>{let d=drive;for(const n of p)d=await d.getDirectoryHandle(n);return d};
    const before=JSON.stringify([await ls(),await ls('roms'),await read('','order.txt'),await text(drive,'SonicUpdate.state')]);
    const stop=answer([true,false]);for(const n of ['goodfb','clonefb','neogame','robotron'])choose(n);const [title,txt]=await write();const out={titles:[...titles],texts:[...texts],title,text:txt};
    out.top=await files(drive);out.fb=await files(await sub('ROMs','fbneo'));out.mame=await files(await sub('ROMs','mame'));out.same=before===JSON.stringify([await ls(),await ls('roms'),await read('','order.txt'),await text(drive,'SonicUpdate.state')]);
    out.zip=(await (await (await sub('ROMs','fbneo')).getFileHandle('neogeo.zip')).getFile()).size===(await (await roms.getFileHandle('neogeo.zip')).getFile()).size;out.mine=await text(await sub('ROMs','fbneo'),'mine.zip');
    const png=async(...p)=>{const n=p.pop();try{return new TextDecoder().decode(await (await (await (await sub(...p)).getFileHandle(n)).getFile()).slice(0,120).arrayBuffer()).includes('SonicRetroARCH arcade')?'ours':'other'}catch{return 'none'}};
    out.pics=[await png('ROMs','fbneo','media','goodfb','logo.png'),await png('ROMs','fbneo','media','goodfb','panel.png'),await png('ROMs','fbneo','media','neogame','logo.png'),await png('ROMs','mame','media','robotron','panel.png'),await png('ROMs','fbneo','media','neogeo','panel.png')];
    out.fbMeta=await text(await sub('ROMs','fbneo'),'metadata.pegasus.txt');out.mameMeta=await text(await sub('ROMs','mame'),'metadata.pegasus.txt');
    await put(await sub('ROMs','fbneo'),'metadata.pegasus.txt',out.fbMeta+'# my own note\\n');$('clearBtn').click();choose('goodfb');out.again=[titles.length,(await write())[1]];stop();
    out.fbMeta2=await text(await sub('ROMs','fbneo'),'metadata.pegasus.txt');return out`);
  assert.deepEqual(r.titles,[]);assert.equal(r.title,'Games added',r.text);
  assert.equal(r.text,`4 games added to the Pegasus menu (4 arcade games listed in all). 5 zips copied. 0 logos found; 3 without a logo show their title instead. 4 control pictures made (panel.png). 1 picture you added yourself was kept. Menu order saved for Arcade.`);
  assert.deepEqual(r.top,['README.txt','ROMs/','SonicCab/','SonicRetroARCH-manager/','SonicUpdate.state','cabinet-kit/']);assert.ok(r.same,'Team Encoder files changed');
  assert.deepEqual(r.fb,['clonefb.zip','goodfb.zip','media/','metadata.pegasus.txt','mine.zip','neogame.zip','neogeo.zip']);assert.deepEqual(r.mame,['media/','metadata.pegasus.txt','robotron.zip']);
  assert.ok(r.zip);assert.equal(r.mine,'my own zip');assert.deepEqual(r.pics,['other','ours','none','ours','none']);
  assert.ok(r.fbMeta.startsWith(joinedHead(FBHEAD)+'\n# SonicRetroARCH arcade start'),r.fbMeta);assert.ok(r.mameMeta.startsWith(joinedHead(MAMEHEAD)+'\n# SonicRetroARCH arcade start'),r.mameMeta);
  assert.match(r.fbMeta,/\ncollection: Arcade\nignore-files:\n {2}neogeo\.zip\n\ngame: Good Game\nfile: goodfb\.zip\nsort-by: 0001\ndeveloper: Maker\nrelease: 1990\nplayers: 2\ndescription: FinalBurn Neo\. Buttons left to right: Button 3, Punch, Kick\.\n\ngame: Good Game \(clone\)\nfile: clonefb\.zip\nsort-by: 0002\n/);
  // No ratings here, so A to Z; the user's own zip (mine.zip), already on the USB without an entry, gets a short one with its place.
  assert.match(r.fbMeta,/sort-by: 0002\n(?:.+\n){4}\ngame: mine\nfile: mine\.zip\nsort-by: 0003\n\ngame: Neo Game\nfile: neogame\.zip\nsort-by: 0004\n(?:.+\n){3}description: FinalBurn Neo\. Buttons left to right: Bomb, Shoot, Jump\.\n\n# SonicRetroARCH arcade end\n$/);
  assert.match(r.mameMeta,/game: Robotron\nfile: robotron\.zip\nsort-by: 0005\ndeveloper: Williams\nrelease: 1982\nplayers: 1\ndescription: MAME 2003-Plus\. Two sticks: Player 2's stick aims and fires\. Buttons left to right: none\.\n/);
  assert.equal(r.again[0],0);assert.match(r.again[1],/^1 game added to the Pegasus menu \(3 arcade games listed in all\)\. 0 zips copied, 1 already there\./);
  assert.equal(r.fbMeta2,r.fbMeta+'# my own note\n');
});
// An arcade folder's header once all arcade folders are one Pegasus system.
const joinedHead=(h,key)=>{const o=h.replace(/^collection:.*?(\r?)$/m,'collection: Arcade$1').replace(/^shortname:.*?(\r?)$/m,'shortname: arcade$1').replace(/^extensions:/m,'x-extensions:');return key?o.replace(/^sort-by:.*?(\r?)$/m,`sort-by: ${key}$1`):o};
const changed=(before,after)=>Object.keys(after).filter(p=>before[p]!==after[p]).sort();
test('arcade: MAME 2010 is the last resort, and only offered when a kit has it',async()=>{
  await usb();const r=await run(`${arcadeSetup()}for(const [n,f] of Object.entries(${JSON.stringify(M10ROMS)}))await put(roms,n+'.zip',await make(f));await rescan('.arcade-row[data-name="m10game"],.tab');
    const out={};tick('fitsOnly',false);out.none=rows().filter(r=>/^m10/.test(r));out.status=$('listsStatus').textContent;
    await serveKit(await make({'SonicUpdate.state':'KIT STATE','cabinet-kit/kit.txt':'202612161-6d6001223d6e',...${JSON.stringify(CORES)},'cabinet-kit/cores/mame2010_libretro_android.so':'core','ROMs/fbneo/metadata.pegasus.txt':${JSON.stringify(FBHEAD)},'ROMs/mame/metadata.pegasus.txt':${JSON.stringify(MAMEHEAD)},'ROMs/mame2010/metadata.pegasus.txt':${JSON.stringify(M10HEAD)}}));
    $('usbBtn').click();await until(()=>/^FinalBurn Neo, MAME 2003-Plus, MAME 2010\\.$/.test($('usbInfo').textContent));out.kit=rows().filter(r=>/^(m10|goodfb)/.test(r));tick('fitsOnly',true);
    const stop=answer([true,false]);choose('m10game');choose('goodfb');const [,text]=await write();stop();out.titles=titles;out.text=text;
    const after=await snapshot();out.top=Object.keys(after).filter(p=>!p.slice(0,-1).includes('/')).sort();out.m10=Object.keys(after).filter(p=>p.startsWith('ROMs/mame2010/')&&!p.includes('/media/')).sort();out.meta=after['ROMs/mame2010/metadata.pegasus.txt'];return out`);
  assert.match(r.status,/MAME 2003-Plus: 2 sets \(saved 2026-12-17\), the list is incomplete upstream\. MAME 2010: 6 sets \(saved 2026-12-17\)\.$/);
  assert.deepEqual(r.none,['m10clone | needs m10parent.zip (for MAME 2010) | needs m10parent.zip (for MAME 2010)','m10game | MAME 2010 only: not on this USB | fits only MAME 2010, which needs a stick that has it',
    'm10dual | MAME 2010 only: not on this USB | fits only MAME 2010, which needs a stick that has it','m10wrong | wrong romset version (MAME 2010 needs MAME 0.139 sets) | wrong romset version (MAME 2010 needs MAME 0.139 sets)']);
  assert.deepEqual(r.kit,['goodfb | FinalBurn Neo ✓','m10game | MAME 2010 ✓ · loads slower','m10clone | needs m10parent.zip (for MAME 2010) | needs m10parent.zip (for MAME 2010)',
    "m10dual | MAME 2010 ✓ · loads slower | two sticks: MAME 2010 has not been checked with Player 2's stick, so two-stick games use MAME 2003-Plus only",'m10wrong | wrong romset version (MAME 2010 needs MAME 0.139 sets) | wrong romset version (MAME 2010 needs MAME 0.139 sets)']);
  assert.deepEqual(r.titles,[]);assert.match(r.text,/^2 games added to the Pegasus menu \(2 arcade games listed in all\)\. 2 zips copied\./);
  assert.deepEqual(r.top,['ROMs/','SonicCab/','SonicRetroARCH-manager/','SonicUpdate.state','cabinet-kit/']);assert.deepEqual(r.m10,['ROMs/mame2010/','ROMs/mame2010/m10game.zip','ROMs/mame2010/metadata.pegasus.txt']);
  assert.ok(r.meta.startsWith(joinedHead(M10HEAD)+'\n# SonicRetroARCH arcade start'),r.meta);
  assert.match(r.meta,/\ncollection: Arcade\n\ngame: MAME 2010 Game\nfile: m10game\.zip\nsort-by: 0002\ndeveloper: Maker\nrelease: 1990\nplayers: 2\ndescription: MAME 2010\. Buttons left to right: Button 2, Button 1\.\n\n# SonicRetroARCH arcade end\n$/);
});
// NAOMI: Flycast plays the games of its own list, out of ROMs/naomi, with a menu of their own. Real set names, made-up contents.
const NGAME=(t,r,buttons,more={})=>({...game(t,r.map(crc),{y:'',m:'',o:'naomi',z:'naomi',...(buttons?{i:[2,buttons,'joy8way'],l:['Shot','Change','']}:{})}),...more});
const NAOMI_LISTS=structuredClone(LISTS);NAOMI_LISTS.flycast={name:'Flycast',saved:'2026-12-30',complete:true,games:{naomi:game('naomi BIOS',[crc('NBIOS 1'),crc('NBIOS 2')],{b:1}),naomi2:game('naomi2 BIOS',[crc('N2BIOS')],{b:1}),
  ikaruga:NGAME('Ikaruga',['PIC'],2,{d:[['gdl-0010','',1]]}),mvsc2:NGAME('Marvel vs. Capcom 2 (Export)',['MVS A','MVS B'],6),mvsc2u:NGAME('Marvel vs. Capcom 2 (USA)',['MVS U','MVS B'],6,{c:'mvsc2',o:'mvsc2'}),doa2m:NGAME('Dead or Alive 2',['DOA'],3,{l:['Free','Punch','Kick']}),
  pstone:NGAME('Power Stone',['PST'],3),cleoftp:NGAME('Cleopatra Fortune Plus',['CLEO'],2,{d:[['gdl-0012','',1]]}),vf4cart:NGAME('Virtua Fighter 4',['VF4'],3,{o:'naomi2',z:'naomi2'}),crzytaxi:NGAME('Crazy Taxi',['TAXI'],0,{i:[2,0,'wheel']}),qmegamis:NGAME('Quiz',['QUIZ'],0),csmash:NGAME('Cosmic Smash',['CSM'],2)}};
Object.assign(NAOMI_LISTS.mame2010.games,{ikaruga:game('Ikaruga (GDL-0010)',[crc('PIC')],{y:'2001',m:'Treasure',w:0,i:[2,2,'joy8way']})});
const NAOMI_ROMS={ikaruga:{'317.pic':'PIC'},mvsc2:{'a':'MVS A','b':'MVS B'},mvsc2u:{'u':'MVS U'},doa2m:{'d':'DOA'},pstone:{'p':'PST'},cleoftp:{'c':'CLEO'},vf4cart:{'v':'VF4'},crzytaxi:{'t':'TAXI'},qmegamis:{'q':'QUIZ'},csmash:{'x':'OLD CSM'}};
const FLYCORE={'cabinet-kit/cores/flycast_libretro_android.so':'core','cabinet-kit/cores/mame2010_libretro_android.so':'core','ROMs/mame2010/metadata.pegasus.txt':M10HEAD,'ROMs/sonic/metadata.pegasus.txt':'collection: Sonic Arcade\nshortname: sonic\nsort-by: 00\n\ngame: Sonic\nfile: sonic.txt\n'};
const sorted=(t,n)=>t.replace(/^(shortname:.*)$/m,`$1\nsort-by: ${n}`),NAOMI_KIT={...BASEKIT,...FLYCORE,'ROMs/fbneo/metadata.pegasus.txt':sorted(FBHEAD,'01'),'ROMs/mame/metadata.pegasus.txt':sorted(MAMEHEAD,'02'),'ROMs/mame2010/metadata.pegasus.txt':sorted(M10HEAD,'03'),'ROMs/nes/metadata.pegasus.txt':'collection: NES\nshortname: nes\nsort-by: 04\nextensions: nes\nlaunch: x\n','ROMs/nes/Mario.nes':'x'};
const naomiSetup=(bios=true)=>`${arcadeSetup(NAOMI_LISTS)}for(const [n,f] of Object.entries(${JSON.stringify(NAOMI_ROMS)}))await put(roms,n+'.zip',await make(f));if(${bios})await put(roms,'naomi.zip',await make({'epr':'NBIOS 2'}));
  const chd=()=>{const b=new Uint8Array(300),v=new DataView(b.buffer);b.set([...'MComprHD'].map(c=>c.charCodeAt(0)));v.setUint32(8,124);v.setUint32(12,5);b[90]=7;return b};await put(await roms.getDirectoryHandle('ikaruga',{create:true}),'gdl-0010.chd',chd());
  web['/usb/naomi']=(u,o)=>{(window.asked??=[]).push(JSON.parse(o.body).entries.map(e=>e.name).sort());return new Response(JSON.stringify(window.optAnswer||{ok:true,written:2}))};
  await rescan('.arcade-row[data-name="ikaruga"],.tab');const note=n=>document.querySelector('.arcade-row[data-name="'+n+'"] .emu-note')?.textContent||'',line=n=>rows().find(x=>x.startsWith(n+' |'))?.replace(note(n),''),row=n=>document.querySelector('.arcade-row[data-name="'+n+'"]');`;
test('NAOMI: Flycast plays the games of its own list, with a warning for more than 3 buttons and for 3D',async()=>{
  await usb();const r=await run(`${naomiSetup()}const out={};tick('fitsOnly',false);out.noKit=line('ikaruga');
    await serveKit(await make(${JSON.stringify(NAOMI_KIT)}));$('usbBtn').click();await until(()=>/^ikaruga \\| Flycast ✓/.test(line('ikaruga')||''));out.info=$('usbInfo').textContent;out.lists=$('listsStatus').textContent;
    const names=${JSON.stringify([...Object.keys(NAOMI_ROMS),'naomi'])};out.rows=Object.fromEntries(names.map(n=>[n,line(n)]));out.notes=Object.fromEntries(names.map(n=>[n,note(n)]));out.small=row('ikaruga').querySelector('small').textContent;out.select=!!row('ikaruga').querySelector('select');out.neo=options('goodfb');out.tab=$('tabInfo').textContent;
    out.can=names.filter(n=>row(n).querySelector('.allow'));out.loud=row('mvsc2').querySelector('.too-many')?.textContent;row('mvsc2').querySelector('.allow').click();await until(()=>/allowed/.test($('toast').textContent));out.allowed=[line('mvsc2'),row('mvsc2').querySelector('.allowed').textContent,note('mvsc2')];
    tick('fitsOnly',true);out.fits=rows().map(x=>x.split(' | ')[0]);return out`);
  assert.equal(r.noKit,'ikaruga | Flycast only: not on this USB | fits only Flycast, which needs a stick that has it','not MAME 2010, which has the set but cannot play it');
  assert.equal(r.info,'FinalBurn Neo, MAME 2003-Plus, MAME 2010, Flycast.');assert.match(r.lists,/Flycast: 12 sets \(saved 2026-12-30\)\./);
  assert.equal(r.rows.ikaruga,'ikaruga | Flycast ✓');assert.equal(r.rows.mvsc2,'mvsc2 | Flycast ✓ | uses 6 buttons');assert.equal(r.rows.mvsc2u,'mvsc2u | Flycast ✓ | uses 6 buttons','a clone takes the rest from its parent\'s zip');assert.equal(r.rows.doa2m,'doa2m | Flycast ✓');
  assert.equal(r.rows.cleoftp,'cleoftp | needs disk gdl-0012.chd | needs disk gdl-0012.chd');assert.equal(r.rows.vf4cart,'vf4cart | will not start without naomi2.zip');assert.equal(r.rows.crzytaxi,'crzytaxi | Flycast ✓ | needs a steering wheel');assert.equal(r.rows.qmegamis,'qmegamis | Flycast ✓ | controls unknown');
  assert.equal(r.rows.csmash,'csmash | wrong romset version | wrong romset version');assert.equal(r.rows.naomi,'naomi | BIOS: copied when a game needs it');
  assert.equal(r.notes.doa2m,'Tried on a cabinet: slow, at about 62% of full speed. It is a 3D game.');assert.equal(r.notes.pstone,'Probably 3D: may run slowly on the cabinet. Not tried.');assert.equal(r.notes.vf4cart,'NAOMI 2 with heavy 3D: probably too slow for the cabinet. Not tried.');assert.equal(r.notes.cleoftp,'','flat');assert.match(r.notes.ikaruga,/plays well/);assert.match(r.notes.mvsc2u,/about full speed/);
  assert.match(r.small,/^ikaruga\.zip · .* \+ ikaruga\/gdl-0010\.chd · .* · 2 players · 2 buttons · 2001 · Treasure/,'year and maker from the MAME list');assert.equal(r.select,false,'only one emulator can play it');assert.ok(!r.neo.some(o=>/Flycast/.test(o)),r.neo);assert.match(r.tab,/NAOMI games use Flycast\./);
  assert.equal(r.loud,'6 buttons');assert.ok(r.can.includes('mvsc2')&&!r.can.includes('ikaruga')&&!r.can.includes('csmash'),r.can);assert.deepEqual(r.allowed,['mvsc2 | Flycast ✓','Allowed by you. The list says: uses 6 buttons.','Tried on a cabinet: about full speed.']);
  for(const n of ['ikaruga','mvsc2','doa2m','pstone','goodfb'])assert.ok(r.fits.includes(n),n);for(const n of ['cleoftp','crzytaxi','csmash'])assert.ok(!r.fits.includes(n),n);
});
test('NAOMI: writing copies the games, disks and naomi.zip, and makes a menu right after Arcade that the cabinet reads',async()=>{
  await usb();const r=await run(`${naomiSetup()}const out={},tabs=()=>[...$('orderTabs').children].filter(b=>b.id.startsWith('order-')).map(b=>b.id.slice(6)),list='ROMs/sonic/sra-naomi.metadata.pegasus.txt';await serveKit(await make(${JSON.stringify(NAOMI_KIT)}));$('usbBtn').click();await until(()=>/^ikaruga \\| Flycast ✓/.test(line('ikaruga')||''));
    await until(()=>$('order-nes'));choose('goodfb');choose('ikaruga');choose('doa2m');await until(()=>$('order-naomi'));out.before=tabs();out.first=await write();let s=await snapshot();out.files=Object.keys(s).filter(p=>p.startsWith('ROMs/naomi/')&&!p.endsWith('/')&&!p.includes('/media/')).sort();out.home=s['ROMs/naomi/metadata.pegasus.txt'];out.list=s[list];out.asked=[...asked];out.after=tabs();out.kit=[s['ROMs/sonic/metadata.pegasus.txt'],Object.keys(s).filter(p=>p.startsWith('bios/')).length];
    out.panel=!!s['ROMs/naomi/media/ikaruga/panel.png'];out.fb=s['ROMs/fbneo/metadata.pegasus.txt'];out.m10=Object.keys(s).filter(p=>/^ROMs\\/mame2010\\/.*zip$/.test(p));
    // The same again changes nothing; another game joins; a star and a moved menu; the settings cannot be written.
    $('checkBtn').click();await until(()=>!$('checkResult').classList.contains('hidden'));out.check=[...document.querySelectorAll('#checkResult .check-line')].filter(l=>['bad','warn'].includes(l.dataset.level)).map(l=>l.textContent);
    window.optAnswer={ok:false,error:'no stick'};choose('ikaruga');choose('doa2m');choose('goodfb');choose('pstone');const [,t]=await write();out.second=t;s=await snapshot();out.list2=s[list];
    $('order-naomi').click();await wait(150);$('order-naomi').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true}));await wait(100);choose('pstone');out.moved=tabs();await write();s=await snapshot();out.key=[/^sort-by: (.*)$/m.exec(s['ROMs/naomi/metadata.pegasus.txt'])[1],/^sort-by: (.*)$/m.exec(s[list])[1],/^sort-by: (.*)$/m.exec(s['ROMs/nes/metadata.pegasus.txt'])[1]];return out`);
  assert.deepEqual(r.before.slice(r.before.indexOf('arcade'),r.before.indexOf('arcade')+3),['arcade','naomi','nes']);assert.deepEqual(r.after,r.before,'the same place on the stick');
  assert.match(r.first[1],/^3 games added to the Pegasus menu/);assert.match(r.first[1],/3 zips.*1 disk image|4 zips and 1 disk image copied/);assert.match(r.first[1],/The faster settings for NAOMI games are on the stick\./);
  assert.deepEqual(r.files,['ROMs/naomi/doa2m.zip','ROMs/naomi/ikaruga.zip','ROMs/naomi/ikaruga/gdl-0010.chd','ROMs/naomi/metadata.pegasus.txt','ROMs/naomi/naomi.zip']);assert.deepEqual(r.m10,[]);assert.equal(r.kit[0],FLYCORE['ROMs/sonic/metadata.pegasus.txt'],'the Sonic menu stays');assert.equal(r.kit[1],0,'nothing in bios/');
  assert.equal(r.asked.length,1);assert.ok(r.asked[0].includes('ROMs')&&r.asked[0].includes('cabinet-kit'));
  assert.match(r.home,/^collection: NAOMI\nshortname: naomi\nsort-by: 01 naomi\nextensions: zip\nlaunch: am start\n  -n com\.retroarch/);assert.match(r.home,/ignore-files:\n  naomi\.zip\n/);assert.match(r.home,/file: doa2m\.zip/);assert.doesNotMatch(r.home,/assets\./);
  assert.match(r.list,/^# NAOMI: .*\ncollection: NAOMI\nshortname: naomi\nsort-by: 01 naomi\nlaunch: am start\n  -n com\.retroarch\/\.browser\.retroactivity\.RetroActivityFuture\n  -e ROM \{file\.path\}\n  -e LIBRETRO \/data\/data\/com\.retroarch\/cores\/flycast_libretro_android\.so\n  -e CONFIGFILE .*\n  -e QUITFOCUS\n(?:  --activity-.*\n){3}\ngame: /);
  assert.doesNotMatch(r.list,/extensions|ignore-files|SonicRetroARCH arcade/,'no file types and nothing hidden: ROMs/sonic has other files');assert.deepEqual([...r.list.matchAll(/^file: (.*)$/gm)].map(m=>m[1]).sort(),['../naomi/doa2m.zip','../naomi/ikaruga.zip']);
  assert.match(r.list,/game: Ikaruga\nfile: \.\.\/naomi\/ikaruga\.zip\nsort-by: 000\d\ndeveloper: Treasure\nrelease: 2001\nplayers: 2\ndescription: Flycast\. Buttons left to right: Shot, Change\./);assert.match(r.list,/description: Flycast\. Buttons left to right: Kick, Free, Punch\./,'blue, orange, red');
  assert.equal(r.panel,true);assert.match(r.list,/assets\.panel: \.\.\/naomi\/media\/ikaruga\/panel\.png/);assert.match(r.fb,/\ncollection: Arcade\n/);assert.deepEqual(r.check.filter(t=>!/apps\/2-Pegasus\.apk/.test(t)),[],'only the apps this made-up stick does not have');
  assert.match(r.second,/The faster settings for NAOMI games could not be written, so these games run slower: no stick/);assert.equal([...r.list2.matchAll(/^game:/gm)].length,3);
  assert.ok(r.moved.indexOf('naomi')>r.moved.indexOf('nes'),r.moved);assert.equal(r.key[0],r.key[1]);assert.match(r.key[0],/^\d\d$/);assert.ok(r.key[0]>r.key[2]);
});
test('NAOMI: without naomi.zip a game says so; a deleted game leaves the menu, and the last one takes the menu with it',async()=>{
  await usb();const r=await run(`${naomiSetup(false)}${ARRANGE_HELPERS}const out={},list='ROMs/sonic/sra-naomi.metadata.pegasus.txt';await serveKit(await make(${JSON.stringify(NAOMI_KIT)}));$('usbBtn').click();await until(()=>/^doa2m \\|/.test(line('doa2m')||'')&&!/only/.test(line('doa2m')));
    out.need=[line('doa2m'),row('doa2m').dataset.group,note('doa2m')];out.button=[...document.querySelectorAll('.add-bios')].map(b=>b.dataset.bios);await put(roms,'naomi.zip',await make({'epr':'SOMETHING ELSE'}));await rescan('.arcade-row[data-name="doa2m"]');out.wrong=line('doa2m');await put(roms,'naomi.zip',await make({'epr':'NBIOS 1'}));await rescan('.arcade-row[data-name="doa2m"]');out.ok=line('doa2m');
    choose('doa2m');choose('ikaruga');await write();out.two=[...(await snapshot())[list].matchAll(/^file: (.*)$/gm)].map(m=>m[1]).sort();
    const drop=async t=>{$('order-naomi').click();await wait(150);pick(t);$('orderRemoveBtn').click();await wait(100);const stop=answer([true]);const x=await write();stop();return x};
    // Games that are ticked in step 3 cannot be removed.
    choose('doa2m');choose('ikaruga');await wait(100);$('order-naomi').click();await wait(200);out.slots=slots();if(!slot('Dead or Alive 2'))return out;out.gone=await drop('Dead or Alive 2');let s=await snapshot();out.one=[...s[list].matchAll(/^file: (.*)$/gm)].map(m=>m[1]);await drop('Ikaruga');s=await snapshot();out.left=Object.keys(s).filter(p=>p.startsWith('ROMs/naomi/')&&!p.endsWith('/')).sort();out.list=list in s;out.tab=!!$('order-naomi');return out`);
  assert.deepEqual(r.need,['doa2m | will not start without naomi.zip','need','Tried on a cabinet: slow, at about 62% of full speed. It is a 3D game.']);assert.deepEqual(r.button,['naomi','naomi2']);assert.equal(r.wrong,'doa2m | will not start without naomi.zip');assert.equal(r.ok,'doa2m | Flycast ✓');assert.deepEqual(r.two,['../naomi/doa2m.zip','../naomi/ikaruga.zip']);
  assert.deepEqual(r.slots,['Dead or Alive 2','Ikaruga']);assert.match(r.gone[1],/^1 game deleted from the USB/);assert.deepEqual(r.one,['../naomi/ikaruga.zip']);assert.deepEqual(r.left,['ROMs/naomi/metadata.pegasus.txt','ROMs/naomi/naomi.zip'],'the disk goes too');assert.deepEqual([r.list,r.tab],[false,false]);
});
// Per-game emulator choice: "both" fits FinalBurn Neo and MAME 2003-Plus; goodfb has a wrong version for MAME 2003-Plus.
const CHOICE_LISTS=structuredClone(LISTS);Object.assign(CHOICE_LISTS.fbneo.games,{both:game('Both Game',[crc('ROM BOTH')])});
Object.assign(CHOICE_LISTS.mame2003plus.games,{both:game('Both Game',[crc('ROM BOTH')],{i:[2,2,'joy8way']}),goodfb:game('Good Game',[crc('OTHER A')],{i:[2,3,'joy8way']})});
test('emulator choice: only emulators whose checks pass, moving a game between folders, and the two-stick note',async()=>{
  await usb();const r=await run(`${arcadeSetup(CHOICE_LISTS)}await put(roms,'both.zip',await make({'x.bin':'ROM BOTH'}));await rescan('.arcade-row[data-name="both"]');
    await serveKit(await make(${JSON.stringify(BASEKIT)}));const out={};out.good=options('goodfb');out.both=options('both');
    emu('goodfb','mame2003plus');out.forced=rows().find(r=>r.startsWith('goodfb'));
    emu('robotron','fbneo');out.dual=[rows().find(r=>r.startsWith('robotron')),document.querySelector('.arcade-row[data-name="robotron"] .emu-note')?.textContent];emu('robotron','');
    emu('both','mame2003plus');out.picked=rows().find(r=>r.startsWith('both'));choose('both');const stop=answer([true,false]);out.first=(await write())[1];let s=await snapshot();
    out.mame1=s['ROMs/mame/metadata.pegasus.txt'];out.in1=Object.keys(s).filter(p=>/both\\.zip$/.test(p));
    emu('both','');out.back=rows().find(r=>r.startsWith('both'));out.second=(await write())[1];stop();s=await snapshot();
    out.mame2=s['ROMs/mame/metadata.pegasus.txt'];out.fb2=s['ROMs/fbneo/metadata.pegasus.txt'];out.in2=Object.keys(s).filter(p=>/both\\.zip$/.test(p));return out`);
  assert.deepEqual(r.good,['Automatic (FinalBurn Neo)','FinalBurn Neo','x MAME 2003-Plus (wrong romset version for MAME 2003-Plus)','x MAME 2010 (MAME 2010 is not on this USB)']);
  assert.deepEqual(r.both,['Automatic (FinalBurn Neo)','FinalBurn Neo','MAME 2003-Plus','x MAME 2010 (not in the MAME 2010 list)']);
  assert.equal(r.forced,'goodfb | FinalBurn Neo ✓','a disabled choice was used');
  assert.equal(r.dual[0],'robotron | FinalBurn Neo ✓ · your choice');assert.match(r.dual[1],/Player 2's stick does not aim until it is remapped/);
  assert.equal(r.picked,'both | MAME 2003-Plus ✓ · your choice');assert.deepEqual(r.in1,['ROMs/mame/both.zip']);
  assert.match(r.mame1,/\ngame: Both Game\nfile: both\.zip\n/);assert.match(r.first,/^1 game added/);
  assert.equal(r.back,'both | FinalBurn Neo ✓ · MAME 2003-Plus ✓');assert.deepEqual(r.in2.sort(),['ROMs/fbneo/both.zip','ROMs/mame/both.zip']);
  assert.match(r.fb2,/\ngame: Both Game\nfile: both\.zip\n/);assert.doesNotMatch(r.mame2,/file: both\.zip/);
  assert.ok(r.mame2.startsWith(joinedHead(MAMEHEAD)),r.mame2);assert.match(r.mame2,/\nignore-files:\n {2}both\.zip\n/);
  assert.match(r.second,/Moved to another emulator: Both Game\. The old copy is hidden from the menu and was not deleted; it can be removed: ROMs\/mame\/both\.zip\./);
});

// CHD disk images: tiny made-up CHD headers whose SHA-1 matches a made-up list.
const SHA_A='81d833236e994528d1482979261401b198d1ca53',SHA_B='e7c9291b4648eae0012ea0cc230731ed4987d1d5';
const CHD_LISTS=structuredClone(LISTS);Object.assign(CHD_LISTS.fbneo.games,{kigame:game('Disk Game',[crc('ROM KI')],{d:[['kigame',SHA_A,1]]}),
  kiclone:game('Disk Game (clone)',[crc('ROM KC'),'*'+crc('ROM KI')],{c:'kigame',o:'kigame',d:[['kigame',SHA_A,1]]}),v3game:game('Old CHD Game',[crc('ROM V3')],{d:[['v3game',SHA_B,1],['vhs','',0]]}),
  nodisk:game('No Disk',[crc('ROM ND')],{d:[['nodisk',SHA_B,1]]}),baddisk:game('Bad Disk',[crc('ROM BD')],{d:[['baddisk',SHA_A,1]]}),hugegame:game('Huge Disk',[crc('ROM HG')],{d:[['hugegame',SHA_B,1]]})});
const CHD_EXTRA={games:[...EXTRA.games,...['kigame','kiclone','v3game','nodisk','baddisk','hugegame'].map(name=>({name,players:2,buttons:3,joystick:'8way',dual:false,special:[]}))]};
const CHD_ROMS={kigame:{'k.bin':'ROM KI'},kiclone:{'kc.bin':'ROM KC'},v3game:{'v.bin':'ROM V3'},nodisk:{'n.bin':'ROM ND'},baddisk:{'b.bin':'ROM BD'},hugegame:{'h.bin':'ROM HG'}};
test('arcade: CHD disk images are checked by their header, and copied next to the zip',async()=>{
  await usb();const r=await run(`${arcadeSetup(CHD_LISTS,CHD_EXTRA)}
    // Header layout from MAME's chd.h: tag, big-endian length and version, SHA-1 at 80 (v3), 48 (v4) or 84 (v5).
    const chd=(version,sha,size=300)=>{const len={3:120,4:108,5:124}[version],at={3:80,4:48,5:84}[version],b=new Uint8Array(Math.max(size,len)),v=new DataView(b.buffer);b.set([...'MComprHD'].map(c=>c.charCodeAt(0)));v.setUint32(8,len);v.setUint32(12,version);for(let i=0;i<20;i++)b[at+i]=parseInt(sha.slice(i*2,i*2+2),16);b[b.length-1]=7;return new Blob([b])};
    for(const [n,f] of Object.entries(${JSON.stringify(CHD_ROMS)}))await put(roms,n+'.zip',await make(f));
    const folder=n=>roms.getDirectoryHandle(n,{create:true});
    await put(await folder('kigame'),'kigame.chd',chd(5,'${SHA_A}',70<<20));await put(await folder('v3game'),'v3game.chd',chd(3,'${SHA_B}'));await put(await folder('baddisk'),'baddisk.chd',chd(5,'${SHA_B}'));
    await put(await folder('hugegame'),'hugegame.chd',chd(4,'${SHA_B}'));await put(await folder('nodisk'),'other.chd',chd(5,'${SHA_B}'));
    // No real 5 GB file: the CHD reports that size.
    const gf=FileSystemFileHandle.prototype.getFile;FileSystemFileHandle.prototype.getFile=async function(){const f=await gf.call(this);if(this.name==='hugegame.chd')Object.defineProperty(f,'size',{value:5e9});return f};
    await rescan('.arcade-row[data-name="kigame"]');const out={};
    tick('fitsOnly',false);out.rows=rows().filter(r=>/^(ki|v3|nodisk|baddisk|huge)/.test(r));out.detail=document.querySelector('.arcade-row[data-name="kiclone"] small').textContent;tick('fitsOnly',true);
    await serveKit(await make(${JSON.stringify(BASEKIT)}));
    for(const n of ['kigame','kiclone','v3game'])choose(n);out.count=$('tabCount').textContent;
    const seen=[],watch=new MutationObserver(()=>seen.push($('writeStatus').textContent));watch.observe($('writeStatus'),{childList:true,characterData:true,subtree:true});
    const stop=answer([true,false]);out.text=(await write())[1];watch.disconnect();
    out.progress=seen.filter(t=>/kigame\\/kigame\\.chd: .* of 70\\.0 MB/.test(t)).length>0;
    const after=await snapshot();out.fb=Object.keys(after).filter(p=>p.startsWith('ROMs/fbneo/')&&!p.includes('/media/')).sort();
    const usbFile=async(...p)=>{let d=drive;const n=p.pop();for(const x of p)d=await d.getDirectoryHandle(x);return (await d.getFileHandle(n)).getFile()};
    const same=async(a,b)=>{const x=new Uint8Array(await a.arrayBuffer()),y=new Uint8Array(await b.arrayBuffer());return x.length===y.length&&x.every((v,i)=>v===y[i])};
    out.copies=[await same(await usbFile('ROMs','fbneo','kigame','kigame.chd'),await (await (await folder('kigame')).getFileHandle('kigame.chd')).getFile()),await same(await usbFile('ROMs','fbneo','v3game','v3game.chd'),await (await (await folder('v3game')).getFileHandle('v3game.chd')).getFile())];
    $('clearBtn').click();choose('kigame');out.again=(await write())[1];stop();return out`);
  assert.deepEqual(r.rows,['kigame | FinalBurn Neo ✓','kiclone | FinalBurn Neo ✓','v3game | FinalBurn Neo ✓','baddisk | wrong disk version (baddisk.chd) | wrong disk version (baddisk.chd)',
    'hugegame | hugegame.chd is over 4 GB, too big for a FAT32 USB | hugegame.chd is over 4 GB, too big for a FAT32 USB','nodisk | needs disk nodisk.chd | needs disk nodisk.chd']);
  assert.match(r.detail,/^kiclone\.zip · .+ \+ kigame\/kigame\.chd · 70\.0 MB · /);
  assert.match(r.count,/^3 games selected · 70\.0 MB \(with 2 disk images\)$/);
  assert.match(r.text,/^3 games added to the Pegasus menu \(3 arcade games listed in all\)\. 3 zips and 2 disk images copied\./);assert.ok(r.progress,'no progress for the big disk image');
  assert.deepEqual(r.fb,['ROMs/fbneo/','ROMs/fbneo/kiclone.zip','ROMs/fbneo/kigame.zip','ROMs/fbneo/kigame/','ROMs/fbneo/kigame/kigame.chd','ROMs/fbneo/metadata.pegasus.txt','ROMs/fbneo/v3game.zip','ROMs/fbneo/v3game/','ROMs/fbneo/v3game/v3game.chd']);
  assert.deepEqual(r.copies,[true,true]);assert.match(r.again,/^1 game added to the Pegasus menu \(3 arcade games listed in all\)\. 0 zips copied, 2 already there\./);
});
test('arcade: control pictures use the 19" template with the kit\'s button hints',async()=>{
  await usb();const r=await run(`${arcadeSetup()}
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){texts.push(String(t));return fill.call(this,t,...a)};
    const pixels=async blob=>{const b=await createImageBitmap(blob),c=document.createElement('canvas');c.width=1280;c.height=1024;const x=c.getContext('2d');x.drawImage(b,0,0);return [x.getImageData(0,0,1280,1024).data,b.width,b.height]};
    const differ=(a,b,from,to)=>{let n=0;for(let i=from*row;i<to*row;i++)if(Math.abs(a[i]-b[i])>2)n++;return n},row=1280*4;
    const [template]=await pixels(await (await fetch('/templates/panel.png')).blob());
    await serveKit(await make(${JSON.stringify(BASEKIT)}));const stop=answer([true,false]);choose('goodfb');await write();stop();
    const media=await (await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('fbneo')).getDirectoryHandle('media')).getDirectoryHandle('goodfb');
    const [arcade,w,h]=await pixels(await (await media.getFileHandle('panel.png')).getFile());
    const drawn=texts.length;await put(await drive.getDirectoryHandle('cabinet-kit'),'kit.txt','202612191-x');$('completeDoneBtn').click();const stop2=answer([]);await write();stop2();
    const newHints=texts.splice(drawn).filter(t=>/^-$|MENU|QUIT/.test(t));
    return {size:[w,h],hints:texts.filter(t=>/^-$|MENU|QUIT/.test(t)),newHints,labels:texts.filter(t=>/PUNCH|KICK|BUTTON 3/.test(t)).length,same:texts.includes('2P: SAME AS 1P'),
      band:differ(arcade,template,815,900),hintRows:differ(arcade,template,995,1015),panelTop:differ(arcade,template,224,450)}`);
  assert.deepEqual(r.size,[1280,1024]);assert.deepEqual(r.hints,['-','HOLD 1P + 2P FOR 3 SEC: MENU','-','QUIT GAME: 2P TWICE'],'a USB with an older kit gets that kit\'s hints');assert.deepEqual(r.newHints,['-','HOLD 1P FOR 2 SEC: GAME MENU','-','HOLD 1P + 2P FOR 3 SEC: QUIT']);assert.equal(r.labels,6,'button labels not drawn for both players');
  assert.ok(!r.same,'a two-player game got the "same as 1P" note instead of its labels');assert.ok(r.band>5000,`no labels under the panel (${r.band})`);assert.ok(r.hintRows>2000,`no hints in the bottom band (${r.hintRows})`);assert.equal(r.panelTop,0);
});

// The control card: a theme without it gets the card; one that has it is left alone. The theme here is a small stand-in with the lines
// the manager looks for; set SONICRETROARCH_KIT_THEME to the path of a real kit's theme.qml to run the same test with that file.
const THEME_AT='pegasus-frontend/themes/oneup/';
const KIT_THEME=process.env.SONICRETROARCH_KIT_THEME?readFileSync(process.env.SONICRETROARCH_KIT_THEME,'utf8'):`import QtQuick 2.0
import QtMultimedia 5.9
// A stand-in theme for the tests.
FocusScope {
    id: root
    property var collection: api.collections.get(0)
    property int gameIndex: 0
    property int gameCount: collection ? collection.games.count : 0
    function launch() { collection.games.get(gameIndex).launch(); }
    Keys.onPressed: {
        if (event.key === Qt.Key_Left) { gameIndex--; event.accepted = true; }
    }
    Text { text: "stand-in" }
    Audio { id: bgm; source: "music.mp3" }
}
`;
const PAGE=readFileSync(join(ROOT,'app','index.html'),'utf8').replace(/\r\n/g,'\n');
const CARD=new Function(`${PAGE.slice(PAGE.indexOf("const THEME_DIR="),PAGE.indexOf('// Adds the card to'))};return {block:THEME_BLOCK,key:THEME_KEY_LINE}`)();
const PATCHED_THEME=(()=>{const n=KIT_THEME.includes('\r\n')?'\r\n':'\n',[top,rest]=KIT_THEME.split(`    Keys.onPressed: {${n}`),[mid,end]=rest.split('    Audio { id: bgm;');
  return `${top}    Keys.onPressed: {${n}${CARD.key}${n}${mid}${CARD.block.join(n)}${n}${n}    Audio { id: bgm;${end}`})();
test('control card: a kit theme gets the card once and keeps a copy; a theme that has it and unknown themes are left alone',async()=>{
  assert.ok(!/card/i.test(KIT_THEME),'the theme has card code already');
  const OLD_CARD=PATCHED_THEME.replace(/    \/\/ SonicRetroARCH control card start[\s\S]*?control card end/,'    // SonicRetroARCH control card start\n    property string cardPanel: ""\n    // SonicRetroARCH control card end')
    .replace(CARD.key,'        cardWait(); if (api.keys.isAccept(event)) cardTimer.stop(); // SonicRetroARCH control card: any key hides the card first');
  assert.notEqual(OLD_CARD,PATCHED_THEME);
  await usb();const r=await run(`${arcadeSetup()}
    await serveKit(await make({...${JSON.stringify(BASEKIT)},'${THEME_AT}theme.qml':${JSON.stringify(KIT_THEME)}}));
    const theme=async()=>{const s=await snapshot();return [s['${THEME_AT}theme.qml'],s['${THEME_AT}theme.qml.original']]},go=async()=>{$('clearBtn').click();choose('goodfb');return write()};
    const out={};const stop=answer([true,false]);out.first=await go();stop();out.a=await theme();out.second=await go();out.b=await theme();
    const dir=await (await (await drive.getDirectoryHandle('pegasus-frontend')).getDirectoryHandle('themes')).getDirectoryHandle('oneup');
    await put(dir,'theme.qml','import QtQuick 2.0\\nItem { }\\n');out.unknown=await go();out.c=await theme();
    await put(dir,'theme.qml',${JSON.stringify(KIT_THEME)});await put(dir,'theme.qml.original','MY OWN COPY');out.fourth=await go();out.d=await theme();
    $('arcadePanels').checked=false;await put(dir,'theme.qml',${JSON.stringify(KIT_THEME)});await go();out.e=await theme();
    $('arcadePanels').checked=true;await dir.removeEntry('theme.qml.original');await put(dir,'theme.qml',${JSON.stringify(PATCHED_THEME)});out.repo=await go();out.f=await theme();
    await put(dir,'theme.qml',${JSON.stringify(OLD_CARD)});await go();out.g=await theme();return out`);
  assert.match(r.first[1],/The menu now shows a game's control picture when you choose it, and any button then starts the game \(the old theme is kept as theme\.qml\.original\)\./);
  const [patched,original]=r.a;assert.equal(original,KIT_THEME);assert.equal(patched,PATCHED_THEME,'the card is not where it belongs');
  assert.deepEqual(r.b,r.a,'a second write changed the theme');assert.doesNotMatch(r.second[1],/menu now shows/);
  assert.equal(r.unknown[0],'Games added, with problems');assert.match(r.unknown[1],/The menu theme on this USB \(pegasus-frontend\/themes\/oneup\/theme\.qml\) is not the one this manager knows, so it was left as it is\./);
  assert.deepEqual(r.c,['import QtQuick 2.0\nItem { }\n',KIT_THEME]);
  assert.equal(r.d[1],'MY OWN COPY');assert.equal(r.d[0],PATCHED_THEME);
  assert.deepEqual(r.e,[KIT_THEME,'MY OWN COPY'],'changed the theme without control pictures');
  assert.equal(r.f[0],PATCHED_THEME,'changed a theme that has the card');assert.equal(r.f[1],null,'kept a copy without a change');assert.doesNotMatch(r.repo[1],/menu now shows|menu theme/);
  assert.equal(r.g[0],PATCHED_THEME,'an older control card was not updated');
});
// The start of a console's menu file as the kit has it: what the manager reads (extensions, launch lines), with the number sort-by gives the system.
const kitHead=(name,short,sort,exts,core)=>`collection: ${name}\nshortname: ${short}\nsort-by: ${sort}\nextensions: ${exts}\nlaunch: am start\n${['-n com.retroarch/.browser.retroactivity.RetroActivityFuture','-e ROM {file.path}',`-e LIBRETRO /data/data/com.retroarch/cores/${core}_libretro_android.so`,'-e CONFIGFILE /storage/emulated/0/RetroArch/kit/retroarch.cfg','-e QUITFOCUS','--activity-clear-task','--activity-clear-top','--activity-no-history'].map(l=>`  ${l}\n`).join('')}`;
// Genesis: the ROMs/megadrive header with both kinds of line ends.
const MD_HEAD=kitHead('Sega Mega Drive','megadrive','01','md, bin, gen, smd','genesis_plus_gx');
for(const [label,head] of [['CRLF',MD_HEAD.replace(/\r?\n/g,'\r\n')],['LF',MD_HEAD.replace(/\r\n/g,'\n')]]){
  const nl=label==='CRLF'?'\r\n':'\n',ORIGINAL=head+`${nl}game: My Own Name${nl}file: Mine.gen${nl}`;
  test(`Genesis: PicoDrive per game is written between the markers and removed again (${label})`,async()=>{
    await usb();const r=await run(`const md=await (await drive.getDirectoryHandle('ROMs',{create:true})).getDirectoryHandle('megadrive',{create:true});
      await put(md,'metadata.pegasus.txt',${JSON.stringify(ORIGINAL)});for(const n of ['Sonic.md','Streets (USA).bin','Mine.gen','._Sonic.md','notes.txt'])await put(md,n,'rom');
      let k=drive;for(const n of ['cabinet-kit','cores'])k=await k.getDirectoryHandle(n,{create:true});await put(k,'picodrive_libretro_android.so','core');
      const text=async()=>(await (await md.getFileHandle('metadata.pegasus.txt')).getFile()).text(),rows=()=>[...document.querySelectorAll('.genesis-row')].map(r=>r.dataset.file+' | '+[...r.querySelector('select').options].map(o=>(o.disabled?'x ':'')+(o.selected?'* ':'')+o.value).join(','));
      const pick=(f,v)=>{const s=document.querySelector('.genesis-row[data-file="'+f+'"] select');s.value=v;s.dispatchEvent(new Event('change'))};
      $('genesisReadBtn').click();await until(()=>document.querySelector('.genesis-row'));const out={rows:rows(),save:$('genesisSaveBtn').disabled};
      pick('Sonic.md','pico');pick('Streets (USA).bin','pico');out.save2=$('genesisSaveBtn').disabled;$('genesisSaveBtn').click();await until(()=>/2 games on PicoDrive/.test($('toast').textContent));await wait(200);
      out.after=await text();out.rows2=rows();out.found=$('genesisFound').textContent;
      pick('Sonic.md','gpgx');$('genesisSaveBtn').click();await until(()=>/1 game on PicoDrive/.test($('toast').textContent));await wait(200);out.one=await text();
      pick('Streets (USA).bin','gpgx');$('genesisSaveBtn').click();await until(()=>/0 games on PicoDrive/.test($('toast').textContent));await wait(200);out.back=await text();
      await k.removeEntry('picodrive_libretro_android.so');$('genesisReadBtn').click();await wait(400);out.nocore=[$('genesisInfo').textContent,rows()];return out`);
    assert.deepEqual(r.rows,['Mine.gen | * gpgx,x pico','Sonic.md | * gpgx,pico','Streets (USA).bin | * gpgx,pico']);assert.equal(r.save,true);assert.equal(r.save2,false);
    assert.ok(r.after.startsWith(ORIGINAL),'the header or the entries outside the markers changed');
    const launch=head.slice(head.indexOf('launch:')).replace('genesis_plus_gx_libretro_android.so','picodrive_libretro_android.so');
    assert.equal(r.after.slice(ORIGINAL.length),`${nl}# SonicRetroARCH Genesis start: the arcade manager writes this part and replaces it each time${nl}${nl}game: Sonic${nl}file: Sonic.md${nl}${launch}${nl}game: Streets (USA)${nl}file: Streets (USA).bin${nl}${launch}${nl}# SonicRetroARCH Genesis end${nl}`);
    for(const f of ['Sonic.md','Streets (USA).bin','Mine.gen'])assert.equal(r.after.split(/\r?\n/).filter(l=>l===`file: ${f}`).length,1,`${f} listed more than once`);
    assert.equal((r.after.match(/picodrive_libretro_android\.so/g)||[]).length,2);assert.equal((r.after.match(/genesis_plus_gx_libretro_android\.so/g)||[]).length,1);
    assert.deepEqual(r.rows2,['Mine.gen | * gpgx,x pico','Sonic.md | gpgx,* pico','Streets (USA).bin | gpgx,* pico']);assert.match(r.found,/^2 on PicoDrive · 1 on Genesis Plus GX$/);
    assert.ok(r.one.startsWith(ORIGINAL)&&!r.one.includes('file: Sonic.md')&&r.one.includes('file: Streets (USA).bin'));
    assert.equal(r.back,ORIGINAL,'switching every game back did not give the original file');
    assert.match(r.nocore[0],/Warning: cabinet-kit\/cores\/picodrive_libretro_android\.so is not on this USB/);assert.deepEqual(r.nocore[1],['Mine.gen | * gpgx,x pico','Sonic.md | * gpgx,x pico','Streets (USA).bin | * gpgx,x pico']);
  });
}

// Genesis: the third choice, the cabinet's built-in emulator through the kit's BuiltinLaunchActivity. Offered only when the
// USB's kit lists "builtin-launcher" in cabinet-kit/kit-features.txt, and only for the file types the activity opens (no zip).
for(const [label,head] of [['CRLF',MD_HEAD.replace(/\r?\n/g,'\r\n')],['LF',MD_HEAD.replace(/\r\n/g,'\n')]]){
  const nl=label==='CRLF'?'\r\n':'\n',ORIGINAL=head.replace(/^extensions:.*$/m,'extensions: md, bin, gen, smd, zip, sms');
  test(`Genesis: built-in emulator choice (${label})`,async()=>{
    await usb();const r=await run(`const md=await (await drive.getDirectoryHandle('ROMs',{create:true})).getDirectoryHandle('megadrive',{create:true});
      await put(md,'metadata.pegasus.txt',${JSON.stringify(ORIGINAL)});for(const n of ['Sonic.md','Space Game (USA).gen','Packed.zip','Pocket.sms'])await put(md,n,'rom');
      const kit=await drive.getDirectoryHandle('cabinet-kit',{create:true}),k=await kit.getDirectoryHandle('cores',{create:true});await put(k,'picodrive_libretro_android.so','core');
      const text=async()=>(await (await md.getFileHandle('metadata.pegasus.txt')).getFile()).text(),rows=()=>[...document.querySelectorAll('.genesis-row')].map(r=>r.dataset.file+' | '+[...r.querySelector('select').options].map(o=>(o.disabled?'x ':'')+(o.selected?'* ':'')+o.value).join(','));
      const pick=(f,v)=>{const s=document.querySelector('.genesis-row[data-file="'+f+'"] select');s.value=v;s.dispatchEvent(new Event('change'))};
      const note=f=>document.querySelector('.genesis-row[data-file="'+f+'"] small').textContent,label=f=>document.querySelector('.genesis-row[data-file="'+f+'"] option[value=builtin]')?.textContent;
      const out={};
      $('genesisReadBtn').click();await until(()=>document.querySelector('.genesis-row'));out.nokit=[rows(),$('genesisInfo').textContent,label('Sonic.md')];
      await put(kit,'kit-features.txt','builtin-launcher\\n');$('genesisReadBtn').click();await wait(400);await until(()=>document.querySelector('.genesis-row'));
      out.rows=rows();out.zip=label('Packed.zip');
      pick('Sonic.md','builtin');pick('Space Game (USA).gen','pico');pick('Pocket.sms','builtin');$('genesisSaveBtn').click();
      await until(()=>/on the built-in emulator/.test($('toast').textContent));out.toast=$('toast').textContent;await wait(200);
      out.after=await text();out.rows2=rows();out.found=$('genesisFound').textContent;
      await kit.removeEntry('kit-features.txt');$('genesisReadBtn').click();await wait(400);out.gone=[rows(),note('Sonic.md'),$('genesisSaveBtn').disabled];
      await put(kit,'kit-features.txt','builtin-launcher\\n');$('genesisReadBtn').click();await wait(400);
      pick('Sonic.md','gpgx');pick('Space Game (USA).gen','gpgx');pick('Pocket.sms','gpgx');$('genesisSaveBtn').click();await until(()=>/0 games on PicoDrive/.test($('toast').textContent));await wait(200);out.back=await text();return out`);
    assert.deepEqual(r.nokit[0],['Packed.zip | * gpgx,pico','Pocket.sms | * gpgx,pico','Sonic.md | * gpgx,pico','Space Game (USA).gen | * gpgx,pico']);
    assert.doesNotMatch(r.nokit[1],/built-in/);assert.equal(r.nokit[2],null);
    assert.deepEqual(r.rows,['Packed.zip | * gpgx,pico,x builtin','Pocket.sms | * gpgx,pico,builtin','Sonic.md | * gpgx,pico,builtin','Space Game (USA).gen | * gpgx,pico,builtin']);
    assert.match(r.zip,/zip files cannot use the built-in emulator/);
    assert.equal(r.toast,'Genesis choices saved: 1 game on PicoDrive, 2 on the built-in emulator.');
    assert.ok(r.after.startsWith(ORIGINAL),'the header changed');
    const launch=head.slice(head.indexOf('launch:')).replace('genesis_plus_gx_libretro_android.so','picodrive_libretro_android.so');
    const BUILTIN='launch: am start -n com.arcade/com.cabinet.kit.BuiltinLaunchActivity -e ROM "{file.path}"';
    assert.equal(r.after.slice(ORIGINAL.length),`${nl}# SonicRetroARCH Genesis start: the arcade manager writes this part and replaces it each time${nl}${nl}game: Pocket${nl}file: Pocket.sms${nl}${BUILTIN}${nl}${nl}game: Sonic${nl}file: Sonic.md${nl}${BUILTIN}${nl}${nl}game: Space Game (USA)${nl}file: Space Game (USA).gen${nl}${launch}${nl}# SonicRetroARCH Genesis end${nl}`);
    assert.deepEqual(r.rows2,['Packed.zip | * gpgx,pico,x builtin','Pocket.sms | gpgx,pico,* builtin','Sonic.md | gpgx,pico,* builtin','Space Game (USA).gen | gpgx,* pico,builtin']);
    assert.equal(r.found,'1 on PicoDrive · 2 on the built-in emulator · 1 on Genesis Plus GX');
    assert.deepEqual(r.gone[0],['Packed.zip | * gpgx,pico','Pocket.sms | gpgx,pico,x * builtin','Sonic.md | gpgx,pico,x * builtin','Space Game (USA).gen | gpgx,* pico']);
    assert.match(r.gone[1],/this stick does not have it; goes back to Genesis Plus GX when saved/);assert.equal(r.gone[2],true);
    assert.equal(r.back,ORIGINAL,'switching every game back did not give the original file');
  });
}

// SNES / GBA picker: made-up ROM files (a few bytes of text) and a made-up button list whose CRCs match them. No real ROMs.
const HDR='H'.repeat(512),COPIER_BODY='C'.repeat(1024),ZIP_BODY='Z'.repeat(1024);
const cgame=(text,buttons,more={})=>({buttons_used:buttons.length,buttons,buttons_listed:buttons,labels:Object.fromEntries(buttons.map(b=>[b,`Press ${b}`])),optional:[],select_used:false,fits_3:buttons.length<=3,crc32:[crc(text).toUpperCase()],note:'',source:'test',confidence:'direct',...more});
const CONSOLE_DATA={generated:'2026-12-17',sources:['test data, CC BY-SA 4.0'],rules:'test',systems:{
  snes:{games:{'Hop Hero (USA)':cgame('SNES HOP HERO',['B','Y','A'],{labels:{B:'Jump * Spin attack',Y:'Run / Dash',A:'Spin (hold)'},select_used:true}),
    'Copier Quest (USA)':cgame(COPIER_BODY,['B']),'Name Match (USA)':{...cgame('not this one',['B','A']),crc32:['00000001']},
    'Big Fighter (USA)':cgame('SNES BIG',['B','Y','A','X','L','R']),'Zip Copier (USA)':cgame(ZIP_BODY,['Y','B'])}},
  gba:{games:{'Pocket Run (USA)':cgame('GBA POCKET',['A','B'])}}}};
const CONSOLE_ROMS={'Hop Hero (USA).sfc':'SNES HOP HERO','copier.smc':HDR+COPIER_BODY,'Name Match (USA).sfc':'some other dump','big.sfc':'SNES BIG','Mystery Game.sfc':'MYSTERY','readme.txt':'hello'};
const CONSOLE_ZIPS={'pocket.zip':{'Pocket Run (USA).gba':'GBA POCKET'},'zcopier.zip':{'zc.smc':HDR+ZIP_BODY},'two.zip':{'a.sfc':'A','b.sfc':'B'},'notes.zip':{'readme.txt':'hi'}};
const SNES_HEAD=kitHead('Super Nintendo','snes','02','sfc, smc','snes9x').replace(/\n/g,'\r\n');
const GBA_HEAD=kitHead('Game Boy Advance','gba','08','gba','mgba');
const SNES_ORIGINAL=SNES_HEAD+'\r\ngame: My Own\r\nfile: Mine.sfc\r\n';
// fresh: new ROM folder; otherwise the page was reloaded and finds the USB and ROM folder from before.
const consoleSetup=(fresh=true)=>`const zip=await import('/vendor/zipjs/index.min.js'),make=async files=>{const w=new zip.ZipWriter(new zip.BlobWriter('application/zip'),{level:0});for(const [n,t] of Object.entries(files))await w.add(n,new zip.TextReader(t));return w.close()};
  const o=await navigator.storage.getDirectory();if(${fresh}){try{await o.removeEntry('CROMS',{recursive:true})}catch{}}window.croms=await o.getDirectoryHandle('CROMS',{create:true});
  if(${fresh}){for(const [n,t] of Object.entries(${JSON.stringify(CONSOLE_ROMS)}))await put(croms,n,t);for(const [n,f] of Object.entries(${JSON.stringify(CONSOLE_ZIPS)}))await put(croms,n,await make(f))}
  web['/data/console-button-usage.json']=()=>new Response(JSON.stringify(${JSON.stringify(CONSOLE_DATA)}));
  window.showDirectoryPicker=async o=>o?.id==='sonicretroarch-roms'?croms:drive;
  window.crows=()=>[...document.querySelectorAll('.console-row')].map(r=>r.dataset.file+' | '+r.dataset.group+' | '+(r.querySelector('input').checked?'x':'-')+(r.querySelector('input').disabled?' locked':'')+' | '+r.querySelector('.st').firstChild.textContent+' | '+(/matched by (.+?)(?=Buttons:|Uses Select|Ticked|$)/.exec(r.querySelector('small').textContent)?.[1]?.trim()||'no match'));
  window.answer=list=>{window.titles=[];window.texts=[];const t=setInterval(()=>{if(!$('confirmOverlay').classList.contains('hidden')){titles.push($('confirmTitle').textContent);texts.push($('confirmText').textContent);(list.shift()?$('confirmOk'):$('confirmCancel')).click()}},30);return ()=>clearInterval(t)};
  window.crow=n=>document.querySelector('.console-row[data-file="'+n+'"]');
  window.cmark=(n,v)=>{const s=crow(n).querySelector('select.mark');s.value=v;s.dispatchEvent(new Event('change'))};
  window.cfile=async(...p)=>{let d=drive;const n=p.pop();for(const x of p)d=await d.getDirectoryHandle(x);return (await (await d.getFileHandle(n)).getFile()).text()};
  // Nothing is ticked by the page itself: this ticks every SNES and GBA game that fits.
  window.pickFits=async()=>{for(const t of ['gba','snes'])if($('tab-'+t)){await tab(t);for(const x of [...document.querySelectorAll('.console-row[data-group=fits]')].map(r=>r.dataset.file)){const i=crow(x).querySelector('input');if(!i.checked)i.click()}}};
  window.cwrite=async()=>{$('writeBtn').click();await wait(50);await until(written);return result()};
  window.ctick=async n=>{const sys=/\.(gba|zip)$/.test(n)&&n.startsWith('pocket')?'gba':'snes';await tab(sys);const i=crow(n).querySelector('input');i.checked=!i.checked;i.dispatchEvent(new Event('change'))};
  $('addFolderBtn').click();await until(()=>document.querySelector('#tab-snes')&&!$('addFolderBtn').disabled);await tab('snes');`;
const consoleUsb=`for(const [p,t] of Object.entries({'ROMs/snes/metadata.pegasus.txt':${JSON.stringify(SNES_ORIGINAL)},'ROMs/snes/Mine.sfc':'my own game','ROMs/snes/Mystery Game.sfc':'my own, different file','ROMs/gba/metadata.pegasus.txt':${JSON.stringify(GBA_HEAD)}})){const parts=p.split('/'),n=parts.pop();let d=drive;for(const x of parts)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)}`;
const BUTTONS_FROM="Button names from StrategyWiki, Wikipedia (CC BY-SA 4.0) or the game's manual.";
// Made with 7-Zip from a few bytes of text: a readable list, a packed list (game in a folder, with text files), two games, a console chip, and an arcade set.
const SEVENZIPS={
  "DSP9 (World) (Enhancement Chip).7z":'N3q8ryccAASpCpYZCAAAAAAAAACSAAAAAAAAAEQBcxQBAANjaGlwAAEEBgABCQgABwsBAAEhIQEADAQACAoBu7wpqgAABQEZDAAAAAAAAAAAAAAAABFJAEQAUwBQADkAIAAoAFcAbwByAGwAZAApACAAKABFAG4AaABhAG4AYwBlAG0AZQBuAHQAIABDAGgAaQBwACkALgBiAGkAbgAAABkCAAAUCgEAeQjh6tiP3QEVBgEAIAAAAAAA',
  "Packed Road (USA).7z":'N3q8ryccAATr0S3UIQEAAAAAAAAiAAAAAAAAAHEj0m/gAEIALl0AJpEABAD7GbDlADexrgJU36ANbkRL8cly94/3X3RDykpbusH0jV7qYF0kSDNAAAAAAIEzB64P0VujJKCQoHdexUAYklEAqFnXFvJKO3Gn7HEhwBfXjiVnimNTLqrxrkI9/kTlBqvu0HIVPgQfZ3YsPwUuovOJYyJUy/ZTEbboRkkowv8UqGIZzCbXmj63aSjiOLEzP9HxuKc8eG2B2OItHcqBgpPr6rEoEWZ3BGPBb/IUk8lOIAAzJQZcqRbsvL1HdizARjggzo+5wqcsKJowi0PWHhjGp4M/WHShRKcTs9/NKfP1Zf5mPW70VO37ECTfHID8tKJuNLI3Gc+s4qWfS+l/ib3KS/Pl4lcPjjWVGBSy+2mmUJy29EuzFwY2AQmA6wAHCwEAASMDAQEFXQAQAAAMhC4KAQjqvE8AAA==',
  "Pair.7z":'N3q8ryccAASCjypWdwAAAAAAAAAhAAAAAAAAAEUt1jMBAANBMUIyAAAAgTMHrg/OP8PniCoxHVtcPWSisXIv6jnfrVvyO5nBPQN7jyaAo0GIOEVgAsnU4uxOGSGQxUBUw4VOGDg8MRziWbtObclmrtz/Yw55W16RjXTmcwHwkVFVyuAQ1nmGO2H1oLZgxwM3zj9Tkxz0cxcGCAEJbwAHCwEAASMDAQEFXQAQAAAMgI4KAegA8ncAAA==',
  "Plain Quest (USA).7z":'N3q8ryccAAR6E2VhGAAAAAAAAAByAAAAAAAAAGjyBJQBABNTTkVTIFBMQUlOIExJU1QgR0FNRQABBAYAAQkYAAcLAQABISEBAAwUAAgKAZsg+GEAAAUBGQwAAAAAAAAAAAAAAAARLQBQAGwAYQBpAG4AIABRAHUAZQBzAHQAIAAoAFUAUwBBACkALgBzAGYAYwAAABQKAQBw4eDq2I/dARUGAQAgAAAAAAA=',
  "goodfb.7z":'N3q8ryccAAT472wnBwAAAAAAAABSAAAAAAAAAATZ0MgBAAJyb20AAQQGAAEJBwAHCwEAASEhAQAMAwAICgGhD1J5AAAFARkMAAAAAAAAAAAAAAAAEQ0AcAAuAHIAbwBtAAAAFAoBAJAv4erYj90BFQYBACAAAAAAAA=='};
test('console games in 7z files: listed by checksum, unpacked when written; damaged, arcade and chip files are left out',async()=>{
  // Its list is fine, but a byte of the game was changed: only unpacking shows it.
  const hurt='N3q8ryccAARWl6c+FwAAAAAAAAB6AAAAAAAAAAxUnVUBABJTTkVTIElVUlQgR0FNRSBURVhUAAEEBgABCRcABwsBAAEhIQEADBMACAoBjawhvQAABQEZDAAAAAAAAAAAAAAAABEvAEgAdQByAHQAIABRAHUAZQBzAHQAIAAoAEoAYQBwAGEAbgApAC4AcwBmAGMAAAAZBAAAAAAUCgEAkNek/diP3QEVBgEAIAAAAAAA',data={...CONSOLE_DATA,systems:{snes:{games:{...CONSOLE_DATA.systems.snes.games,'Real Name (USA)':cgame('SNES PLAIN LIST GAME',['B','A'])}}}};
  await usb();const r=await run(`web['/data/console-button-usage.json']=()=>new Response(JSON.stringify(${JSON.stringify(data)}));${arcadeSetup()}${ARRANGE_HELPERS}const out={},bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    for(const [p,t] of Object.entries(${JSON.stringify({...BASEKIT,'ROMs/megadrive/metadata.pegasus.txt':MD_HEAD,'ROMs/snes/metadata.pegasus.txt':SNES_HEAD.replace(/^extensions:.*?(?=\r?$)/m,'extensions: sfc, smc, zip, 7z')})})){const parts=p.split('/'),n=parts.pop();let d=drive;for(const x of parts)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)}
    const o7=await navigator.storage.getDirectory();try{await o7.removeEntry('SEVEN',{recursive:true})}catch{}const seven=await o7.getDirectoryHandle('SEVEN',{create:true});
    for(const [n,s] of Object.entries(${JSON.stringify(SEVENZIPS)}))await put(seven,n,bytes(s));await put(seven,'Hurt Quest (Japan).7z',bytes('${hurt}'));
    window.showDirectoryPicker=async o=>o?.id==='sonicretroarch-roms'?seven:drive;$('addFolderBtn').click();await until(()=>document.querySelector('#tab-snes')&&!$('addFolderBtn').disabled);
    out.notes=$('scanNotes').textContent;out.unknown=[...document.querySelectorAll('#unknownList li')].map(l=>l.textContent).filter(t=>t.startsWith('SEVEN'));
    const rows=()=>[...document.querySelectorAll('.console-row')].map(r=>r.dataset.file+' | '+r.querySelector('.game-title').firstChild.textContent+' | '+(/matched by (checksum|file name)/.exec(r.textContent)?.[1]||''));
    const stop=answer([false]);$('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden'));await wait(300);
    await tab('megadrive');out.md=rows();document.querySelector('.console-row input').click();await tab('snes');out.snes=rows();out.ticked=[...document.querySelectorAll('.console-row input')].map(i=>i.checked);for(const x of [/Hurt/,/Plain/])[...document.querySelectorAll('.console-row')].find(r=>x.test(r.dataset.file)).querySelector('input').click();
    out.result=await write();const files=await snapshot();out.files=Object.fromEntries(Object.entries(files).filter(([k])=>/ROMs\\/(snes|megadrive)\\/.+\\.(sfc|md|7z)$/.test(k)));
    stop();return out`)
  assert.match(r.notes,/1 arcade \.7z file was skipped: arcade games must be \.zip files\./);
  assert.deepEqual(r.unknown.sort(),['SEVEN/DSP9 (World) (Enhancement Chip).7z — a part of the console, not a game','SEVEN/Pair.7z (more than one game in the 7z)']);
  assert.deepEqual(r.md,['Packed Road (USA).7z | Packed Road (USA) | ']);
  assert.deepEqual(r.snes,['Hurt Quest (Japan).7z | Hurt Quest (Japan) | ','Plain Quest (USA).7z | Real Name (USA) | checksum']);assert.deepEqual(r.ticked,[false,false]);
  assert.deepEqual(r.files,{'ROMs/megadrive/Packed Road (USA).md':'MD PACKED LIST GAME','ROMs/snes/Plain Quest (USA).sfc':'SNES PLAIN LIST GAME'});assert.match(r.result[1],/Hurt Quest \(Japan\)\.7z could not be unpacked, so it was not copied/);
});
test('SNES/GBA: matches by checksum, copier header and file name, in three groups; 4+ games only after a warning',async()=>{
  await usb();const r=await run(`${consoleSetup()}const none=crows();await pickFits();const out={none,rows:crows(),info:$('tabInfo').textContent,count:$('tabCount').textContent,tabs:[...document.querySelectorAll('#tabs .tab')].map(t=>t.textContent)};
    out.unknown=[...document.querySelectorAll('#unknownList li')].map(l=>l.textContent);
    out.hop=crow('Hop Hero (USA).sfc').querySelector('small').textContent;out.tip=crow('Hop Hero (USA).sfc').querySelector('label').title;out.credit=$('consoleCredit').textContent;out.links=[...document.querySelectorAll('#consoleCredit a')].map(a=>a.href);
    out.summary=$('writeSummary').textContent;await tab('gba');out.gba=crows();await tab('snes');
    tick('fitsOnly',false);out.big=crows().filter(r=>/ big /.test(r));out.groups=[...document.querySelectorAll('.list-group')].map(g=>g.textContent);
    const stop=answer([false,true]);crow('big.sfc').querySelector('.allow').click();await until(()=>titles.length===1);await wait(100);out.cancel=crows().filter(r=>/ big /.test(r));
    crow('big.sfc').querySelector('.allow').click();await until(()=>titles.length===2);await wait(100);stop();out.titles=titles;out.allowed=crows().filter(r=>/ big /.test(r));out.warn=crow('big.sfc').querySelector('small').textContent;
    await ctick('Mystery Game.sfc');out.count2=$('tabCount').textContent;return out`);
  assert.equal(r.none.length,5);assert.ok(r.none.every(x=>/ \| - \| /.test(x)),'a game was ticked by the page');
  assert.deepEqual(r.rows,['copier.smc | fits | x | 1 button ✓ | checksum without the 512-byte copier header','Hop Hero (USA).sfc | fits | x | 3 buttons ✓ | checksum',
    'Mystery Game.sfc | unknown | - | controls unknown – may need more than 3 buttons | no match','Name Match (USA).sfc | fits | x | 2 buttons ✓ | file name','zcopier.zip | fits | x | 2 buttons ✓ | checksum without the 512-byte copier header']);
  assert.deepEqual(r.gba,['pocket.zip | fits | x | 2 buttons ✓ | checksum']);assert.deepEqual(r.tabs,['SNES5 · 4 picked','GBA1 · 1 picked']);
  assert.equal(r.info,'6 games, 5 found in the button list. 1 needs 4 or more buttons: untick "Fits the cabinet" to see it.');
  assert.ok(r.unknown.includes('CROMS/two.zip (more than one game in the zip)'),r.unknown.join('\n'));assert.ok(r.unknown.includes('CROMS/readme.txt — .txt files are not games for this cabinet'));
  assert.ok(r.unknown.includes('CROMS/notes.zip — not in the arcade lists, and no console game inside'));
  assert.match(r.count,/^4 games selected · /);assert.match(r.summary,/SNES: 4 games.*GBA: 1 game/);
  assert.match(r.hop,/Buttons: B Jump · Y Run · A Spin.*Uses Select – may need a remap/);assert.match(r.tip,/Buttons from StrategyWiki; source: test/);
  assert.match(r.credit,/StrategyWiki and Wikipedia contributors, CC BY-SA 4\.0\..*ShareAlike.*manuals.*libretro-database/);assert.ok(r.links.includes('https://creativecommons.org/licenses/by-sa/4.0/'));
  assert.deepEqual(r.big,['big.sfc | big | - locked | needs 6 buttons | checksum']);assert.deepEqual(r.cancel,r.big);assert.deepEqual(r.groups,['Needs 4 or more buttons (1)']);
  assert.deepEqual(r.titles,['Tick a game that needs more buttons?','Tick a game that needs more buttons?']);
  assert.deepEqual(r.allowed,['big.sfc | big | x | needs 6 buttons | checksum']);assert.match(r.warn,/Ticked anyway/);
  assert.match(r.count2,/^6 games selected · /);
});
test('SNES/GBA: writes games and menu entries between markers, keeps header, line ends and user files; marks are saved and reused',async()=>{
  await usb();let r=await run(`${consoleUsb}${consoleSetup()}const out={};for(const [p,x] of Object.entries(${JSON.stringify(OURS)})){const d=await drive.getDirectoryHandle('cabinet-kit',{create:true});await put(d,p.split('/')[1],x)}
    $('usbBtn').click();await until(()=>/marks? of your own/.test($('marksInfo').textContent));
    cmark('Mystery Game.sfc','fits');await until(()=>/Mark saved/.test($('toast').textContent));cmark('copier.smc','nofit');await wait(300);await pickFits();
    out.rows=crows();out.marks=JSON.parse(await cfile('SonicRetroARCH-manager','console-marks.json'));
    out.first=await cwrite();out.snes=await cfile('ROMs','snes','metadata.pegasus.txt');out.gba=await cfile('ROMs','gba','metadata.pegasus.txt');
    out.files=[await cfile('ROMs','snes','Hop Hero (USA).sfc'),await cfile('ROMs','snes','zcopier.smc'),await cfile('ROMs','gba','pocket.gba'),await cfile('ROMs','snes','Mystery Game.sfc'),await cfile('ROMs','snes','Mine.sfc')];
    out.copier=await cfile('ROMs','snes','copier.smc').catch(()=>null);
    out.second=await cwrite();out.snes2=await cfile('ROMs','snes','metadata.pegasus.txt');out.gba2=await cfile('ROMs','gba','metadata.pegasus.txt');return out`);
  assert.deepEqual(r.rows.map(x=>x.split(' | ').slice(0,4).join(' | ')),['Hop Hero (USA).sfc | fits | x | 3 buttons ✓','Mystery Game.sfc | fits | x | fits 3 buttons · your mark (data: unknown)',
    'Name Match (USA).sfc | fits | x | 2 buttons ✓','zcopier.zip | fits | x | 2 buttons ✓']);
  assert.deepEqual(Object.fromEntries(Object.entries(r.marks.marks).map(([k,v])=>[k,v.fits])),{[`snes:${crc('MYSTERY')}`]:true,[`snes:${crc(COPIER_BODY)}`]:false});assert.match(r.marks.about,/SonicRetroARCH/);
  assert.equal(r.first[0],'Games added, with problems');
  assert.equal(r.first[1],'4 games copied. 4 SNES / GBA games named in the menu by this manager. A different file with the same name was already there, so it was kept as it is: ROMs/snes/Mystery Game.sfc. Menu order saved for SNES, GBA. 4 control pictures made for console games.');
  assert.deepEqual(r.files,['SNES HOP HERO',HDR+ZIP_BODY,'GBA POCKET','my own, different file','my own game']);assert.equal(r.copier,null,'an unticked game was copied');
  assert.ok(r.snes.startsWith(SNES_ORIGINAL),'the SNES header or the user\'s own entry changed');assert.ok(r.gba.startsWith(GBA_HEAD),'the GBA header changed');
  assert.ok(!/[^\r]\n/.test(r.snes),'LF line end in a CRLF file');assert.ok(!r.gba.includes('\r'),'CR in an LF file');
  assert.equal(r.snes.slice(SNES_ORIGINAL.length),['','# SonicRetroARCH console start: the arcade manager writes this part and replaces it each time','',
    'game: Hop Hero (USA)','file: Hop Hero (USA).sfc','sort-by: 0001',`description: SNES. Buttons: B Jump · Y Run · A Spin. Uses Select: may need a remap. ${BUTTONS_FROM}`,'',
    // The user's own file, already on the USB without an entry: a short one, so it has its place in the menu order.
    'game: Mystery Game','file: Mystery Game.sfc','sort-by: 0002','',
    'game: Name Match (USA)','file: Name Match (USA).sfc','sort-by: 0003',`description: SNES. Buttons: B Press B · A Press A. ${BUTTONS_FROM}`,'',
    'game: Zip Copier (USA)','file: zcopier.smc','sort-by: 0004',`description: SNES. Buttons: Y Press Y · B Press B. ${BUTTONS_FROM}`,'','# SonicRetroARCH console end',''].join('\r\n'));
  assert.equal(r.gba,GBA_HEAD+`\n# SonicRetroARCH console start: the arcade manager writes this part and replaces it each time\n\ngame: Pocket Run (USA)\nfile: pocket.gba\nsort-by: 0001\ndescription: GBA. Buttons: A Press A · B Press B. ${BUTTONS_FROM}\n\n# SonicRetroARCH console end\n`);
  assert.match(r.second[1],/^0 games copied, 4 already there\. 4 SNES \/ GBA games named in the menu by this manager\./);
  assert.equal(r.snes2,r.snes,'a second run changed the SNES list');assert.equal(r.gba2,r.gba,'a second run changed the GBA list');
  for(const f of ['Hop Hero (USA).sfc','zcopier.smc','Mine.sfc'])assert.equal(r.snes2.split('\r\n').filter(l=>l===`file: ${f}`).length,1,`${f} listed more than once`);
  // A fresh page: the marks come back from the USB.
  await send('Page.navigate',{url:`http://localhost:${PORT}/?${++id}`});await wait(700);
  for(let i=0;i<60&&!await run(`return document.readyState==='complete'&&!!document.getElementById('addFolderBtn')`).catch(()=>false);i++)await wait(100);
  r=await run(`await new Promise(r=>setTimeout(r,300));Object.assign(window,{$:i=>document.getElementById(i),wait:ms=>new Promise(r=>setTimeout(r,ms))});
    const real=window.fetch;window.web={};window.fetch=(u,o)=>{u=String(u);for(const k in web)if(u.includes(k))return Promise.resolve(web[k](u,o));return /^\\/(artwork|thumbs)\\//.test(u)||u.startsWith('http')?Promise.reject(new Error('offline')):real(u,o)};
    window.drive=await (await navigator.storage.getDirectory()).getDirectoryHandle('USB');window.put=async(d,n,b)=>{const w=await (await d.getFileHandle(n,{create:true})).createWritable();await w.write(b);await w.close()};
    window.until=async f=>{for(let i=0;i<300&&!f();i++)await wait(50);if(!f())throw new Error('waited too long: '+f+' | last message: '+$('toast')?.textContent)};window.tick=(id,v)=>{$(id).checked=v;$(id).dispatchEvent(new Event('change',{bubbles:true}))};
    window.tab=async t=>{$('tab-'+t).click();await wait(30)};
    ${consoleSetup(false)}const before=crows();$('usbBtn').click();await until(()=>/2 marks of your own/.test($('marksInfo').textContent));tick('fitsOnly',false);return {before,after:crows()}`);
  assert.ok(r.before.some(x=>x.startsWith('Mystery Game.sfc | unknown | -')),'marks were known before the USB was chosen');
  assert.deepEqual(r.after.filter(x=>/^(Mystery|copier)/.test(x)).map(x=>x.split(' | ').slice(0,4).join(' | ')),['Mystery Game.sfc | fits | - | fits 3 buttons · your mark (data: unknown)','copier.smc | big | - locked | does not fit · your mark (data: 1 button)']);
});
test('SNES/GBA: menu entries go when the game is gone, and a game with its own entry outside the markers is not listed twice',async()=>{
  await usb();const r=await run(`${consoleUsb}${consoleSetup()}$('usbBtn').click();await wait(300);
    const snes=await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('snes');
    await put(snes,'metadata.pegasus.txt',${JSON.stringify(SNES_ORIGINAL)}+'\\r\\ngame: Hop by hand\\r\\nfile: Hop Hero (USA).sfc\\r\\n');
    await pickFits();await cwrite();const a=await cfile('ROMs','snes','metadata.pegasus.txt');await snes.removeEntry('zcopier.smc');
    for(const n of ['Hop Hero (USA).sfc','Name Match (USA).sfc','zcopier.zip','pocket.zip'])await ctick(n);await ctick('Hop Hero (USA).sfc');await cwrite();return [a,await cfile('ROMs','snes','metadata.pegasus.txt')]`);
  assert.equal(r[0].split('\r\n').filter(l=>l==='file: Hop Hero (USA).sfc').length,1,'listed twice');assert.match(r[0],/file: zcopier\.smc/);
  assert.doesNotMatch(r[1],/zcopier/);assert.match(r[1],/file: Name Match \(USA\)\.sfc/);assert.equal(r[1].split('\r\n').filter(l=>l==='file: Hop Hero (USA).sfc').length,1);
});

// Step 2: folders with subfolders, several folders, systems by file type and by what a zip holds, and the "Not recognised" list.
const mkfiles=`window.mk=async(root,path,blob)=>{const parts=path.split('/'),n=parts.pop();let d=root;for(const x of parts)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,blob)};
  window.zipjs=await import('/vendor/zipjs/index.min.js');window.make=async files=>{const w=new zipjs.ZipWriter(new zipjs.BlobWriter('application/zip'),{level:0});for(const [n,t] of Object.entries(files))await w.add(n,new zipjs.TextReader(t));return w.close()};
  window.fresh=async n=>{const o=await navigator.storage.getDirectory();try{await o.removeEntry(n,{recursive:true})}catch{}return o.getDirectoryHandle(n,{create:true})};
  const json=x=>()=>new Response(JSON.stringify(x));web['/arcade/lists']=json(${JSON.stringify(LISTS)});web['/arcade/refresh']=json(${JSON.stringify(LISTS)});web['/data/arcade-controls-extra.json']=json(${JSON.stringify(EXTRA)});
  web['/data/console-button-usage.json']=json(${JSON.stringify(CONSOLE_DATA)});
  $('refreshListsBtn').click();await until(()=>/sets/.test($('listsStatus').textContent));
  window.queue=[];window.showDirectoryPicker=async o=>o?.id==='sonicretroarch-roms'?queue.shift():drive;
  window.addFolder=async d=>{queue.push(d);$('addFolderBtn').click();await wait(50);await until(()=>!$('addFolderBtn').disabled&&$('scanBox').classList.contains('hidden'))};
  window.tabs=()=>[...document.querySelectorAll('#tabs .tab')].map(t=>t.textContent);window.files=()=>[...document.querySelectorAll('.game-row')].map(r=>(r.dataset.file||r.dataset.name)+' | '+r.querySelector('.st').firstChild.textContent);
  window.unknown=()=>[...document.querySelectorAll('#unknownList li')].map(l=>l.textContent);
  window.snapshot=async()=>{const out={},walk=async(d,p)=>{for await(const [n,h] of d.entries())if(h.kind==='directory'){out[p+n+'/']='';await walk(h,p+n+'/')}else out[p+n]=await (await h.getFile()).text()};await walk(drive,'');return out};`;
const INES='NES\x1a'+'\0'.repeat(12);
test('scan: subfolders of several folders, systems by file type and zip content, hidden folders skipped',async()=>{
  await usb();const r=await run(`${mkfiles}
    const a=await fresh('GAMES'),b=await fresh('MORE');
    await mk(a,'Arcade/goodfb.zip',await make({'a.bin':'ROM A','b.bin':'ROM B'}));await mk(a,'Sega/Genesis/Sonic Test.md','SONIC');await mk(a,'Sega/32x/Knux.32x','KNUX');
    await mk(a,'Nintendo/nes/Mario Test.nes','${INES}'+'M'.repeat(1024));await mk(a,'Nintendo/gb/Tetris Test.gb','TETRIS');await mk(a,'Nintendo/gbc/Color Test.gbc','COLOR');
    await mk(a,'.hidden/Secret.md','SECRET');await mk(a,'__MACOSX/Sega/x.md','MAC');await mk(a,'Sega/Genesis/._Sonic Test.md','MAC');await mk(a,'docs/readme.txt','hello');
    await mk(a,'deep/1/2/3/4/5/6/ok.nes','OK');await mk(a,'deep/1/2/3/4/5/6/7/too deep.nes','DEEP');await mk(a,'Sega/sms/Alex.sms','ALEX');
    await mk(a,'Packed/Streets.zip',await make({'streets.gen':'STREETS'}));await mk(a,'Packed/Two.zip',await make({'a.md':'A','b.md':'B'}));
    await mk(b,'More Games/Pocket Run (USA).gba','GBA POCKET');await mk(b,'copies/Sonic Test.md','SONIC');
    const out={};await addFolder(a);out.one=tabs();await addFolder(b);out.folders=[...document.querySelectorAll('#folderList li')].map(l=>l.dataset.name);
    out.tabs=tabs();out.chips=$('scanSummary').textContent;out.notes=$('scanNotes').textContent;out.unknown=unknown();out.unknownTitle=$('unknownSummary').textContent;
    await tab('megadrive');out.md=files();await tab('gb');out.gb=files();await tab('nes');out.nes=files();
    // A USB with a Master System folder of its own: those games are offered too.
    await mk(drive,'ROMs/mastersystem/metadata.pegasus.txt','collection: Master System\\nextensions: sms\\n');$('usbBtn').click();await until(()=>document.querySelector('#tab-mastersystem'));out.sms=tabs();out.unknown2=unknown();
    document.querySelector('#folderList li[data-name="MORE"] .remove').click();await wait(50);await until(()=>!$('addFolderBtn').disabled);out.removed=[tabs(),$('scanNotes').textContent];return out`);
  assert.deepEqual(r.folders,['GAMES','MORE']);assert.ok(!r.one.some(t=>t.startsWith('GBA')),'a folder was read before it was added');
  assert.deepEqual(r.tabs,['Arcade1','Genesis2','32X1','GBA1','NES2','GB / GBC2','Master System1'],'what the newest kit plays is offered before there is a stick');
  assert.equal(r.chips,'Arcade 1Genesis 232X 1GBA 1NES 2GB / GBC 2Master System 1');
  assert.match(r.notes,/1 duplicate was left out \(the same game found twice; the first one counts\)\. 1 folder is more than 8 levels deep and was not searched\./);
  assert.deepEqual(r.unknown.sort(),['GAMES/Packed/Two.zip (more than one game in the zip)','GAMES/docs/readme.txt — .txt files are not games for this cabinet']);
  assert.equal(r.unknownTitle,'Not recognised: 2 files');
  assert.deepEqual(r.md,['Sega/Genesis/Sonic Test.md | Genesis','Packed/Streets.zip | Genesis']);
  assert.deepEqual(r.gb,['Nintendo/gbc/Color Test.gbc | Game Boy Color','Nintendo/gb/Tetris Test.gb | Game Boy']);
  assert.deepEqual(r.nes,['Nintendo/nes/Mario Test.nes | NES','deep/1/2/3/4/5/6/ok.nes | NES']);
  assert.deepEqual(r.sms,['Arcade1','Genesis2','32X1','GBA1','NES2','GB / GBC2','Master System1']);assert.equal(r.unknown2.length,2);
  assert.deepEqual(r.removed[0],['Arcade1','Genesis2','32X1','NES2','GB / GBC2','Master System1']);assert.doesNotMatch(r.removed[1],/duplicate/);
});

// Ratings: a small made-up ratings.json from the test (CDP answers the page's request). Arcade by set name (a clone takes its
// parent's), consoles by CRC (also without an iNES header), exact No-Intro title, then the file name without region and flags.
const RATED={sources:[{id:'t',name:'Test Votes',url:'https://example.invalid/votes',licence:'CC0',version:'1'}],rules:'test',systems:{
  arcade:{goodfb:{score:90,src:'t',n:12},robotron:{score:80,src:'t'},neogame:{score:70,src:'t'}},
  nes:{'Mario Test (USA)':{score:95,src:'t',crc:[crc('M'.repeat(1024))]},'Zelda Test (USA)':{score:60,src:'t'},'Kid Test (USA)':{score:75,src:'t'}}}};
test('ratings: best rated first, clones use the parent\'s rating, console matches; Top N; 100 rows at a time',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`${arcadeSetup()}const out={sort:$('gameSort').value,rows:rows(),badge:document.querySelector('.arcade-row[data-name="goodfb"] .rating').textContent,
      clone:document.querySelector('.arcade-row[data-name="clonefb"] .rating').title,credit:$('ratingCredit').textContent};
    const sort=v=>{$('gameSort').value=v;$('gameSort').dispatchEvent(new Event('change'))};sort('name');out.byName=rows();sort('year');out.byYear=rows();sort('rating');
    $('tab-arcade');document.querySelector('.top-btn[data-n="25"]').click();out.arcadeTop=$('tabCount').textContent;
    const nes=await roms.getDirectoryHandle('nes',{create:true});
    await put(nes,'mario.nes','${INES}'+'M'.repeat(1024));await put(nes,'Zelda Test (USA).nes','ZELDA');await put(nes,'Kid Test (Europe) [!].nes','KID');await put(nes,'Unrated.nes','UNRATED');
    for(let i=1;i<=120;i++)await put(nes,'Filler '+String(i).padStart(3,'0')+'.nes','FILLER '+i);
    await rescan('#tab-nes');await tab('nes');out.nes=[...document.querySelectorAll('.console-row')].slice(0,4).map(r=>r.dataset.file+' | '+r.querySelector('.game-title').textContent);
    out.shown=document.querySelectorAll('.console-row').length;out.more=$('moreBtn').textContent;$('moreBtn').click();out.after=document.querySelectorAll('.console-row').length;out.moreGone=!$('moreBtn');
    document.querySelector('.top-btn[data-n="25"]').click();const on=[...document.querySelectorAll('.console-row')].filter(r=>r.querySelector('input').checked).map(r=>r.dataset.file);
    out.top=[$('tabCount').textContent,on.length,on.slice(0,4),on.includes('nes/Filler 022.nes'),on.includes('nes/Filler 023.nes'),on.includes('nes/Unrated.nes')];
    $('clearBtn').click();out.cleared=$('tabCount').textContent;out.arcadeStill=$('tab-arcade').textContent;return out`);
  assert.equal(r.sort,'rating');assert.deepEqual(r.rows,['goodfb | FinalBurn Neo ✓','clonefb | FinalBurn Neo ✓','robotron | MAME 2003-Plus ✓ · FinalBurn Neo ✓','neogame | FinalBurn Neo ✓']);
  assert.equal(r.badge,'★ 8.7','(10 x 90 + 4 x 80) / 14');assert.equal(r.clone,"Score 8.7 of 10: 9.0 from Test Votes (12 reviews). The rating is the one of goodfb. The fewer votes, the closer to this system's average of 8.0.");assert.match(r.credit,/Test Votes \(CC0\)/);
  assert.deepEqual(r.byName,['goodfb | FinalBurn Neo ✓','clonefb | FinalBurn Neo ✓','neogame | FinalBurn Neo ✓','robotron | MAME 2003-Plus ✓ · FinalBurn Neo ✓']);
  assert.deepEqual(r.byYear,['robotron | MAME 2003-Plus ✓ · FinalBurn Neo ✓','goodfb | FinalBurn Neo ✓','clonefb | FinalBurn Neo ✓','neogame | FinalBurn Neo ✓']);
  assert.match(r.arcadeTop,/^3 games selected/,'Top N picks one version per game');
  assert.deepEqual(r.nes,['nes/mario.nes | Mario Test (USA)★ 8.5','nes/Kid Test (Europe) [!].nes | Kid Test (Europe) [!]★ 7.6','nes/Zelda Test (USA).nes | Zelda Test (USA)★ 7.0','nes/Filler 001.nes | Filler 001']);
  assert.equal(r.shown,100);assert.equal(r.more,'Show 24 more');assert.equal(r.after,124);assert.ok(r.moreGone);
  assert.deepEqual(r.top,['25 games selected · 1.2 KB',25,['nes/mario.nes','nes/Kid Test (Europe) [!].nes','nes/Zelda Test (USA).nes','nes/Filler 001.nes'],true,false,false]);
  assert.equal(r.cleared,'0 games selected');assert.equal(r.arcadeStill,'Arcade3 · 3 picked');
});
test('ratings: without ratings.json the page sorts by name and says so',async()=>{
  await usb();const r=await run(`return {sort:$('gameSort').value,off:$('gameSort').querySelector('option[value=rating]').disabled,hint:$('step3Hint').textContent,credit:$('ratingCredit').textContent}`);
  assert.deepEqual(r,{sort:'name',off:true,hint:"Sorted by name (no ratings file yet). Only games that fit the cabinet's 3 buttons are shown.",credit:'No ratings file yet (manager/data/ratings.json): games are sorted by name.'});
});

// Consoles other than SNES/GBA: copied into the kit's folders (a zip unpacked when the folder does not list zip), with no menu
// entries of their own; a Genesis game's emulator picked in step 3 is written as the Genesis part. Step 1 shows the stick's state.
const NES_HEAD=kitHead('Nintendo NES','nes','07','nes, fds, unf','fceumm');
const GB_HEAD=kitHead('Game Boy / Color','gb','09','gb, gbc','gambatte');
const MD_LF=MD_HEAD.replace(/\r\n/g,'\n');
test('the USB status at the top of the page chooses the stick, and changes it later',async()=>{
  await usb();const r=await run(`const b=$('driveBtn'),out={},now=()=>[b.textContent.trim(),b.title,$('driveDot').classList.contains('on')];out.before=now();
    b.click();await until(()=>!$('usbCard').classList.contains('hidden'));out.after=now();
    const pick=window.showDirectoryPicker;let asked=0;window.showDirectoryPicker=async()=>{asked++;throw new DOMException('closed','AbortError')};b.click();await wait(100);out.closed=[asked,...now()];window.showDirectoryPicker=pick;
    const at=()=>{const q=b.getBoundingClientRect();return b.contains(document.elementFromPoint(q.x+q.width/2,q.y+q.height/2))};out.free=at();$('progressOverlay').classList.remove('hidden');out.covered=!at();$('progressOverlay').classList.add('hidden');return out`);
  assert.deepEqual(r.before,['No USB chosen','Choose USB stick',false]);
  assert.equal(r.after[1],'Choose another USB stick');assert.equal(r.after[2],true);assert.notEqual(r.after[0],'No USB chosen');
  assert.deepEqual(r.closed,[1,...r.after]);
  assert.ok(r.free,'the button can be clicked');assert.ok(r.covered,'the working screen covers it');
});
test('consoles: NES, Game Boy and Genesis games go into the kit\'s folders; Genesis emulator per game; free space',async()=>{
  await usb();const r=await run(`${mkfiles}
    for(const [p,t] of Object.entries({'cabinet-kit/kit.txt':'202612161','cabinet-kit/cores/picodrive_libretro_android.so':'core','cabinet-kit/kit-features.txt':'builtin-launcher\\n',
      'ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)},'ROMs/nes/Old.nes':'old','ROMs/gb/metadata.pegasus.txt':${JSON.stringify(GB_HEAD)},'ROMs/megadrive/metadata.pegasus.txt':${JSON.stringify(MD_LF)}}))await mk(drive,p,t);
    web['/drives']=()=>new Response(JSON.stringify([{root:'X:\\\\',label:'USB',free:5*2**30,total:8*2**30},{root:'C:\\\\',label:'OS',free:1,total:2}]));
    const out={};$('usbBtn').click();await until(()=>/GB/.test($('usbFree').textContent));out.card=[$('usbName').textContent,$('kitState').querySelector('.ok').textContent,$('usbFree').textContent,$('usbCounts').textContent];
    const g=await fresh('CG');await mk(g,'nes/Mario Test.nes','MARIO');await mk(g,'gb/Tetris Test.gb','TETRIS');await mk(g,'gbc/Color Test.gbc','COLOR');await mk(g,'md/Sonic Test.md','SONIC');await mk(g,'md/Streets.zip',await make({'streets.gen':'STREETS'}));
    await addFolder(g);await tab('megadrive');
    const md=f=>document.querySelector('.console-row[data-file="'+f+'"] select.md-pick');out.opts=[...md('md/Sonic Test.md').options].map(o=>(o.disabled?'x ':'')+o.value);
    md('md/Sonic Test.md').value='builtin';md('md/Sonic Test.md').dispatchEvent(new Event('change'));md('md/Streets.zip').value='pico';md('md/Streets.zip').dispatchEvent(new Event('change'));
    $('selectAllBtn').click();await tab('nes');$('selectAllBtn').click();await tab('gb');$('selectAllBtn').click();out.summary=[...$('writeSummary').querySelectorAll('tr')].map(t=>t.textContent);
    $('writeBtn').click();await wait(50);await until(written);out.result=result();const s=await snapshot();
    out.files=['ROMs/nes/Mario Test.nes','ROMs/gb/Tetris Test.gb','ROMs/gb/Color Test.gbc','ROMs/megadrive/Sonic Test.md','ROMs/megadrive/Streets.gen','ROMs/megadrive/Streets.zip'].map(p=>s[p]??null);
    out.meta=[s['ROMs/nes/metadata.pegasus.txt'],s['ROMs/gb/metadata.pegasus.txt'],s['ROMs/megadrive/metadata.pegasus.txt']];
    out.counts=$('usbCounts').textContent;out.onUsb=[...document.querySelectorAll('.genesis-row')].map(r=>r.dataset.file+' | '+r.querySelector('select').value);return out`);
  assert.deepEqual(r.card,['USB','✓ Pegasus','5.0 GB of 8.0 GB','NES 1']);
  assert.deepEqual(r.opts,['gpgx','pico','builtin']);
  assert.deepEqual(r.summary,['Genesis: 2 games12 B','NES: 1 game5 B','GB / GBC: 2 games11 B','Total28 B','Free on the USB5.0 GB now · about 5.0 GB after']);
  assert.deepEqual(r.result,['Games added','5 games copied. Genesis: 1 on PicoDrive, 1 on the built-in emulator. Menu order saved for Genesis, NES, Game Boy. 4 control pictures made for console games.']);
  assert.deepEqual(r.files,['MARIO','TETRIS','COLOR','SONIC','STREETS',null]);
  // Games without an entry get a short one with their place in the menu (Old.nes was on the USB already).
  const part=(...e)=>`\n# SonicRetroARCH console start: the arcade manager writes this part and replaces it each time\n${e.map(x=>`\n${x}\n`).join('')}\n# SonicRetroARCH console end\n`;
  assert.equal(r.meta[0],NES_HEAD+part('game: Mario Test\nfile: Mario Test.nes\nsort-by: 0001','game: Old\nfile: Old.nes\nsort-by: 0002'));
  assert.equal(r.meta[1],GB_HEAD+part('game: Color Test\nfile: Color Test.gbc\nsort-by: 0001','game: Tetris Test\nfile: Tetris Test.gb\nsort-by: 0002'));assert.ok(r.meta[2].startsWith(MD_LF),'the Genesis header changed');
  const launch=MD_LF.slice(MD_LF.indexOf('launch:')).replace('genesis_plus_gx_libretro_android.so','picodrive_libretro_android.so');
  assert.equal(r.meta[2].slice(MD_LF.length),`\n# SonicRetroARCH Genesis start: the arcade manager writes this part and replaces it each time\n\ngame: Sonic Test\nfile: Sonic Test.md\nsort-by: 0001\nlaunch: am start -n com.arcade/com.cabinet.kit.BuiltinLaunchActivity -e ROM "{file.path}"\n\ngame: Streets\nfile: Streets.gen\nsort-by: 0002\n${launch}\n# SonicRetroARCH Genesis end\n`);
  assert.equal(r.counts,'Genesis 2NES 2Game Boy 2');assert.deepEqual(r.onUsb,['Sonic Test.md | builtin','Streets.gen | pico']);
});

// Step 1 only recognizes the stick and says what to do: nothing is written by choosing one, and games need an answer first.
test('step 1: recognizes what the stick has, warns about the wrong cabinet size, and writes nothing',async()=>{
  // The rows under "Cabinet setup" are the same for every setup: version, cabinet, update file (size and checksum), software and emulators.
  const sha=b=>createHash('sha256').update(b).digest('hex').slice(0,12),NONE={version:null,for:null,file:null,parts:null,info:null};
  // A made-up app file: a zip whose AndroidManifest.xml (binary XML) names a version, with its texts as UTF-16 or UTF-8.
  const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b},u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b};
  const apk=(version,utf8=false)=>{
    const texts=['versionName','manifest',version].map(s=>utf8?Buffer.concat([Buffer.from([s.length,Buffer.byteLength(s)]),Buffer.from(s),Buffer.from([0])]):Buffer.concat([u16(s.length),Buffer.from(s,'utf16le'),u16(0)]));
    let at=0;const offsets=texts.map(t=>{const o=at;at+=t.length;return u32(o)}),pad=Buffer.alloc((4-at%4)%4),poolSize=28+12+at+pad.length;
    const pool=Buffer.concat([u16(1),u16(28),u32(poolSize),u32(3),u32(0),u32(utf8?256:0),u32(40),u32(0),...offsets,...texts,pad]);
    const tag=Buffer.concat([u16(0x102),u16(16),u32(56),u32(1),u32(-1),u32(-1),u32(1),u16(20),u16(20),u16(1),u16(0),u16(0),u16(0),u32(-1),u32(0),u32(2),u16(8),Buffer.from([0,3]),u32(2)]);
    return 'apk:'+Buffer.concat([u16(3),u16(8),u32(8+pool.length+tag.length),pool,tag]).toString('base64')};
  const go=async(files,code='',sizes={})=>{await usb('');return run(`${arcadeSetup()}${mkfiles.split('const json')[0]}try{await drive.removeEntry('SonicCab',{recursive:true})}catch{}
    web['/usb/match']=()=>new Response('{"ok":false}');web['/drives']=()=>new Response('[]');
    const app=async b=>{const w=new zip.ZipWriter(new zip.BlobWriter('application/zip'),{level:0});await w.add('AndroidManifest.xml',new zip.BlobReader(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt(0))])));return w.close()};
    for(const [p,x] of Object.entries(${JSON.stringify(files)}))await mk(drive,p,x.startsWith('apk:')?await app(x.slice(4)):x);for(const [n,s] of Object.entries(${JSON.stringify(sizes)})){const w=await (await drive.getFileHandle(n,{create:true})).createWritable();await w.truncate(s);await w.close()}
    const list=async()=>{const a=[],walk=async(d,p)=>{for await(const [n,h] of d.entries())if(h.kind==='directory'){a.push(p+n+'/');await walk(h,p+n+'/')}else a.push(p+n+' '+(await h.getFile()).size)};await walk(drive,'');return a.sort().join('|')};
    const before=await list(),out={plain:$('step1').innerText.replace(/\\s+/g,' ').trim()};$('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden')&&!/checking/.test($('savesState').textContent));await wait(200);await until(()=>!/checking|reading/.test($('usbFacts').textContent));
    const now=()=>({state:$('kitState').innerText.replace(/\\s+/g,' ').trim(),meta:Object.fromEntries(['setupVersion','setupFor','setupFile','setupParts','usbInfo'].map(i=>[i.slice(i[0]==='s'?5:3).toLowerCase(),$(i).classList.contains('hidden')?null:$(i).innerText.replace(/\\s+/g,' ').trim()])),sum:$('setupFile').querySelector('.sum')?.title||'',kind:document.querySelector('input[name=setup]:checked')?.value||'',title:$('step4Title').textContent,open:$('setupGuide').open&&!$('setupGuide').classList.contains('hidden'),help:!$('setupGuide').classList.contains('hidden'),paths:$('setupChoice').classList.contains('hidden')?0:document.querySelectorAll('#setupChoice .path').length,steps:$('setupSteps').textContent.replace(/\\s+/g,' '),layout:[...$('setupSteps').querySelectorAll('.layout code')].map(c=>c.textContent),links:[...$('setupSteps').querySelectorAll('a')].map(a=>a.href),panels:!$('arcadePanels').disabled});
    Object.assign(out,now());${code};out.same=before===await list();out.buttons=[...document.querySelectorAll('#step1 button')].filter(b=>b.getClientRects().length).map(b=>b.textContent);return out`)};
  const setup=v=>`{const r=document.querySelector('input[name=setup][value=${v}]');r.checked=true;r.dispatchEvent(new Event('change'));await wait(400)}`;
  // Before a stick is chosen there is only the button. Blank: three ways are offered, nothing is guessed. Writing asks first, and with Pegasus the kit has to be there.
  let r=await go({},`choose('goodfb');const stop=answer([true,true]);$('writeBtn').click();await until(()=>titles.length===1&&!document.body.dataset.writing);${setup('pegasus')}out.peg=now();$('writeBtn').click();await until(()=>titles.length===2&&!document.body.dataset.writing);stop();out.titles=titles;out.shown=written();${setup('cab19')}out.c19=now();${setup('cab17')}out.c17=now()`);
  assert.equal(r.plain,'1 Choose the USB stick Choose USB stick');assert.deepEqual([r.kind,r.paths,r.help],['',3,false]);assert.match(r.state,/^No cabinet software on this stick yet\.$/);assert.deepEqual(r.meta,NONE);assert.ok(r.same);assert.deepEqual(r.titles,['No cabinet software on this stick yet','Put RetroArch on the stick first']);assert.equal(r.shown,false);
  assert.ok(r.peg.open&&r.c19.open&&r.c17.open);assert.deepEqual(r.peg.layout,['SonicUpdate.state','cabinet-kit','pegasus-frontend','ROMs','RetroArch','bios','update','README.txt']);assert.deepEqual([r.c19.layout,r.c17.layout],['SonicUpdate.state','SonicUpdate17.state'].map(x=>[x,'SonicCab','roms','icons','controls','order.txt']));assert.match(r.peg.steps,/takes under 1 GB, plus your ROMs; under 32 GB is preferred\. Larger drives: try FAT32format GUI, not guaranteed/);assert.doesNotMatch(r.c19.steps,/SonicEncoder/);assert.match(r.c19.steps,/SoftMod with ROMs needs more than 4 GB/);assert.ok(!/19-inch|17-inch|our update|restore/i.test(r.peg.steps));assert.deepEqual(r.peg.links,['https://github.com/craftedbycindydo/sonic-cabinet-kit/releases']);
  assert.deepEqual(r.c19.links,['https://team-encoder.com/sonic_game_manager_v3_3.html','https://team-encoder.com/sonic']);assert.ok(!/17-inch, Deluxe/.test(r.c19.steps));assert.deepEqual([r.c19.title,r.c19.panels],['Arrange the menu',true]);
  assert.deepEqual(r.c17.links,['https://team-encoder.com/sonic_deluxe_game_manager_v3_3.html','https://team-encoder.com/downloads/sonic-deluxe.zip']);assert.ok(!/19-inch, Supreme/.test(r.c17.steps));assert.equal(r.c17.panels,false);
  assert.ok(![r.peg,r.c19,r.c17].some(x=>/sonic\.exposed/.test(x.steps+x.links.join())),'not released, so not offered');
  assert.deepEqual(r.buttons,['Change']);
  // Only an update file: still no menu software.
  r=await go({'SonicUpdate.state':''},'',{'SonicUpdate.state':126732500});assert.equal(r.paths,3);assert.match(r.state,/the update for Pegasus\.$/);assert.deepEqual(r.meta,NONE);
  // The kit works on both cabinet sizes: no size is named.
  r=await go({...BASEKIT,'cabinet-kit/kit.txt':'202612161-a0','SonicUpdate.state':''},'',{'SonicUpdate.state':126732500});
  assert.deepEqual([r.paths,r.help],[0,true]);assert.equal(r.state,'✓ Pegasus');assert.match(r.sum,/^SHA-256: [0-9a-f]{64}$/);
  assert.deepEqual(r.meta,{version:'202612161-a0 Out of date: version 1.3 is out',for:'17-inch (Deluxe) and 19-inch (Supreme)',file:`SonicUpdate.state · 120.9 MB · checksum ${sha(Buffer.alloc(126732500))}`,parts:'✓ Cabinet update ✗ Menu theme missing RetroArch settings not checked ✓ 2 emulators ✓ Game folders',info:'FinalBurn Neo, MAME 2003-Plus.'});assert.match(r.steps,/^Your games, saves, BIOS files and button changes stay\. Do not copy the whole download over this stick\..*From its update folder/);assert.doesNotMatch(r.steps,/Format the stick|top of the stick, not into/,'an update must not start with erasing');assert.equal(r.panels,true);assert.ok(r.same);
  r=await go({...BASEKIT,'cabinet-kit/kit.txt':'202612191-x','cabinet-kit/retroarch.cfg':'c','pegasus-frontend/themes/oneup/theme.qml':'t','cabinet-kit/apps/2-Pegasus.apk':apk('alpha16-82-gtest',true),'cabinet-kit/apps/1-RetroArch.apk':apk('1.22.2_GIT'),'cabinet-kit/apps/3-Other.apk':'not a zip','bios/readme.txt':'b'});
  assert.equal(r.state,'✓ Pegasus');assert.deepEqual(r.meta,{version:'1.3 202612191-x',for:'19-inch (Supreme)',file:`SonicUpdate.state · 9 B · checksum ${sha('KIT STATE')}`,parts:'✓ Cabinet update ✓ RetroArch 1.22.2 ✓ Pegasus alpha16-82-gtest ✓ Other ✓ Menu theme ✓ RetroArch settings ✓ 2 emulators ✓ BIOS folder ✓ Game folders',info:'FinalBurn Neo, MAME 2003-Plus.'});assert.equal(r.panels,true);assert.deepEqual([r.help,r.paths],[false,0]);assert.equal(r.title,'Arrange the menu');
  // Without Pegasus: sonic.exposed, whole and not, and Team Encoder's own.
  r=await go({'SonicUpdate.state':'x','SonicCab/retroarch/RetroArch.apk':'a','SonicCab/order.txt':'x'});
  assert.deepEqual([r.paths,r.title,r.help,r.same],[0,'Arrange the menu',false,true]);assert.equal(r.state,'✓ sonic.exposed');assert.deepEqual(r.meta,{version:'not one this manager knows',for:'19-inch (Supreme)',file:`SonicUpdate.state · 1 B · checksum ${sha('x')}`,parts:'✓ Cabinet update ✓ RetroArch',info:'Inside the RetroArch app. Arcade games run in FinalBurn Neo.'});
  r=await go({'SonicUpdate.state':'','SonicCab/retroarch/RetroArch.apk':apk('1.21.0'),'SonicCab/retroarch/system/README.txt':'r','SonicCab/systems/nes/order.txt':'x'},'',{'SonicUpdate.state':37710135});
  assert.deepEqual([r.state,r.meta.version,r.meta.for,r.meta.file,r.meta.parts],['✓ sonic.exposed','release 1','19-inch (Supreme)',`SonicUpdate.state · 36.0 MB · checksum ${sha(Buffer.alloc(37710135))}`,'✓ Cabinet update ✓ RetroArch 1.21.0 ✓ BIOS folder ✓ Game folders']);
  r=await go({'SonicCab/systems/nes/order.txt':'x'});assert.match(r.state,/not complete: SonicCab\/retroarch\/RetroArch\.apk and SonicUpdate\.state are missing/);assert.ok(r.open);assert.deepEqual([r.meta.version,r.meta.file,r.meta.parts],['not known','missing','✗ Cabinet update missing ✗ RetroArch missing ✓ Game folders']);
  r=await go({'SonicUpdate.state':'','SonicCab/order.txt':'x'},'',{'SonicUpdate.state':127093698});assert.deepEqual([r.paths,r.title,r.help,r.panels,r.same],[0,'Arrange the menu',false,true,true]);assert.equal(r.state,'✓ Team Encoder\'s Mystery Meets Sonic');
  assert.deepEqual(r.meta,{version:'no version number',for:'19-inch (Supreme)',file:`SonicUpdate.state · 121.2 MB · checksum ${sha(Buffer.alloc(127093698))}`,parts:'✓ Cabinet update',info:'The cabinet\'s own Sega emulator: Genesis, 32X, Master System and Game Gear.'});
  // An update file this manager does not know: no cabinet size is guessed.
  r=await go({'SonicUpdate.state':'q','SonicCab/order.txt':'x','SonicCab/roms/A.md':'a'});assert.deepEqual([r.state,r.meta.version,r.meta.for,r.meta.parts],['✓ Team Encoder\'s Mystery Meets Sonic','not one this manager knows','not known','✓ Cabinet update ✓ Game folder']);
  r=await go({'SonicUpdate17.state':'','SonicCab/order.txt':'x'},'',{'SonicUpdate17.state':126724250});assert.deepEqual([r.state,r.meta.version,r.meta.for],['✓ Team Encoder\'s Mystery Meets Sonic','no version number','17-inch (Deluxe)']);assert.match(r.meta.file,/^SonicUpdate17\.state · 120\.9 MB · checksum [0-9a-f]{12}$/);assert.equal(r.panels,false);
  r=await go({'SonicUpdate.state':'','SonicCab/order.txt':'x'},'',{'SonicUpdate.state':126732500});assert.match(r.state,/cabinet update for Pegasus, but not its cabinet-kit folder/);assert.ok(r.open);
  r=await go({'SonicCab/order.txt':'x'});assert.match(r.state,/SonicUpdate\.state is missing/);assert.ok(r.open);
});
// RetroArch without Pegasus, as https://sonic.exposed/#games lays it out.
test('without Pegasus: games, names and pictures go into SonicCab; step 4 has a menu for each system; the user\'s files stay',async()=>{
  await usb('');const r=await run(`await drive.removeEntry('SonicCab',{recursive:true});web['/data/console-button-usage.json']=()=>new Response(JSON.stringify(${JSON.stringify(CONSOLE_DATA)}));${arcadeSetup()}${mkfiles.split('const json')[0]}
    for(const [p,x] of Object.entries({'SonicUpdate.state':'x','SonicCab/retroarch/RetroArch.apk':'a','SonicCab/systems/arcade/order.txt':'# mine\\r\\nclonefb\\r\\n','SonicCab/systems/arcade/names.txt':'clonefb = My Clone\\r\\n','SonicCab/systems/arcade/buttons/clonefb.txt':'right = COIN\\r\\n',
      'SonicCab/systems/nes/roms/Old.nes':'OLD','SonicCab/icons/Hog (USA).jpg':'MY JPG','SonicCab/systems/arcade/controls/neogame.png':'MY CONTROLS'}))await mk(drive,p,x);
    await put(roms,'Hog (USA).zip',await make({'Hog (USA).md':'HOG ROM'}));await put(roms,'Kart.32x','32X');await put(roms,'Plumber.nes','NES ROM');await put(roms,'Alex.sms','SMS');await rescan('#tab-nes');
    $('usbBtn').click();await until(()=>/NES 1/.test($('usbCounts').innerText));const out={tabs:[...document.querySelectorAll('#tabs .tab')].map(t=>t.dataset.tab),unknown:[...document.querySelectorAll('#unknownList li')].map(l=>l.textContent),emus:$('usbInfo').textContent};
    await tab('arcade');for(const n of ['goodfb','clonefb','neogame'])choose(n);for(const t of ['megadrive','sega32x','nes']){await tab(t);document.querySelector('.console-row input').click()}
    const see=e=>!!e&&getComputedStyle(e).display!=='none'&&e.getClientRects().length>0;
    out.step4={title:$('step4Title').textContent,order:['orderRemoveBtn','orderRatingBtn','menuNewBtn'].map(i=>see($(i))),find:see($('orderLogosBtn')),genesis:see($('genesisPanel')),drag:!!document.querySelector('.slot[draggable=true],.tab[draggable=true]'),look:see($('step5')),write:document.querySelector('#step6 .num').textContent,count:$('stepCount').textContent,tabs:[...document.querySelectorAll('#orderTabs .tab')].map(t=>t.dataset.folder)};
    document.querySelector('#order-sonicmenu').click();await wait(50);[...document.querySelectorAll('#orderPages .slot[data-key]')].find(s=>s.querySelector('.slot-name').textContent==='Hog (USA)').querySelector('.slot-logo').click();await until(()=>!$('logoOverlay').classList.contains('hidden')&&$('logoResults').querySelector('button'));$('logoResults').querySelector('button').click();await wait(200);
    // A built-in game gets a logo the same way.
    [...document.querySelectorAll('#orderPages .slot[data-key]')].find(s=>s.querySelector('.slot-name').textContent==='Sonic The Hedgehog 2 (World)').querySelector('.slot-logo').click();await until(()=>!$('logoOverlay').classList.contains('hidden')&&$('logoResults').querySelector('button'));$('logoResults').querySelector('button').click();await wait(200);out.builtIn=!![...document.querySelectorAll('#orderPages .slot[data-key]')].find(s=>s.querySelector('.slot-name').textContent==='Sonic The Hedgehog 2 (World)').querySelector('.slot-logo img');
    out.result=await write();const s=await snapshot();out.files=Object.keys(s).filter(k=>!k.endsWith('/')).sort();out.s=Object.fromEntries(Object.entries(s).filter(([k])=>/\\.(txt|md|nes|32x|jpg)$/.test(k)||/neogame\\.png/.test(k)));out.dirs=Object.keys(s).filter(k=>/^[^/]+\\/$/.test(k)).sort();
    out.again=await write();out.order2=(await snapshot())['SonicCab/systems/arcade/order.txt'];out.summary=$('usbCounts').innerText.replace(/\\s+/g,' ');return out`);
  assert.deepEqual(r.tabs,['arcade','megadrive','sega32x','nes']);assert.ok(r.unknown.some(x=>/Master System: sonic\.exposed does not have this system/.test(x)),r.unknown.join());assert.match(r.emus,/FinalBurn Neo/);
  assert.deepEqual(r.step4,{title:'Arrange the menu',order:[false,true,false],find:true,genesis:false,drag:true,look:false,write:'5',count:'Five',tabs:['sonicmenu','fbneo','nes']});
  assert.equal(r.result[0],'Games added',r.result[1]);assert.deepEqual(r.dirs,['SonicCab/']);const A='SonicCab/systems/arcade/';
  for(const f of ['roms/goodfb.zip','roms/clonefb.zip','roms/neogame.zip','roms/neogeo.zip','controls/goodfb.png'])assert.ok(r.files.includes(A+f),f+' in '+r.files.join(' '));
  assert.equal(r.s['SonicCab/roms/Hog (USA).md'],'HOG ROM');assert.equal(r.s['SonicCab/roms/Kart.32x'],'32X');assert.equal(r.s['SonicCab/systems/nes/roms/Plumber.nes'],'NES ROM');assert.equal(r.s['SonicCab/systems/nes/roms/Old.nes'],'OLD');
  // The chosen logo replaces the user's .jpg, which is kept under another name. Their control picture stays.
  assert.ok(r.files.includes('SonicCab/icons/Hog (USA).png'));assert.ok(r.builtIn&&r.files.includes('SonicCab/icons/Sonic The Hedgehog 2 (World).png'),'the logo chosen for a built-in game');assert.ok(!r.files.some(f=>/Sonic 3D Blast/.test(f)),'no logo is made for a built-in game by itself');assert.equal(r.s['SonicCab/icons/Hog (USA).before.jpg'],'MY JPG');assert.ok(!r.files.includes('SonicCab/icons/Hog (USA).jpg'));assert.equal(r.s[A+'controls/neogame.png'],'MY CONTROLS');
  assert.ok(!r.files.includes(A+'controls/clonefb.png'),'a game with other buttons gets no picture');
  assert.match(r.s[A+'order.txt'],/^# mine\r\nclonefb\r\n# SonicRetroARCH start.*\r\n-neogeo\r\n# SonicRetroARCH end\r\n$/);
  assert.match(r.s[A+'names.txt'],/^clonefb = My Clone\r\n# SonicRetroARCH start.*\r\ngoodfb = Good Game\r\nneogame = Neo Game\r\n# SonicRetroARCH end\r\n$/);
  assert.match(r.s[A+'buttons/goodfb.txt'],/\r\nstart = START \+ COIN\r\n$/);assert.equal(r.s[A+'buttons/neogame.txt'],undefined);assert.equal(r.s[A+'buttons/clonefb.txt'],'right = COIN\r\n');
  assert.match(r.again[1],/^3 arcade games put in SonicCab\/systems\/arcade\/roms\. 0 zips copied, 4 already there\./);assert.equal(r.order2,r.s[A+'order.txt']);
  assert.match(r.summary,/Arcade 3 Genesis 1 32X 1 NES 2/);
});
// The menu reads its theme and pictures from the stick, so they work with the kit's own update too.
test('control pictures: made with any cabinet update, also for arcade games that were already on the USB',async()=>{
  await usb('');const r=await run(`${arcadeSetup()}await serveKit(await make(${JSON.stringify(BASEKIT)}));${mkfiles.split('const json')[0]}for(const f of ['kit-features.txt'])await (await drive.getDirectoryHandle('cabinet-kit')).removeEntry(f).catch(()=>{});
    await mk(drive,'SonicUpdate.state','another update');await mk(drive,'${THEME_AT}theme.qml',${JSON.stringify(KIT_THEME)});
    $('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden')&&/✓ Pegasus/.test($('kitState').textContent));const out={off:$('arcadePanels').disabled||!$('panelsLimited').classList.contains('hidden')};
    $('arcadePanels').checked=false;choose('goodfb');await write();let s=await snapshot();out.none='ROMs/fbneo/media/goodfb/panel.png' in s;
    $('arcadePanels').checked=true;$('clearBtn').click();choose('neogame');out.result=await write();s=await snapshot();out.both=['goodfb','neogame'].map(n=>'ROMs/fbneo/media/'+n+'/panel.png' in s);out.card=/SonicRetroARCH control card start/.test(s['${THEME_AT}theme.qml']);return out`);
  assert.deepEqual([r.off,r.none,r.both,r.card],[false,false,[true,true],true],JSON.stringify(r));assert.match(r.result[1],/1 control picture made for arcade games that were already on the USB\./);
});
// Blue and red send each other's button on the 17-inch cabinet. Changing the size draws the manager's own pictures again, and only those.
test('control pictures: the 17-inch button order swaps blue and red, and redraws what is on the USB',async()=>{
  await usb('');const r=await run(`${arcadeSetup()}await serveKit(await make(${JSON.stringify(BASEKIT)}));${mkfiles.split('const json')[0]}
    $('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden')&&/✓ Pegasus/.test($('kitState').textContent));const on=()=>document.querySelector('input[name=layout]:checked').value,set=v=>document.querySelector('input[name=layout][value="'+v+'"]').click(),out={start:on()};
    choose('goodfb');choose('neogame');out.first=await write();let s=await snapshot();out.file='SonicRetroARCH-manager/button-order.txt' in s;const png=async n=>{const h=await (await (await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('fbneo')).getDirectoryHandle('media')).getDirectoryHandle(n)).getFileHandle('panel.png');return h},bytes=async n=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await (await (await png(n)).getFile()).arrayBuffer()))].join();
    const own=await (await png('neogame')).createWritable();await own.write('MY OWN');await own.close();const a=await bytes('goodfb'),b=await bytes('neogame');$('clearBtn').click();await wait(100);out.off=$('writeBtn').disabled;
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,x,y,...z){texts.push([String(t),x]);return fill.call(this,t,x,y,...z)};
    set('17');await wait(50);out.summary=$('writeSummary').textContent;out.result=await write();out.changed=[a!==await bytes('goodfb'),b!==await bytes('neogame')];out.saved=(await snapshot())['SonicRetroARCH-manager/button-order.txt'];out.after=$('writeBtn').disabled;
    set('19');await wait(50);await write();out.back=a===await bytes('goodfb');return out`);
  assert.deepEqual([r.start,r.file,r.off,r.after],['19',true,true,true]);assert.doesNotMatch(r.first[1],/drawn again/,'new pictures were drawn twice');assert.match(r.summary,/17-inch button order/);assert.match(r.result[1],/1 control picture drawn again for the 17-inch button order\./);assert.deepEqual(r.changed,[true,false]);assert.match(r.saved,/^17-inch/);assert.equal(r.back,true);
});
// The buttons in a game: ours by default, the kit's by choice. The hints on our own pictures and in the menu follow; the settings go through server.py.
// goodfb with two buttons, so its third one is free.
const TWO_BUTTONS={games:EXTRA.games.map(g=>g.name==='goodfb'?{...g,buttons:2}:g)};
test('buttons in a game: ours by default, the kit\'s own on request, and the hints follow',async()=>{
  await usb('');const r=await run(`${arcadeSetup(LISTS,TWO_BUTTONS)}await serveKit(await make(${JSON.stringify(BASEKIT)}));${mkfiles.split('const json')[0]}const out={},sent=[],unsaved=()=>{const e=new Event('beforeunload',{cancelable:true});window.onbeforeunload(e);return e.defaultPrevented};let stored=undefined,fail='',freshNow=true,keysNow=true;
    web['/usb/match']=()=>new Response(JSON.stringify({ok:true,root:'E:',free:5e9,total:8e9,fs:'FAT32',...(stored===undefined?{}:{buttons:stored,arcadeFresh:freshNow,arcadeKeys:keysNow})}));
    const real=window.fetch;window.fetch=async(u,o)=>{if(String(u)!=='/usb/buttons')return real(u,o);const b=JSON.parse(o.body);sent.push(b.way);if(!fail)freshNow=keysNow=true;if(fail)return new Response(JSON.stringify({ok:false,error:fail}));stored=b.way;return new Response('{"ok":true}')};
    const KITLINE='text: "HOLD 1P IN GAME = MENU (RESUME / RESTART)"',THEME='pegasus-frontend/themes/oneup/theme.qml';
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...z){if(this.canvas.width===1280&&/GAME MENU|COIN|^START$/.test(t))texts.push(String(t));return fill.call(this,t,...z)};
    const on=()=>document.querySelector('input[name=buttons]:checked').value,off=()=>document.querySelector('input[name=buttons]').disabled,set=v=>document.querySelector('input[value="'+v+'"]:is([name=buttons],[name=layout])').click(),again=async()=>{$('usbBtn').click();await wait(500)};
    const picture=async n=>{const h=await (await (await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('fbneo')).getDirectoryHandle('media')).getDirectoryHandle(n)).getFileHandle('panel.png');return h},bytes=async n=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await (await (await picture(n)).getFile()).arrayBuffer()))].join();
    $('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden')&&/✓ Pegasus/.test($('kitState').textContent));await put(await drive.getDirectoryHandle('cabinet-kit'),'kit.txt','202612191-x');await mk(drive,THEME,KITLINE);
    // A server without an answer: the kit's own, and nothing can be changed.
    await again();out.cannot=[on(),off(),$('writeBtn').disabled];choose('goodfb');choose('neogame');await write();out.none=[sent.length+(window.coins?.length||0),texts.splice(0)[0],(await snapshot())[THEME]===KITLINE];
    const own=await (await picture('neogame')).createWritable();await own.write('MY OWN');await own.close();const a=await bytes('goodfb'),b=await bytes('neogame');$('clearBtn').click();
    stored='none';await again();out.first=[on(),off(),$('writeBtn').disabled,$('writeSummary').textContent,unsaved()];
    fail='disk full';out.failed=await write();out.kept=[a===await bytes('goodfb'),(await snapshot())[THEME]===KITLINE];fail='';sent.length=0;texts.length=0;out.noCoins=!window.coins;window.coinAnswer={ok:true,changed:1,smooth:1};
    out.ours=await write();out.coins=window.coins.splice(0);out.menuText=(await snapshot())['ROMs/fbneo/metadata.pegasus.txt'];out.sent=[...sent];out.hint=[...new Set(texts.splice(0))];out.changed=[a!==await bytes('goodfb'),b===await bytes('neogame')];let s=await snapshot();out.theme=s[THEME];out.marker=s['SonicRetroARCH-manager/button-hints.txt'];out.after=$('writeBtn').disabled;
    await mk(drive,THEME,'text: "1P + RED IN GAME = MENU (RESUME / RESTART)"');set('17');await wait(50);await write();out.older=(await snapshot())[THEME];set('19');await wait(50);await write();
    window.coinAnswer={ok:true,changed:1,smooth:0};set('kit');await wait(50);out.unsaved=unsaved();out.asked=$('writeSummary').textContent;window.coins.length=0;out.back=await write();out.coinsBack=window.coins.splice(0);s=await snapshot();out.menuBack=s['ROMs/fbneo/metadata.pegasus.txt'];out.end=[sent.at(-1),a===await bytes('goodfb'),s[THEME]===KITLINE,$('writeBtn').disabled];
    await again();out.stays=[on(),$('writeBtn').disabled];freshNow=false;await again();out.fresh=[on(),$('writeBtn').disabled,$('writeSummary').textContent,unsaved()];out.fresh2=await write();out.fresh3=[sent.at(-1),$('writeBtn').disabled];
    keysNow=false;await again();out.keys=[on(),$('writeBtn').disabled,$('writeSummary').textContent];window.coinAnswer={ok:false,error:'disk full'};out.keys2=await write();out.keys3=[sent.at(-1),$('writeBtn').disabled];return out`);
    assert.deepEqual(r.cannot,['kit',true,true]);assert.deepEqual(r.none,[0,'HOLD 1P FOR 2 SEC: GAME MENU',true]);
  assert.deepEqual(r.first.slice(0,3),['ours',false,false]);assert.match(r.first[3],/1P \+ red for the menu.*only button settings and hints change/);assert.equal(r.first[4],false,'the default is no change of the user');
  assert.match(r.failed.join(' '),/could not be changed: disk full/);assert.deepEqual(r.kept,[true,true],'hints of settings that were not written');
  assert.match(r.ours.join(' '),/1P \+ red opens the game menu/);assert.match(r.ours.join(' '),/1 control picture drawn again for the new button hints\./);assert.deepEqual(r.sent,['ours19']);assert.deepEqual([...r.hint].sort(),['1P + RED: GAME MENU','COIN','START'],'the coin and the start stand at 2P and 1P');assert.deepEqual(r.changed,[true,true]);
  assert.equal(r.theme,'text: "HOLD 1P + 2P IN GAME = EXIT"');assert.equal(r.older,r.theme,'the words from before are brought up to date');assert.match(r.marker,/^ours4:/);assert.equal(r.after,true);
  assert.equal(r.unsaved,true);assert.match(r.asked,/Buttons in a game: old \(hold 1P/);assert.match(r.back.join(' '),/the old ones again/);assert.deepEqual(r.end,['kit',true,true,true]);assert.deepEqual(r.stays,['kit',true]);
  // The free button of a game with two buttons is a coin; one with three has none. The text in the menu says so, and all of it goes with the kit's buttons.
  assert.equal(r.noCoins,true,'coins without our buttons');assert.deepEqual(r.coins,[{fbneo:{goodfb:true,neogame:false}}]);assert.match(r.ours.join(' '),/A free button is a coin too in 1 arcade game\. Mushihime-sama does not freeze every minute any more: its snapshots are off\./);assert.doesNotMatch(r.back.join(' '),/Mushihime/);
  assert.match(r.menuText,/Buttons left to right: Coin, Punch, Kick\./);assert.match(r.menuText,/Buttons left to right: Bomb, Shoot, Jump\./);assert.deepEqual(r.coinsBack,[{fbneo:{goodfb:false,neogame:false}}]);assert.match(r.menuBack,/Buttons left to right: Punch, Kick\./);
  // A stick from before player 2's buttons were no keyboard.
  assert.deepEqual(r.keys.slice(0,2),['kit',false]);assert.match(r.keys[2],/Arcade buttons: a small fix.*only settings change/);assert.match(r.keys2.join(' '),/Arcade games do not go to their test menu by themselves any more, and in MAME 2003-Plus player 2's buttons do not add credits\..*The coin on a free button could not be set: disk full/);assert.deepEqual(r.keys3,['kit',true]);
  // A stick from before arcade games started fresh: the write button offers that, and the buttons stay as they were chosen.
  assert.deepEqual([r.fresh[0],r.fresh[1]],['kit',false]);assert.match(r.fresh[2],/Arcade games start fresh each time.*only settings change/);assert.match(r.fresh2.join(' '),/^Buttons saved Arcade games start fresh each time now\.$/);assert.deepEqual(r.fresh3,['kit',true]);
});
// 1P and 2P on the control picture, their fields in the editor, and the logo of a game that was on the stick before.
test('control pictures: 1P and 2P say start and coin in arcade games, can be changed in the editor, and a logo that comes later is drawn in',async()=>{
  await usb('');const r=await run(`${arcadeSetup()}await serveKit(await make(${JSON.stringify(BASEKIT)}));${mkfiles.split('const json')[0]}${ARRANGE_HELPERS}const out={},tab=async t=>{[...document.querySelectorAll('#orderTabs .tab')].find(b=>t.test(b.textContent)).click();await wait(200)};let stored='ours19';
    web['/usb/match']=()=>new Response(JSON.stringify({ok:true,root:'E:',free:5e9,total:8e9,fs:'FAT32',buttons:stored,arcadeFresh:true}));const real=window.fetch;window.fetch=async(u,o)=>{if(String(u)!=='/usb/buttons')return real(u,o);stored=JSON.parse(o.body).way;return new Response('{"ok":true}')};
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,x,y,...z){if(this.canvas.width===1280&&y>335&&y<360&&this.font.includes('Arial Black'))texts.push(t+(x<640?' 1P':' 2P'));return fill.call(this,t,x,y,...z)};
    const open=async t=>{texts.length=0;slot(t).querySelector('.slot-ctl').click();await until(()=>!$('ctlOverlay').classList.contains('hidden'));await wait(300);return [$('ctlWhite1').value,$('ctlWhite2').value,[...new Set(texts)].sort()]},at=async(n,f)=>(await (await (await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('fbneo')).getDirectoryHandle('media')).getDirectoryHandle(n)).getFileHandle(f)).getFile();
    // How much red stands in the logo's place of a control picture.
    const redIn=async b=>{const i=await createImageBitmap(b),c=document.createElement('canvas');c.width=1280;c.height=1024;const x=c.getContext('2d');x.drawImage(i,0,0);const d=x.getImageData(290,10,700,205).data;let n=0;for(let k=0;k<d.length;k+=4)if(d[k]>200&&d[k+1]<60&&d[k+2]<60)n++;return n};
    $('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden')&&/✓ Pegasus/.test($('kitState').textContent));await put(await drive.getDirectoryHandle('cabinet-kit'),'kit.txt','202612191-x');await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});await mk(drive,'ROMs/nes/Mario Test (USA).nes','M');
    $('usbBtn').click();await wait(500);choose('goodfb');await wait(100);await tab(/^Arcade/i);out.auto=await open('Good Game');btn('ctlSaveBtn');out.same=!slot('Good Game').querySelector('.slot-ctl.mine');await write();out.bare=await redIn(await at('goodfb','panel.png'));
    // The game is only on the stick now: its zip is gone from the folder of step 2. Its logo comes later, with the control pictures on and then off.
    $('clearBtn').click();await roms.removeEntry('goodfb.zip');await rescan();out.gone=!document.querySelector('.arcade-row[data-name="goodfb"]');$('usbBtn').click();await wait(600);
    const blue=await new Promise(ok=>{const c=document.createElement('canvas');c.width=200;c.height=100;const x=c.getContext('2d');x.fillStyle='#00f';x.fillRect(0,0,200,100);c.toBlob(ok)}),logo=async b=>{await tab(/^Arcade/i);slot('Good Game').querySelector('.slot-logo').click();await until(()=>!$('logoOverlay').classList.contains('hidden'));const dt=new DataTransfer();dt.items.add(new File([b],'l.png',{type:'image/png'}));$('logoFile').files=dt.files;$('logoFile').dispatchEvent(new Event('change'));await wait(500);await write();return redIn(await at('goodfb','panel.png'))};
    out.later=await logo(red);tick('arcadePanels',false);out.off=await logo(blue);tick('arcadePanels',true);
    // Own words, none at all, and back.
    await open('Good Game');texts.length=0;type('ctlWhite1','Go');type('ctlWhite2','');await wait(300);out.live=[...new Set(texts)];btn('ctlSaveBtn');await write();const saved=async()=>{const g=JSON.parse((await snapshot())['SonicRetroARCH-manager/controls.json']).games['fbneo/goodfb.zip'];return g&&[g.white1,g.white2]};out.saved=await saved();out.again=(await open('Good Game')).slice(0,2);
    type('ctlWhite1','Start');type('ctlWhite2','Coin');type('ctlBlue','Jump');btn('ctlSaveBtn');await write();out.auto2=await saved();
    await tab(/^NES/);out.nes=await open('Mario Test (USA)');btn('ctlCancelBtn');
    // With the old buttons nothing is known about coin and start.
    document.querySelector('input[value=kit][name=buttons]').click();await tab(/^Arcade/i);out.kit=await open('Good Game');btn('ctlCancelBtn');return out`);
  assert.deepEqual(r.auto,['Start','Coin',['COIN 2P','START 1P']]);assert.ok(r.same,'the automatic labels count as a change');assert.equal(r.bare,0);assert.ok(r.gone);assert.ok(r.later>2000,`the logo is not in the control picture: ${r.later}`);assert.equal(r.off,0,'with the control pictures off the old logo stays in the picture');
  assert.deepEqual(r.live.at(-1),'GO 1P');assert.deepEqual(r.saved,['Go','']);assert.deepEqual(r.again,['Go','']);assert.deepEqual(r.auto2,[null,null],'the automatic labels are kept as the user\'s');assert.deepEqual(r.nes,['','',[]]);assert.deepEqual(r.kit,['','',[]]);
});
// The words of the hint in our own menu look are the ones the switch knows.
test('buttons in a game: the menu look has the hint that the switch changes',async()=>{
  await usb('');const r=await run(`const t=await (await fetch('/templates/menu-look.qml')).text(),page=await (await fetch('/')).text(),w=/MENU_HINTS=\\[\\['([^']+)','([^']+)'/.exec(page);return [w[1],w[2]].map(x=>t.split(x).length-1)`);assert.deepEqual(r,[1,0]);
});
// Sticks from before 2026-12-25 have the wrong 19-inch order: the write button offers the new one by itself, and only our own pictures and texts change.
test('control pictures: a stick with the old 19-inch button order gets the right one',async()=>{
  await usb('');const r=await run(`${arcadeSetup()}await serveKit(await make(${JSON.stringify(BASEKIT)}));${mkfiles.split('const json')[0]}const out={},ORDER='SonicRetroARCH-manager/button-order.txt',META='ROMs/fbneo/metadata.pegasus.txt';
    $('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden')&&/✓ Pegasus/.test($('kitState').textContent));choose('goodfb');choose('neogame');await write();
    const at=async p=>{const a=p.split('/'),n=a.pop();let d=drive;for(const x of a)d=await d.getDirectoryHandle(x);return d.getFileHandle(n)},put2=async(p,x)=>{const w=await (await at(p)).createWritable();await w.write(x);await w.close()},bytes=async p=>new Uint8Array(await (await (await at(p)).getFile()).arrayBuffer());
    const good='ROMs/fbneo/media/goodfb/panel.png',mine='ROMs/fbneo/media/neogame/panel.png',right=await bytes(good),s=await snapshot();out.line=/left to right: .*/.exec(s[META])[0];out.order=s[ORDER];
    await put2(good,new Blob([right,'old']));await put2(mine,'MY OWN');await put2(META,s[META].replace(out.line,'left to right: Punch, Kick, Button 3.')+'\\ngame: Mine\\nfile: mine.zip\\ndescription: Buttons left to right: as I say.\\n');
    const again=async()=>{$('usbBtn').click();await wait(400);await until(()=>!$('writeBtn').disabled)};
    await put2(ORDER,'19-inch button order on the control pictures (SonicRetroARCH manager)\\n');$('clearBtn').click();await again();out.summary=$('writeSummary').textContent;out.result=await write();
    const t=await snapshot();out.same=(await bytes(good)).join()===right.join();out.kept=t[mine];out.meta=t[META];out.now=t[ORDER];out.after=$('writeBtn').disabled;
    // The same without the file: the pictures alone say it.
    await put2(good,new Blob([right,'old']));await (await drive.getDirectoryHandle('SonicRetroARCH-manager')).removeEntry('button-order.txt');await again();out.noFile=await write();out.same2=(await bytes(good)).join()===right.join();return out`);
  assert.equal(r.line,'left to right: Button 3, Punch, Kick.');assert.match(r.order,/^19-inch.*checked on a cabinet/);assert.match(r.summary,/19-inch button order/);assert.match(r.result[1],/1 control picture drawn again for the 19-inch button order\./);
  assert.ok(r.same,'the old picture is still there');assert.equal(r.kept,'MY OWN');assert.match(r.meta,/left to right: Button 3, Punch, Kick\./);assert.match(r.meta,/left to right: as I say\./);assert.equal(r.now,r.order);assert.equal(r.after,true);
  assert.match(r.noFile[1],/1 control picture drawn again/);assert.ok(r.same2);
});
// The colours were pressed and read on a 19-inch cabinet: blue 96, orange 97, red 99. The kit makes them the RetroPad's Y, B and A.
test('control pictures: blue, orange and red name the right button of each console, on both cabinets',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${ARRANGE_HELPERS}const out={},mk=async(p,t)=>{const a=p.split('/'),n=a.pop();let d=drive;for(const x of a)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)};
    for(const [p,t] of Object.entries(${JSON.stringify({...BASEKIT,'ROMs/megadrive/metadata.pegasus.txt':MD_HEAD,'ROMs/megadrive/Star Trawler.bin':'S','ROMs/megadrive/Slop Storm.bin':'S','ROMs/snes/metadata.pegasus.txt':SNES_HEAD,'ROMs/snes/Some Game (USA).sfc':'S','ROMs/nes/metadata.pegasus.txt':NES_HEAD,'ROMs/nes/Mario Test (USA).nes':'M'})}))await mk(p,t);
    const stop=answer([false]);$('usbBtn').click();await until(()=>document.querySelector('#order-megadrive')&&document.querySelector('#order-snes'));await wait(200);
    for(const size of ['19','17']){document.querySelector('input[name=layout][value="'+size+'"]').click();
      for(const [f,t] of [['megadrive','Star Trawler'],['megadrive','Slop Storm'],['snes','Some Game'],['nes','Mario Test']]){$('order-'+f).click();await wait(150);[...document.querySelectorAll('#orderPages .slot')].find(s=>s.textContent.includes(t)).querySelector('.slot-ctl').click();await until(()=>!$('ctlOverlay').classList.contains('hidden'));await wait(200);
        const c=['Blue','Orange','Red'];out[size+' '+t]={letters:c.map(x=>/\\((.*)\\)/.exec($('ctl'+x+'Label').textContent)?.[1]||''),labels:c.map(x=>$('ctl'+x).value),notes:$('ctlNotes').value};btn('ctlCancelBtn')}}
    stop();return out`);
  const letters=k=>r[k].letters.join();
  assert.deepEqual(['19 Star Trawler','19 Some Game','19 Mario Test'].map(letters),['A,B,C','Y,B,A','Select,B,A']);assert.deepEqual(['17 Star Trawler','17 Some Game','17 Mario Test'].map(letters),['C,B,A','A,B,Y','A,B,Select']);
  assert.deepEqual(r['19 Star Trawler'].labels,['Send crew','Fire','Throw net']);assert.deepEqual(r['17 Star Trawler'].labels,['Throw net','Fire','Send crew']);
  assert.match(r['19 Slop Storm'].notes,/orange fire, red fire ahead, blue Delete key/);assert.match(r['17 Slop Storm'].notes,/orange fire, blue fire ahead, red Delete key/);
});
test('Team Encoder: the games can be moved; order.txt keeps its comments, hidden games and names without a file',async()=>{
  const ORDER='# Sonic cabinet display order.\n# One game per line.\n\n# page 1\nHog (USA)\nSonic The Hedgehog 2 (World)\nDisc Game\nLost Game\n\n# page 2\nAlex\n\n# ---- hidden ----\n\n-Sonic The Hedgehog (USA, Europe)\n';
  await usb('');const r=await run(`$('arcadePanels').checked=false;await drive.removeEntry('SonicCab',{recursive:true});${arcadeSetup()}${mkfiles.split('const json')[0]}${ARRANGE_HELPERS}
    for(const [p,x] of Object.entries({'SonicUpdate.state':'x','SonicCab/order.txt':${JSON.stringify(ORDER)},'SonicCab/roms/Hog (USA).md':'H','SonicCab/roms/Alex.sms':'A','SonicCab/roms/Zed.32x':'Z','SonicCab/roms/Disc Game/Disc Game.cue':'c','SonicCab/roms/Disc Game/Disc Game.md':'m'}))await mk(drive,p,x);
    $('usbBtn').click();await until(()=>slot('Zed'));await wait(200);
    const read=()=>[...document.querySelectorAll('#orderPages .slot[data-key]')].map(s=>s.querySelector('.slot-name').textContent+(s.querySelector('.sys')?' | '+s.querySelector('.sys').textContent:'')),drop=async (a,b)=>{drag(a,b);await wait(30)};
    const out={start:slots(),labels:read(),pages:pages(),title:$('step4Title').textContent,hint:$('step4Hint').textContent,hidden:$('orderHidden').textContent,off:$('writeBtn').disabled,stars:document.querySelectorAll('.slot-fav').length,locked:['Sonic The Hedgehog 2 (World)','Lost Game'].map(n=>slot(n).querySelector('.slot-logo').disabled)};
    await drop('Zed','Hog (USA)');await drop('Hog (USA)','Sonic The Hedgehog 2 (World)');out.moved=slots();out.summary=$('writeSummary').textContent;
    const before=await snapshot();let stop=answer([]);out.result=await write();stop();const after=await snapshot();out.changed=Object.keys({...before,...after}).filter(k=>before[k]!==after[k]);out.text=after['SonicCab/order.txt'];
    await reread();out.back=slots();out.clean=$('writeBtn').disabled;
    // A stick without order.txt: the cabinet's own order, then a new one in a new file.
    await sonicGone();await reread();out.none=slots();btn('orderNameBtn');await wait(30);out.az=slots();stop=answer([]);out.result2=await write();stop();out.text2=(await snapshot())['SonicCab/order.txt'];return out`.replace('sonicGone()',"(await drive.getDirectoryHandle('SonicCab')).removeEntry('order.txt')"));
  const S2='Sonic The Hedgehog 2 (World)',S3='Sonic 3D Blast (USA, Europe, Korea) (En)',BEAN="Dr. Robotnik's Mean Bean Machine (USA)",S1='Sonic The Hedgehog (USA, Europe)';
  assert.deepEqual(r.start,['Hog (USA)',S2,'Disc Game','Lost Game','Alex',S3,BEAN,'Zed'],'games that are not named: the built-in ones, then A to Z');assert.deepEqual(r.pages,['4:4','4:4']);
  assert.equal(r.labels[0],'Hog (USA) | Genesis');assert.equal(r.labels[1],S2+' | Built in');assert.equal(r.labels[3],'Lost Game | No game file');
  assert.equal(r.title,'Arrange the menu');assert.ok(!/SonicEncoder|not arranged/.test(r.hint),r.hint);assert.equal(r.hidden,`Hidden on the cabinet: ${S1}.`);assert.deepEqual([r.off,r.stars,r.locked],[true,0,[false,true]],'a built-in game can get a logo, a name without a game cannot');
  assert.deepEqual(r.moved,['Zed',S2,'Hog (USA)','Disc Game','Lost Game','Alex',S3,BEAN]);assert.match(r.summary,/Menu order: the games/);
  assert.deepEqual(r.result,['Menu order saved','Menu order saved.']);assert.deepEqual(r.changed,['SonicCab/order.txt']);
  assert.equal(r.text,['# Sonic cabinet display order.','# One game per line.','','# page 1','Zed',S2,'Hog (USA)','Disc Game','','# page 2','Lost Game','Alex',S3,BEAN,'','# ---- hidden ----',`-${S1}`,''].join('\n'));
  assert.deepEqual(r.back,r.moved,'not read back');assert.ok(r.clean);
  assert.deepEqual(r.none,[S1,S2,S3,BEAN,'Alex','Disc Game','Hog (USA)','Zed']);assert.deepEqual(r.az,['Alex','Disc Game',BEAN,'Hog (USA)',S3,S1,S2,'Zed']);
  assert.equal(r.text2,['# page 1',...r.az.slice(0,4),'','# page 2',...r.az.slice(4),''].join('\r\n'));
});
// sonic.exposed: the Sega games are one menu (SonicCab/order.txt, four to a page); every other system has its own order.txt, nine to a page.
test('sonic.exposed: the games can be moved in every system; each order.txt keeps its comments, hidden games and the manager\'s own part',async()=>{
  const SEGA='# Sega order.\n\n# page 1\nHog (USA)\nSonic The Hedgehog 2 (World)\n\n# ---- hidden ----\n\n-Sonic The Hedgehog (USA, Europe)\n',MINE='# SonicRetroARCH start: the game manager writes this part and replaces it each time\r\n-neogeo\r\n# SonicRetroARCH end\r\n';
  await usb('');const r=await run(`$('arcadePanels').checked=false;await drive.removeEntry('SonicCab',{recursive:true});${arcadeSetup()}${mkfiles.split('const json')[0]}${ARRANGE_HELPERS}
    for(const [p,x] of Object.entries({'SonicUpdate.state':'x','SonicCab/retroarch/RetroArch.apk':'a','SonicCab/order.txt':${JSON.stringify(SEGA)},'SonicCab/roms/Hog (USA).md':'H','SonicCab/roms/Zed.32x':'Z',
      'SonicCab/systems/arcade/order.txt':${JSON.stringify('# ARCADE: nine to a page.\r\nxmen\r\nLost\r\n-oldone\r\n'+MINE)},'SonicCab/systems/arcade/roms/xmen.zip':'x','SonicCab/systems/arcade/roms/frogger.zip':'f','SonicCab/systems/arcade/roms/galaga.zip':'g','SonicCab/systems/arcade/roms/neogeo.zip':'n','SonicCab/systems/arcade/roms/oldone.zip':'o',
      'SonicCab/systems/nes/order.txt':'# NES\\n','SonicCab/systems/nes/roms/Mario.nes':'M','SonicCab/systems/nes/roms/Zelda.nes':'Z'}))await mk(drive,p,x);
    $('usbBtn').click();await until(()=>slot('Zed')&&document.querySelector('#order-nes'));await wait(200);
    const open=async f=>{document.querySelector('#order-'+f).click();await wait(50)},drop=async (a,b)=>{drag(a,b);await wait(30)},tabs=()=>[...document.querySelectorAll('#orderTabs .tab')].map(t=>t.dataset.folder+':'+t.firstChild.textContent);
    const out={tabs:tabs(),title:$('step4Title').textContent,hint:$('step4Hint').textContent,sega:slots(),segaPages:pages(),hidden:$('orderHidden').textContent,off:$('writeBtn').disabled};
    await open('fbneo');out.arcade=slots();out.arcadePages=pages();out.help=$('orderHelp').textContent;out.arcadeHidden=$('orderHidden').textContent;await drop('galaga','xmen');out.arcade2=slots();
    await open('nes');out.nes=slots();await drop('Zelda','Mario');out.nes2=slots();out.summary=$('writeSummary').textContent;
    const before=await snapshot();let stop=answer([]);out.result=await write();stop();let s=await snapshot();out.changed=Object.keys({...before,...s}).filter(k=>before[k]!==s[k]).sort();out.arcadeText=s['SonicCab/systems/arcade/order.txt'];out.nesText=s['SonicCab/systems/nes/order.txt'];
    await reread();out.clean=$('writeBtn').disabled;await open('fbneo');out.arcadeBack=slots();await open('nes');out.nesBack=slots();
    // The Sega games, as on Team Encoder's menu.
    await open('sonicmenu');await drop('Zed','Hog (USA)');out.sega2=slots();stop=answer([]);out.result2=await write();stop();const s2=await snapshot();out.changed2=Object.keys({...s,...s2}).filter(k=>s[k]!==s2[k]);out.segaText=s2['SonicCab/order.txt'];return out`);
  const S2='Sonic The Hedgehog 2 (World)',S3='Sonic 3D Blast (USA, Europe, Korea) (En)',BEAN="Dr. Robotnik's Mean Bean Machine (USA)",S1='Sonic The Hedgehog (USA, Europe)';
  assert.deepEqual(r.tabs,['sonicmenu:Sega','fbneo:Arcade','nes:NES']);assert.equal(r.title,'Arrange the menu');assert.match(r.hint,/Each system has its own list/);assert.ok(r.off);
  assert.deepEqual(r.sega,['Hog (USA)',S2,S3,BEAN,'Zed']);assert.deepEqual(r.segaPages,['4:4','4:1']);assert.equal(r.hidden,`Hidden on the cabinet: ${S1}.`);
  assert.deepEqual(r.arcade,['xmen','frogger','galaga'],'the named game first, the others by name; hidden zips are left out');assert.deepEqual(r.arcadePages,['9:3']);assert.match(r.help,/one page of the cabinet's menu: 9 games\./);assert.equal(r.arcadeHidden,'Hidden on the cabinet: oldone.','not the zips the manager hides itself');
  assert.deepEqual(r.arcade2,['galaga','xmen','frogger']);assert.deepEqual(r.nes,['Mario','Zelda']);assert.deepEqual(r.nes2,['Zelda','Mario']);assert.match(r.summary,/Menu order: Arcade, NES/);
  assert.deepEqual(r.result,['Menu order saved','Menu order saved.']);assert.deepEqual(r.changed,['SonicCab/systems/arcade/order.txt','SonicCab/systems/nes/order.txt']);
  assert.equal(r.arcadeText,['# ARCADE: nine to a page.','','# page 1','galaga','xmen','frogger','Lost','','# hidden','-oldone',''].join('\r\n')+MINE);
  assert.equal(r.nesText,'# NES\n\n# page 1\nZelda\nMario\n');assert.ok(r.clean);assert.deepEqual([r.arcadeBack,r.nesBack],[r.arcade2,r.nes2],'read back from the stick');
  assert.deepEqual(r.sega2,['Zed','Hog (USA)',S2,S3,BEAN]);assert.deepEqual(r.result2,['Menu order saved','Menu order saved.']);assert.deepEqual(r.changed2,['SonicCab/order.txt']);
  assert.equal(r.segaText,['# Sega order.','','# page 1','Zed','Hog (USA)',S2,S3,'','# page 2',BEAN,'','# ---- hidden ----',`-${S1}`,''].join('\n'));
});
// Team Encoder's own menu: Sega games only, all in SonicCab/roms. order.txt stays as it is when nothing was moved.
test('Team Encoder: only Sega games are offered; they go into SonicCab/roms with their pictures, and nothing else changes',async()=>{
  for(const is17 of [false,true]){
    await usb('');const up=is17?'SonicUpdate17.state':'SonicUpdate.state',r=await run(`await drive.removeEntry('SonicCab',{recursive:true});${arcadeSetup()}${mkfiles.split('const json')[0]}
      for(const [p,x] of Object.entries({'${up}':'x','SonicCab/order.txt':'Mine\\r\\n-Hidden\\r\\n','SonicCab/roms/Mine.md':'MINE','SonicCab/roms/Hidden.md':'HIDDEN'}))await mk(drive,p,x);
      await put(roms,'Hog (USA).zip',await make({'Hog (USA).md':'HOG ROM'}));await put(roms,'Kart.32x','32X');await put(roms,'Alex.sms','SMS');await put(roms,'Pocket.gg','GG');await put(roms,'Plumber.nes','NES ROM');await rescan('#tab-nes');choose('goodfb');
      $('usbBtn').click();await until(()=>/Genesis 1/.test($('usbCounts').innerText)&&document.querySelector('#tab-gamegear'));const out={tabs:[...document.querySelectorAll('#tabs .tab')].map(t=>t.dataset.tab),unknown:[...document.querySelectorAll('#unknownList li')].map(l=>l.textContent).join(),notes:$('scanNotes').textContent,ready:$('readyCount').textContent};
      for(const t of ['megadrive','sega32x','mastersystem','gamegear']){await tab(t);document.querySelector('.console-row input').click()}
      out.step4=[...document.querySelectorAll('#orderTabs .tab')].map(t=>t.dataset.folder);out.result=await write();const s=await snapshot();out.files=Object.keys(s).filter(k=>!k.endsWith('/')&&!/^SonicRetroARCH-manager/.test(k)).sort();out.order=s['SonicCab/order.txt'];out.hog=s['SonicCab/roms/Hog (USA).md'];
      $('checkBtn').click();await wait(100);await until(()=>!$('checkResult').classList.contains('hidden'));out.check=[...$('checkResult').querySelectorAll('.check-line')].filter(l=>l.dataset.level==='bad').map(l=>l.textContent);out.limited=!$('panelsLimited').classList.contains('hidden');return out`);
    assert.deepEqual(r.tabs,['megadrive','sega32x','mastersystem','gamegear']);assert.match(r.unknown,/NES: Team Encoder's menu does not have this system/);assert.match(r.notes,/Arcade games are left out/);assert.equal(r.ready,'');
    assert.deepEqual(r.step4,['sonicmenu']);assert.equal(r.result[0],'Games added',r.result[1]);assert.match(r.result[1],/^4 games copied/);assert.ok(!/not on this stick yet/.test(r.result[1]));
    for(const f of ['Hog (USA).md','Kart.32x','Alex.sms','Pocket.gg','Mine.md','Hidden.md'])assert.ok(r.files.includes('SonicCab/roms/'+f),f+' in '+r.files.join());
    assert.ok(r.files.every(f=>/^SonicCab\/(roms|icons|controls)\/|^SonicCab\/order\.txt$|^SonicUpdate/.test(f)),r.files.join());assert.equal(r.order,'Mine\r\n-Hidden\r\n');assert.equal(r.hog,'HOG ROM');assert.deepEqual(r.check,[]);assert.equal(r.limited,is17);
    if(is17)assert.ok(!r.files.some(f=>/controls\//.test(f)));
  }
});
test('without Pegasus: the stick check names the BIOS files that are needed, recommended, optional and there; the saves use the SonicCab places',async()=>{
  await usb('');const r=await run(`${arcadeSetup()}${mkfiles.split('const json')[0]}await drive.removeEntry('SonicCab',{recursive:true});web['/usb/match']=()=>new Response('{"ok":false}');web['/drives']=()=>new Response('[{"root":"E:","label":"USB","free":5000000000,"total":8000000000,"fs":"FAT32"}]');
    const P='Android/data/com.retroarch/files/';for(const [p,x] of Object.entries({'SonicUpdate.state':'x','SonicCab/retroarch/RetroArch.apk':'a','SonicCab/roms/Hog.md':'x','SonicCab/roms/Packed.zip':'z','SonicCab/icons/Hog.png':'p','SonicCab/systems/nes/roms/Disk.fds':'d','SonicCab/systems/nes/roms/Empty.nes':'',
      'SonicCab/systems/psx/roms/Racer (Europe).chd':'p','SonicCab/systems/gba/roms/Pocket.gba':'g','SonicCab/systems/pce/roms/Cd Game.cue':'c','SonicCab/retroarch/system/syscard3.pce':'b',
      [P+'PicoDrive/Hog.srm']:'s',[P+'Snes9x/A.state.auto']:'s',[P+'saves/Snes9x/Old.srm']:'other'}))await mk(drive,p,x);
    await mk(drive,'SonicCab/systems/arcade/roms/neogame.zip',await make(${JSON.stringify(ROMS.neogame)}));await mk(drive,'SonicCab/systems/arcade/roms/goodfb.zip',await make(${JSON.stringify(ROMS.goodfb)}));
    $('usbBtn').click();await until(()=>/^2 save files/.test($('savesState').textContent));const before=JSON.stringify(await snapshot()),check=async()=>{$('checkBtn').click();await wait(100);await until(()=>!$('checkResult').classList.contains('hidden'));return [...$('checkResult').querySelectorAll('.check-line')].map(l=>[l.dataset.level,l.querySelector('b').textContent,[...l.querySelectorAll('li')].map(x=>x.textContent)])};
    const out={lines:await check(),same:before===JSON.stringify(await snapshot())};await mk(drive,'SonicCab/retroarch/system/fbneo/neogeo.zip',await make(${JSON.stringify(ROMS.neogeo)}));out.lines2=await check();await mk(drive,'SonicCab/retroarch/system/scph5501.bin','u');out.lines3=await check();
    // The same game as a .7z, without and with its BIOS.
    const at=async p=>{let d=drive;for(const n of p.split('/'))d=await d.getDirectoryHandle(n);return d};await (await at('SonicCab/systems/arcade/roms')).removeEntry('neogame.zip');await (await at('SonicCab/retroarch/system/fbneo')).removeEntry('neogeo.zip');await mk(drive,'SonicCab/systems/arcade/roms/neogame.7z','7');
    out.lines4=await check();await mk(drive,'SonicCab/systems/arcade/roms/neogeo.7z','7');out.lines5=await check();return out`);
  const has=(l,level,re,names)=>{const x=l.find(y=>re.test(y[1]));assert.ok(x,`${re} in ${JSON.stringify(l)}`);assert.equal(x[0],level);if(names)assert.deepEqual(x[2],names)};
  has(r.lines,'ok',/main cabinet files/);has(r.lines,'bad',/1 Sega game is zipped/,['Packed.zip']);has(r.lines,'bad',/1 game file is empty/,['NES: Empty.nes']);has(r.lines,'bad',/^2 BIOS files are missing/,['Arcade games (neogame.zip): SonicCab/systems/arcade/roms/neogeo.zip','Famicom Disk System games (.fds): SonicCab/retroarch/system/disksys.rom']);
  has(r.lines,'warn',/^1 recommended BIOS file is not on the stick/,['PlayStation games: SonicCab/retroarch/system/scph5502.bin']);has(r.lines,'info',/^1 optional BIOS file is not on the stick/,['Game Boy Advance games: SonicCab/retroarch/system/gba_bios.bin']);
  has(r.lines,'ok',/^1 BIOS file your games use is on the stick/,['TurboGrafx-16 CD games: syscard3.pce']);
  assert.ok(!r.lines.some(l=>/misses a file|no missing files/.test(l[1])),'a BIOS zip is not named twice');assert.ok(!r.lines.some(l=>/Genesis: .*no logo/.test(l[1])));assert.ok(r.same);
  // The Neo Geo BIOS in RetroArch's own folder counts. Then a PlayStation BIOS of another region: the game's own is only optional.
  has(r.lines2,'bad',/^A BIOS file is missing/,['Famicom Disk System games (.fds): SonicCab/retroarch/system/disksys.rom']);has(r.lines2,'ok',/^2 BIOS files your games use are on the stick/,['Arcade games: neogeo.zip','TurboGrafx-16 CD games: syscard3.pce']);
  assert.ok(!r.lines3.some(l=>/recommended/.test(l[1])));has(r.lines4,'bad',/^2 BIOS files are missing/,['Arcade games (neogame.7z): SonicCab/systems/arcade/roms/neogeo.zip','Famicom Disk System games (.fds): SonicCab/retroarch/system/disksys.rom']);assert.ok(r.lines5.find(l=>/BIOS files your games use/.test(l[1]))[2].includes('Arcade games: neogeo.7z'),JSON.stringify(r.lines5));
  has(r.lines3,'info',/^2 optional BIOS files are not on the stick/,['Game Boy Advance games: SonicCab/retroarch/system/gba_bios.bin','PlayStation games: SonicCab/retroarch/system/scph5502.bin (another PlayStation BIOS is there)']);
});

test('Atari 2600 and Game Gear: offered until a stick\'s kit has no folder for them; a small .bin without a Sega header is an Atari game',async()=>{
  await usb();const r=await run(`${mkfiles}const a=await fresh('GAMES');
    await mk(a,'Pitfall Test.a26','A'.repeat(4096));await mk(a,'Combat Test.bin','B'.repeat(2048));await mk(a,'Homebrew.bin','\\0'.repeat(256)+'SEGA MEGA DRIVE '+'C'.repeat(4000));await mk(a,'Zipped.zip',await make({'z.bin':'D'.repeat(4096)}));await mk(a,'Gear Test.gg','GEAR');
    // Arcade sets the lists do not name, each with one .bin: a big one without a Sega header, one with other chips, and one whose chip is in the lists. A real zipped Genesis game stays.
    await mk(a,'strange1.zip',await make({'hr.bin':'E'.repeat(70000)}));await mk(a,'strange2.zip',await make({'g07.bin':'F'.repeat(4096),'a.1k':'x'}));await mk(a,'strange3.zip',await make({'c.bin':'${'Q'.repeat(2048)}'}));
    await mk(a,'Real.zip',await make({'Real.bin':'\\0'.repeat(256)+'SEGA GENESIS    '+'R'.repeat(70000),'read me.txt':'hi'}));
    web['/arcade/refresh']=web['/arcade/lists']=json(${JSON.stringify({...LISTS,fbneo:{...LISTS.fbneo,games:{...LISTS.fbneo.games,chipset:game('Chip Set',[crc('Q'.repeat(2048)),crc('Z')])}}})});$('refreshListsBtn').click();await wait(400);
    const out={};await addFolder(a);out.none=tabs();out.unknown=unknown();
    await mk(drive,'cabinet-kit/kit.txt','202612161-old');$('usbBtn').click();await until(()=>!document.querySelector('#tab-atari2600'));out.old=tabs();out.why=unknown().filter(x=>/folder/.test(x));
    for(const f of ['cabinet-kit/kit.txt','ROMs/atari2600/metadata.pegasus.txt'])await mk(drive,f,f.startsWith('ROMs')?'collection: Atari 2600\\nextensions: a26, bin\\n':'202612191-x');
    $('usbBtn').click();await until(()=>document.querySelector('#tab-atari2600'));out.tabs=tabs();await tab('atari2600');out.files=files();$('selectAllBtn').click();$('writeBtn').click();await wait(50);await until(written);out.after=Object.keys(await snapshot()).filter(k=>k.startsWith('ROMs/atari2600/')).sort();return out`);
  assert.deepEqual(r.none,['Genesis2','Game Gear1','Atari 26003']);assert.equal(r.unknown.length,3,r.unknown.join());
  assert.deepEqual(r.old,['Genesis2']);assert.equal(r.why.filter(x=>/no ROMs\/atari2600 folder \(a newer version of Pegasus has it\)/.test(x)).length,3,r.why.join());assert.ok(r.why.some(x=>/Gear Test\.gg — Game Gear: RetroArch with Pegasus has no folder/.test(x)),r.why.join());
  assert.deepEqual(r.unknown.filter(x=>/looks like an arcade set/.test(x)).map(x=>/strange\d/.exec(x)?.[0]).sort(),['strange1','strange2','strange3'],r.unknown.join());
  assert.deepEqual(r.tabs,['Genesis2','Atari 26003']);assert.deepEqual(r.files.sort(),['Combat Test.bin | Atari 2600','Pitfall Test.a26 | Atari 2600','Zipped.zip | Atari 2600']);
  assert.deepEqual(r.after,['ROMs/atari2600/','ROMs/atari2600/Combat Test.bin','ROMs/atari2600/Pitfall Test.a26','ROMs/atari2600/Zipped.bin','ROMs/atari2600/metadata.pegasus.txt']);
});

test('console games: a zipped CD image is no Genesis game, a copy with a copier header is the same game, old marks count, files: lists are seen',async()=>{
  const body='Q'.repeat(1024),head='collection: SNES\nextensions: sfc, smc\n\ngame: Both mine\nfiles:\n  Listed.sfc\n  Other.sfc\n';
  await usb();const r=await run(`${mkfiles}const a=await fresh('GAMES');
    const w=new zipjs.ZipWriter(new zipjs.BlobWriter('application/zip'));await w.add('Some CD.bin',new zipjs.BlobReader(new Blob([new Uint8Array((16<<20)+1)])));await mk(a,'Some CD.zip',await w.close());
    await mk(a,'Packed.zip',await make({'Packed.md':'PACKED'}));await mk(a,'Plain.sfc','${body}');await mk(a,'With header.smc','${HDR+body}');await mk(a,'Listed.sfc','LISTED');
    await mk(drive,'cabinet-kit/kit.txt','202612191-x');await mk(drive,'cabinet-kit/kit-features.txt','builtin-launcher\\n');await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(head)});
    await mk(drive,'ROMs/megadrive/metadata.pegasus.txt',${JSON.stringify(MD_HEAD.replace(/\r\n/g,'\n').replace(/^extensions:.*$/m,'extensions: md, bin, zip'))});
    await mk(drive,'SonicRetroARCH-manager/console-marks.json',JSON.stringify({marks:{['snes:${crc(HDR+body)}']:{fits:true}}}));
    const out={};await addFolder(a);out.notes=$('scanNotes').textContent;out.unknown=unknown();$('usbBtn').click();await until(()=>/1 mark of your own/.test($('marksInfo').textContent));
    await tab('megadrive');out.md=files();await until(()=>document.querySelector('.md-pick option[value=builtin]'));out.builtin=document.querySelector('.md-pick option[value=builtin]').textContent;
    await tab('snes');out.snes=files();const i=document.querySelector('.console-row[data-file="Listed.sfc"] input');if(!i.checked)i.click();$('writeBtn').click();await wait(50);
    for(let n=0;n<300&&!written();n++){if(!$('confirmOverlay').classList.contains('hidden'))$('confirmOk').click();await wait(50)}out.meta=(await snapshot())['ROMs/snes/metadata.pegasus.txt'];return out`);
  assert.deepEqual(r.md,['Packed.zip | Genesis']);assert.ok(r.unknown.some(x=>/Some CD\.zip.*too big for a Genesis game/.test(x)),JSON.stringify(r.unknown));
  assert.match(r.builtin,/zip files cannot use the built-in emulator/);
  assert.match(r.notes,/1 duplicate was left out/);assert.equal(r.snes.length,2,JSON.stringify(r.snes));assert.ok(r.snes.some(x=>/^(Plain\.sfc|With header\.smc) \| fits 3 buttons · your mark/.test(x)),JSON.stringify(r.snes));
  assert.equal((r.meta.match(/Listed\.sfc/g)||[]).length,1,'a game of the user\'s own files: list was listed again');assert.ok(r.meta.startsWith(head));
});

test('logos: a Game Boy Color game is looked up in the Game Boy Color list first',async()=>{
  await usb();const r=await run(`${mkfiles}await mk(drive,'ROMs/gb/metadata.pegasus.txt','collection: GB\\nextensions: gb, gbc\\n');await mk(drive,'ROMs/gb/Color Test.gbc','C');await mk(drive,'ROMs/gb/Grey Test.gb','G');await mk(drive,'ROMs/nes/metadata.pegasus.txt','collection: NES\\nextensions: nes\\n');await mk(drive,'ROMs/nes/Other System.nes','N');
    const asked=[];web['/thumbs/']=u=>{asked.push(decodeURIComponent(u));return new Response('',{status:404})};
    $('usbBtn').click();await until(()=>document.querySelector('#orderPages .slot'));await wait(200);$('order-gb').click();await wait(100);$('orderLogosBtn').click();await until(()=>document.querySelectorAll('.slot-logo.mine img').length===2&&!$('orderLogosBtn').disabled);
    const said=$('toast').textContent;$('order-nes').click();await wait(100);window.allLogos=[said,document.querySelectorAll('.slot-logo.mine img').length];return asked`);
  const all=await run('return allLogos');assert.match(all[0],/^3 logos added in 2 systems: /);assert.equal(all[1],1,'the system that was not open got no logo');
  assert.deepEqual(r.filter(u=>u.includes('Color Test')).slice(0,2),['/thumbs/Nintendo_-_Game_Boy_Color/Color Test.png','/thumbs/Nintendo_-_Game_Boy/Color Test.png']);
  assert.ok(r.some(u=>u.includes('Game_Boy/Grey Test')));assert.ok(!r.some(u=>u.includes('Color/Grey Test')));
});

test('logos: step 6 offers the logo search only for picked arcade games, and a logo already on the USB is never replaced',async()=>{
  await usb();const r=await run(`${arcadeSetup()}const out={},shown=()=>!$('logosOpt').classList.contains('hidden');out.before=shown();
    const colour=async c=>{const e=document.createElement('canvas');e.width=400;e.height=300;const x=e.getContext('2d');x.fillStyle=c;x.fillRect(40,40,300,200);return new Promise(r=>e.toBlob(r))};
    const asked=[],serve=async c=>{const b=await colour(c);web['/thumbs/']=u=>{asked.push(u);return new Response(b,{headers:{'content-type':'image/png'}})}};
    const logo=async n=>{let d=drive;for(const p of ['ROMs','fbneo','media',n])d=await d.getDirectoryHandle(p);const b=await createImageBitmap(await (await d.getFileHandle('logo.png')).getFile()),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);return [...x.getImageData(b.width>>1,b.height>>1,1,1).data].slice(0,3).join()};
    await serveKit(await make(${JSON.stringify(BASEKIT)}));choose('goodfb');out.picked=shown();
    // A logo from step 4 for one game, and one that step 6 finds for another.
    await serve('#00f');$('orderLogosBtn').click();await until(()=>document.querySelector('.slot-logo.mine img')&&!$('orderLogosBtn').disabled);choose('neogame');await serve('#0f0');
    const stop=answer([true,false]);await write();out.first=[await logo('goodfb'),await logo('neogame')];
    await serve('#f00');asked.length=0;out.text=(await write())[1];stop();out.second=[await logo('goodfb'),await logo('neogame')];out.asked=asked.length;
    $('clearBtn').click();out.cleared=shown();return out`);
  assert.deepEqual([r.before,r.picked,r.cleared],[false,true,false],'shown only when arcade games are picked');
  assert.deepEqual(r.first,['0,0,255','0,255,0']);assert.deepEqual(r.second,r.first,'writing the games again replaced a logo');
  assert.equal(r.asked,0);assert.doesNotMatch(r.text,/logos? found/);
});
// LaunchBox: the test answers for the server. lb: id ("<system>/<file name>") -> what LaunchBox knows. asked: every id the page asked for.
const LBOX=games=>`window.lbGames=${JSON.stringify(games)};window.lbAsked=[];
  web['/launchbox/find']=(u,o)=>{const g=JSON.parse(o.body).games;lbAsked.push(...g);return new Response(JSON.stringify({ready:true,games:Object.fromEntries(g.filter(x=>lbGames[x.id]).map(x=>[x.id,lbGames[x.id]]))}))};`;
test('logos: libretro names of another region or version are found when the exact name is not there; LaunchBox is third',async()=>{
  await usb('SonicUpdate.state',null,{});const r=await run(`${mkfiles}${LBOX({'nes/both test (usa)':{n:'Both',l:['both.png']},'nes/third test (usa)':{n:'Third',l:['gone.png','third.png']},'nes/exact test (usa)':{n:'Exact',l:['exact.png']}})}
    await mk(drive,'ROMs/nes/metadata.pegasus.txt','collection: NES\\nextensions: nes\\n');for(const n of ['Exact Test (USA)','Both Test (USA)','Both Test, The - Second & Last (Europe)','Third Test (USA)','Nothing Test (USA)'])await mk(drive,'ROMs/nes/'+n+'.nes','N');
    const asked=[],colour=async c=>{const e=document.createElement('canvas');e.width=400;e.height=300;const x=e.getContext('2d');x.fillStyle=c;x.fillRect(40,40,300,200);return new Promise(r=>e.toBlob(r))},blue=await colour('#00f'),green=await colour('#0f0'),png=b=>new Response(b,{headers:{'content-type':'image/png'}}),none=()=>new Response('',{status:404});
    const have=['Exact Test (USA)','Exact Test (Japan)','Both Test (Japan)','Both Test (USA) (Beta)','Both Test (Europe)','The Both Test - Second _ Last (USA)'];
    web['/logo-names/']=u=>{asked.push(u);return new Response(JSON.stringify(have))};web['/thumbs/']=u=>{const n=decodeURIComponent(u).split('/').pop().replace('.png','');asked.push(n);return have.includes(n)?png(blue):none()};web['/launchbox/logo/']=u=>{asked.push(u);return u.endsWith('gone.png')?none():png(green)};
    $('usbBtn').click();await until(()=>document.querySelector('#orderPages .slot'));await until(()=>lbAsked.length>=5);await wait(400);
    const find=async()=>{$('orderLogosBtn').click();await until(()=>document.querySelectorAll('.slot-logo.mine img').length===5&&!$('orderLogosBtn').disabled)};await find();
    const out={asked,said:$('toast').textContent,colours:{}};for(const s of document.querySelectorAll('#orderPages .slot')){const i=s.querySelector('.slot-logo.mine img');if(!i)continue;const b=await createImageBitmap(await (await realFetch(i.src)).blob()),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);out.colours[s.textContent.replace(/[^A-Za-z]+/g,' ').trim()]=[...x.getImageData(b.width>>1,b.height>>1,1,1).data].slice(0,3).join()}
    const slot=[...document.querySelectorAll('#orderPages .slot')].find(s=>/Third Test/.test(s.textContent));slot.querySelector('.slot-logo').click();await until(()=>/online\./.test($('logoStatus').textContent));out.picker=[...$('logoResults').querySelectorAll('button')].map(b=>b.title);out.status=$('logoStatus').textContent;return out`);
  assert.equal(r.asked.filter(u=>u.includes('/logo-names/')).length,1,'the names are asked for once');
  const c=Object.entries(r.colours),of=t=>c.find(([k])=>k.includes(t))?.[1];assert.equal(c.length,5,JSON.stringify(r.colours));
  assert.equal(of('Exact Test'),'0,0,255');assert.equal(of('Both Test USA'),'0,0,255');assert.equal(of('Second'),'0,0,255','the place of "The" and & made a difference');assert.equal(of('Third Test'),'0,255,0','LaunchBox was not used');
  assert.ok(!r.asked.includes('Exact Test (Japan)'),'the exact name was there');assert.ok(r.asked.indexOf('Both Test (Europe)')>=0&&(r.asked.indexOf('Both Test (USA) (Beta)')<0||r.asked.indexOf('Both Test (Europe)')<r.asked.indexOf('Both Test (USA) (Beta)')),'a beta came first');
  assert.ok(!r.asked.some(u=>/both\.png|exact\.png/.test(u)),'LaunchBox was asked although libretro had the logo');assert.match(r.said,/^5 logos added.*4 found online, 1 made from the title/);
  assert.deepEqual(r.picker,['Title as text (made here)','Third Test (USA) (LaunchBox)']);assert.match(r.status,/^1 logo found online/);
});
test('LaunchBox: a combined score in which few votes stay near the average, more votes first when equal, year and maker in the lists',async()=>{
  await usb();assert.deepEqual(await run(`return [$('sideLbBtn').classList.contains('hidden'),$('lbDate').textContent]`),[true,'unknown date'],'a manager without the list');
  // The averages: arcade (3 x 80 + 3 x 60) / 6 = 70, NES (95 + 60 + 75 + 70) / 4 = 75.
  await usb('SonicUpdate.state',RATED,{arcade:[3,60],nes:[1,70]});const r=await run(`${LBOX({'arcade/robotron':{n:'Robotron',r:5,v:392,y:'1982',d:'X'},'arcade/goodfb':{n:'Good',r:2.5,v:8},'nes/zelda test (usa)':{n:'Zelda',r:4.4123,v:900,y:'1987',d:'Big Maker'},'nes/unrated':{n:'Unrated',r:2.5,v:5,y:'1985'},'nes/plain':{n:'Plain',r:5,v:4},'nes/kid test (usa)':{n:'Kid',r:5,v:4},'nes/five fans':{n:'Five',r:5,v:5,y:'1990'},'nes/loved':{n:'Loved',r:4.58,v:304,y:'1991'}})}${arcadeSetup()}
    const badge=n=>document.querySelector('.arcade-row[data-name="'+n+'"] .rating'),out={date:$('lbDate').textContent};
    const nes=await roms.getDirectoryHandle('nes',{create:true});for(const n of ['Zelda Test (USA)','Kid Test (USA)','Unrated','Plain','Five Fans','Loved'])await put(nes,n+'.nes',n);await rescan('#tab-nes');
    $('tab-arcade').click();await until(()=>/LaunchBox/.test(badge('robotron')?.title));out.arcade=[rows().map(x=>x.split(' ')[0]),...['robotron','goodfb','clonefb','neogame'].map(n=>badge(n).textContent)];out.tip=badge('robotron').title;
    await tab('nes');const list=()=>[...document.querySelectorAll('.console-row .game-title')].map(t=>t.textContent);await until(()=>list().some(t=>/^Five Fans★/.test(t)));out.nes=list();out.tip5=[...document.querySelectorAll('.console-row')].find(x=>/Five/.test(x.textContent)).querySelector('.rating').title;out.zelda=[...document.querySelectorAll('.console-row')].find(x=>/Zelda/.test(x.textContent)).querySelector('small').textContent;
    document.querySelector('.top-btn[data-n="10"]').click();const by=v=>{$('gameSort').value=v;$('gameSort').dispatchEvent(new Event('change'))};by('year');out.year=list();
    const n=lbAsked.length;by('rating');await wait(500);out.again=lbAsked.length-n;out.titles=lbAsked.find(g=>g.id==='arcade/clonefb').titles;return out`);
  assert.equal(r.date,'2026-12-22');assert.deepEqual(r.arcade,[['robotron','goodfb','clonefb','neogame'],'★ 8.8','★ 7.7','★ 7.7','★ 7.0'],'(3 x 80 + 7.84 x 100 + 4 x 70) / 14.84, (10 x 90 + 4 x 50 + 4 x 70) / 18, a clone as its parent, (3 x 70 + 4 x 70) / 7');
  assert.equal(r.tip,"Combined score 8.8 of 10: 8.0 from Test Votes and 10.0 from LaunchBox (5.00 of 5, 392 votes). The fewer votes, the closer to this system's average of 7.0.",'5 of 5 is 10 of 10');
  assert.deepEqual(r.nes,['Loved★ 8.6','Five Fans★ 8.6','Zelda Test (USA)★ 7.9','Kid Test (USA)★ 7.5','Unrated★ 6.4','Plain'],'five perfect votes went before 304 good ones, or 4 votes made a rating');
  assert.match(r.tip5,/^Score 8\.6 of 10: 10\.0 from LaunchBox \(5\.00 of 5, 5 votes\)\. The fewer/);assert.match(r.zelda,/ · 1987 · Big Maker/);
  assert.deepEqual(r.year.map(t=>t.split('★')[0]),['Unrated','Zelda Test (USA)','Five Fans','Loved','Kid Test (USA)','Plain']);assert.equal(r.again,0,'games were asked for twice');
  assert.deepEqual(r.titles.slice(0,2),['clonefb','Good Game (clone)']);assert.ok(r.titles.includes('Good Game'),'the parent\'s title was not sent');
});
test('LaunchBox: its texts go to the side panel for games without one; Skraper\'s stay; new games get theirs with Write',async()=>{
  await usb('SonicUpdate.state',null,{nes:[1,88]});const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${LBOX({'nes/alpha':{n:'Alpha',o:'About Alpha.',d:'Maker A',y:'1986',p:4,r:4.4,v:9},'nes/bravo':{n:'Bravo',o:'About Bravo.',d:'Maker B',y:'1987'},'nes/charlie':{n:'Charlie',y:'1988'}})}const out={};
    await theme(${JSON.stringify(KIT_THEME)});await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await mk(drive,'cabinet-kit/kit.txt','202612191-x');await mk(drive,'ROMs/nes/metadata.pegasus.txt',nes);
    await mk(drive,'ROMs/nes/NES.dat',${JSON.stringify(DAT(['B','Bravo.nes','Skraper says.']))});await reread();$('lookBox').open=true;pack('Midnight');await wait(200);if(!$('lookSide').checked)$('lookSide').click();await wait(100);
    await until(()=>lbAsked.length>=3&&!$('sideLbBtn').classList.contains('hidden'));await wait(300);
    $('sideUsbBtn').click();await until(()=>/^Found/.test($('sideStatus').textContent));$('sideLbBtn').click();await until(()=>/^LaunchBox has/.test($('sideStatus').textContent));out.said=$('sideStatus').textContent;
    const stop=answer([true,true,true]);out.result=(await write())[1];out.info=await (await file(at+'sra-info.qml')).text();await reread();out.status=$('sideStatus').textContent;$('sideLbBtn').click();await until(()=>/^No new/.test($('sideStatus').textContent));stop();return out`);
  const list=JSON.parse(JSON.parse(/property string list: (".*")/.exec(r.info)[1])),known=JSON.parse(/property var known: \((.*)\)/.exec(r.info)[1]);
  assert.equal(r.said,'LaunchBox has a text for 1 game. Saved when you write to the USB.');assert.match(r.result,/Side panel: 2 games from Skraper and LaunchBox saved\./);
  assert.deepEqual(list['nes/alpha.nes'],['Maker A · 1986','About Alpha.',1]);assert.equal(list['nes/bravo.nes'][1],'Skraper says.');assert.equal(list['nes/bravo.nes'].length,2);assert.equal(list['nes/charlie.nes'],undefined,'a game without a description got an empty text');
  assert.deepEqual(known['nes/alpha.nes'],[2,88],'the cabinet has two players at most');assert.equal(r.status,'1 game has a text from Skraper, 1 from LaunchBox on this stick.');
});
// Check this stick: only reads. Every problem it knows is put on a made-up stick once.
test('check this stick: finds missing files, says nothing about a good stick, changes nothing',async()=>{
  const FULL={'cabinet-kit/kit.txt':'202612191-x','cabinet-kit/retroarch.cfg':'a = "b"','pegasus-frontend/themes/oneup/theme.qml':'x','cabinet-kit/apps/1-RetroArch.apk':'a','cabinet-kit/apps/2-Pegasus.apk':'a','cabinet-kit/apps/3-Player2.apk':'a','SonicUpdate.state':'u',...OURS,...CORES,'cabinet-kit/cores/fceumm_libretro_android.so':'c'};
  const NES='collection: Nintendo NES\nextensions: nes, fds, unf\nlaunch: am start\n  -e LIBRETRO /data/data/com.retroarch/cores/fceumm_libretro_android.so\n';
  const go=async(files,zips,fs="'FAT32'",more='')=>{await usb('');return run(`${arcadeSetup()}${mkfiles.split('const json')[0]}
    for(const [p,t] of Object.entries(${JSON.stringify(files)}))await mk(drive,p,t);const Z=${JSON.stringify(ROMS)};for(const [p,n] of ${JSON.stringify(zips)})await mk(drive,p,await make(Z[n]));
    web['/usb/match']=()=>new Response(JSON.stringify({ok:true,root:'E:\\\\',free:5e9,total:8e9,fs:${fs}}));web['/drives']=()=>new Response(JSON.stringify([{root:'E:\\\\',label:'USB',free:5e9,total:8e9,fs:${fs}}]));${more}
    $('usbBtn').click();await until(()=>$('usbCard')&&!$('usbCard').classList.contains('hidden'));await wait(700);const before=JSON.stringify(await snapshot());
    $('checkBtn').click();await until(()=>!$('checkResult').classList.contains('hidden'));
    const lines=[...$('checkResult').querySelectorAll('.check-line')].map(l=>[l.dataset.level,l.querySelector('b').textContent,[...l.querySelectorAll('li')].map(x=>x.textContent).sort()]);
    return {parts:$('setupParts').innerText.replace(/\\s+/g,' ').trim(),format:$('usbFormat')?.textContent||'',head:$('checkResult').querySelector('h3').textContent,lines,same:before===JSON.stringify(await snapshot()),cls:$('checkResult').className}`)};
  const at=(r,level)=>r.lines.filter(l=>l[0]===level);
  // Good: a BIOS zip and a parent are on the stick, the logo is there. FBNeo's neogeo.zip is hidden.
  const good={...FULL,'ROMs/fbneo/metadata.pegasus.txt':FBHEAD+'ignore-files:\n  neogeo.zip\n\ngame: Neo\nfile: neogame.zip\n','ROMs/fbneo/media/neogame/logo.png':'p','ROMs/nes/metadata.pegasus.txt':NES,'ROMs/nes/Good.nes':'n','ROMs/nes/media/Good/logo.png':'p','ROMs/nes/Disk.fds':'d','ROMs/nes/media/Disk/logo.png':'p','bios/disksys.rom':'b'};
  let r=await go(good,[['ROMs/fbneo/neogame.zip','neogame'],['ROMs/fbneo/neogeo.zip','neogeo']]);
  assert.equal(r.head,'No problems found',JSON.stringify(r.lines));assert.equal(r.format,'');assert.deepEqual([at(r,'bad'),at(r,'warn'),at(r,'info')],[[],[],[]]);assert.ok(r.same);
  assert.deepEqual(at(r,'ok').map(l=>l[1]),['Formatted as FAT32','The main Pegasus files are there','The cabinet update is there','1 BIOS file your games use is on the stick','3 games: no missing files found']);assert.deepEqual(r.lines.find(l=>/BIOS file your games use/.test(l[1]))[2],['Famicom Disk System games (.fds): bios/disksys.rom']);
  // Everything wrong.
  const bad={...FULL,'ROMs/fbneo/metadata.pegasus.txt':FBHEAD+'\ngame: Neo\nfile: neogame.zip\n\ngame: Gone\nfiles:\n  Gone 1.zip\n  Gone 2.zip\n','ROMs/fbneo/broken.zip':'no zip','ROMs/fbneo/zero.zip':'',
    'ROMs/nes/metadata.pegasus.txt':NES,'ROMs/nes/Disk.fds':'n','ROMs/snes/Lost.sfc':'x','ROMs/megadrive/metadata.pegasus.txt':'collection: MD\nextensions: md\nlaunch: am start -e LIBRETRO /data/data/com.retroarch/cores/genesis_plus_gx_libretro_android.so\n\ngame: A\nfile: A.md\nlaunch: am start -n com.arcade/com.cabinet.kit.BuiltinLaunchActivity -e ROM "{file.path}"\n','ROMs/megadrive/A.md':'m'};
  delete bad['cabinet-kit/kit-features.txt'];delete bad['SonicUpdate.state'];delete bad['cabinet-kit/apps/2-Pegasus.apk'];
  r=await go(bad,[['ROMs/fbneo/neogame.zip','neogame'],['ROMs/fbneo/needsparent.zip','needsparent'],['ROMs/fbneo/wrongfb.zip','wrongfb'],['ROMs/fbneo/readme.zip','readme']],"'exFAT'");
  const find=re=>{const l=r.lines.find(x=>re.test(x[1]));assert.ok(l,`${re} in ${JSON.stringify(r.lines)}`);return [l[0],l[2]]};
  assert.ok(r.same);assert.match(r.cls,/error/);assert.equal(r.format,'This stick is exFAT. FAT32 recommended.');
  assert.equal(find(/Formatted as exFAT\. FAT32 recommended/)[0],'warn');assert.deepEqual(find(/1 Pegasus file is missing/),['bad',['cabinet-kit/apps/2-Pegasus.apk']]);assert.equal(find(/No cabinet update/)[0],'bad');
  assert.deepEqual(find(/the menu file is missing/),['bad',['ROMs/snes/metadata.pegasus.txt']]);assert.deepEqual(find(/1 emulator is missing/),['bad',['Genesis: genesis_plus_gx_libretro_android.so']]);assert.equal(find(/built-in emulator/)[0],'bad');
  assert.deepEqual(find(/zip is damaged/),['bad',['Arcade (FinalBurn Neo): broken.zip']]);assert.deepEqual(find(/file is empty/),['bad',['Arcade (FinalBurn Neo): zero.zip']]);
  assert.deepEqual(find(/miss a file they need/),['bad',['Arcade (FinalBurn Neo): needsparent.zip needs missingparent.zip','Arcade (FinalBurn Neo): neogame.zip needs neogeo.zip']]);
  assert.deepEqual(find(/BIOS file is missing/),['bad',['Famicom Disk System games (.fds): bios/disksys.rom']]);assert.deepEqual(find(/not match the emulator/),['warn',['Arcade (FinalBurn Neo): wrongfb.zip']]);
  assert.deepEqual(find(/menu entries have no game file/),['warn',['Arcade (FinalBurn Neo): Gone 1.zip','Arcade (FinalBurn Neo): Gone 2.zip']]);assert.deepEqual(find(/not in the emulator's list/),['info',['Arcade (FinalBurn Neo): readme.zip']]);
  assert.equal(find(/NES: 1 game has no logo/)[0],'info');assert.ok(!r.lines.some(l=>/no missing files found/.test(l[1])));
  // Chrome hides .cfg files from web pages on a real disk: the server looks instead, and without an answer nothing is called missing.
  for(const [cfg,level,row] of [['113639','ok',/✓ RetroArch settings ✓/],['null','bad',/✗ RetroArch settings missing/],['','info',/ RetroArch settings not checked ✓/]]){
    r=await go(good,[['ROMs/fbneo/neogame.zip','neogame'],['ROMs/fbneo/neogeo.zip','neogeo']],"'FAT32'",`const P=FileSystemDirectoryHandle.prototype,g=P.getFileHandle,en=P.entries;P.getFileHandle=function(n,o){return /\\.cfg$/i.test(n)?Promise.reject(new TypeError('Name is not allowed.')):g.call(this,n,o)};P.entries=async function*(){for await(const e of en.call(this))if(!/\\.cfg$/i.test(e[0]))yield e};
      web['/usb/match']=()=>new Response(JSON.stringify({ok:${cfg!==''},root:'E:',free:5e9,total:8e9,fs:'FAT32'${cfg&&`,kitCfg:${cfg}`}}));`);
    if(level==='bad')assert.deepEqual(find(/1 Pegasus file is missing/),['bad',['cabinet-kit/retroarch.cfg']]);else assert.deepEqual([at(r,'bad'),at(r,'info').filter(l=>/Chrome does not show cabinet-kit\/retroarch\.cfg/.test(l[1])).length],[[],level==='info'?1:0]);
    assert.match(r.parts,row,'the software row in step 1 says the same');
  }
  // A stick without the kit, and a format nobody can read.
  r=await go({},[],"''","await drive.removeEntry('SonicCab',{recursive:true});");assert.equal(find(/format of the stick could not be checked/)[0],'info');assert.equal(find(/Pegasus is not on this stick/)[0],'bad');assert.equal(find(/No games on this stick yet/)[0],'info');
});

// Saves: the zip goes where the person says; nothing on the stick is replaced without a yes, and then the old saves are kept first.
test('saves: back up to a zip and restore, per game, old ones kept',async()=>{
  const P='Android/data/com.retroarch/files/',A={'saves/Snes9x/Game A.srm':'A old','states/Snes9x/Game A.state.auto':'A old state','saves/Snes9x/Game B.srm':'B','states/FinalBurn Neo/mslug.state.auto':'slug'};
  await usb('');
  const r=await run(`${mkfiles.split('const json')[0]}const P='${P}',out={};window.fill=async(files,wipe=true)=>{if(wipe)try{await drive.removeEntry('Android',{recursive:true})}catch{}for(const [p,t] of Object.entries(files))await mk(drive,P+p,t)};
    window.saves=async()=>{const o={},walk=async(d,p)=>{for await(const [n,h] of d.entries())if(h.kind==='directory')await walk(h,p+n+'/');else o[p+n]=await (await h.getFile()).text()};try{let d=drive;for(const x of P.split('/').filter(Boolean))d=await d.getDirectoryHandle(x);await walk(d,'')}catch{}return o};
    const home=await fresh('HOME'),settle=async()=>{await wait(150);await until(()=>$('progressOverlay').classList.contains('hidden')||$('progressModal').classList.contains('complete'));await wait(150)};
    const end=()=>{const t=$('progressOverlay').classList.contains('hidden')?'':$('progressTitle').textContent+' | '+$('progressText').textContent;$('completeDoneBtn').click();return t};
    await mk(drive,'cabinet-kit/kit.txt','202612191-x');await fill({});$('usbBtn').click();await until(()=>$('savesState').textContent==='none yet');out.none=$('backupBtn').classList.contains('hidden');
    await fill(${JSON.stringify(A)});await mk(drive,P+'saves/Snes9x/._Game A.srm','mac');await mk(drive,P+'system/bios.bin','no save');$('usbBtn').click();await until(()=>/^4 save files, last one /.test($('savesState').textContent));
    // Stopped in the file window: nothing happens.
    window.showSaveFilePicker=async()=>{throw new DOMException('x','AbortError')};$('backupBtn').click();await settle();out.stopped=end();
    let name='';window.showSaveFilePicker=async o=>{name=o.suggestedName;return home.getFileHandle('b.zip',{create:true})};$('backupBtn').click();await settle();out.backup=end();out.name=name;
    const zipFile=async()=>(await home.getFileHandle('b.zip')).getFile(),e=await new zipjs.ZipReader(new zipjs.BlobReader(await zipFile())).getEntries();out.entries=e.map(x=>x.filename).sort();
    window.showSaveFilePicker=async()=>drive.getFileHandle('on-stick.zip',{create:true});$('backupBtn').click();await settle();out.onStick=end();
    const restore=async(file,click)=>{const asked=[],real=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){if(this.id!=='basePicker')return real.call(this);const d=new DataTransfer();d.items.add(file);this.files=d.files;out.accept=this.accept;this.dispatchEvent(new Event('change'))};
      const t=setInterval(()=>{if($('confirmOverlay').classList.contains('hidden'))return;asked.push([$('confirmTitle').textContent,$('confirmText').textContent,$('confirmAlt').classList.contains('hidden')]);$({ok:'confirmOk',alt:'confirmAlt',no:'confirmCancel'}[click.shift()||'no']).click()},30);
      $('restoreSavesBtn').click();await wait(300);await settle();clearInterval(t);HTMLInputElement.prototype.click=real;return {asked,end:end(),saves:await saves()}};
    out.same=await restore(await zipFile(),['ok']);
    // The stick went on: Game A has a newer save and no snapshot, Game B is gone, mslug is the same, Game C is only on the stick.
    const later={'saves/Snes9x/Game A.srm':'A NEWER','states/FinalBurn Neo/mslug.state.auto':'slug','saves/Snes9x/Game C.srm':'C'};
    await wait(2200);await fill(later);out.no=await restore(await zipFile(),['no']);out.add=await restore(await zipFile(),['alt']);
    await fill(later);out.replace=await restore(await zipFile(),['ok']);
    const back=await (await drive.getDirectoryHandle('SonicRetroARCH-manager')).getDirectoryHandle('saves-before-restore'),zips=[];for await(const h of back.values())zips.push(h);const k=await new zipjs.ZipReader(new zipjs.BlobReader(await zips[0].getFile())).getEntries();out.kept=[zips.length,zips[0].name];out.keptFiles=await Promise.all(k.map(async x=>[x.filename,await x.getData(new zipjs.TextWriter())]));
    // Game A's snapshot only on the stick; the backup was made without one.
    const hand=await make({'my folder/Android/data/com.retroarch/files/saves/Snes9x/Game A.srm':'A hand','my folder/readme.txt':'x','__MACOSX/Android/data/com.retroarch/files/saves/Snes9x/._Game A.srm':'m'});
    await fill({'states/Snes9x/Game A.state.auto':'snap'});out.hand=await restore(new File([hand],'hand.zip'),['ok']);
    // A stick that never was in the cabinet, files that are no backup.
    await fill({});out.fresh=await restore(await zipFile(),['no']);out.freshYes=await restore(await zipFile(),['ok']);
    out.other=await restore(new File([await make({'a.txt':'x'})],'other.zip'),[]);out.notzip=await restore(new File(['hello'],'bad.zip'),[]);
    const z=new Uint8Array(await (await zipFile()).arrayBuffer());z[30+(z[26]|z[27]<<8)+(z[28]|z[29]<<8)+1]^=0xff;await fill({});out.damaged=await restore(new File([z],'damaged.zip'),['ok']);
    return out`);
  assert.ok(r.none);assert.equal(r.stopped,'');assert.match(r.name,/^cabinet-saves-\d{4}-\d\d-\d\d-\d{6}\.zip$/);assert.equal(r.accept,'.zip');
  assert.match(r.backup,/^Saves backed up \| 4 save files in b\.zip, checked\. Not in it: the Sonic menu/);assert.deepEqual(r.entries,Object.keys(A).map(p=>P+p).sort());assert.match(r.onStick,/on the stick itself/);
  assert.deepEqual(r.same.asked.map(a=>a[0]),['Nothing to restore']);
  // Game A clashes as a whole: its old snapshot is not slipped in beside the newer save.
  const later={'saves/Snes9x/Game A.srm':'A NEWER','states/FinalBurn Neo/mslug.state.auto':'slug','saves/Snes9x/Game C.srm':'C'};
  assert.equal(r.no.asked.length,1);assert.equal(r.no.asked[0][0],'Replace saves on the stick?');assert.match(r.no.asked[0][1],/^1 game has other saves on the stick than in the backup\. 1 game is only in the backup\..*game a: stick .*stick is newer.*clock can be wrong/);assert.equal(r.no.asked[0][2],false);assert.deepEqual(r.no.saves,later);assert.equal(r.no.end,'');
  assert.deepEqual(r.add.saves,{...later,'saves/Snes9x/Game B.srm':'B'});assert.match(r.add.end,/^Saves restored \| 1 save file put on the stick and checked\. 1 game keeps its own saves\.$/);
  assert.deepEqual(r.replace.saves,{...later,...A});assert.match(r.replace.end,/3 save files put on the stick and checked\. The saves that were there are kept in SonicRetroARCH-manager\/saves-before-restore\/saves-.*\.zip\./);
  assert.equal(r.kept[0],1);assert.deepEqual(r.keptFiles,[[P+'saves/Snes9x/Game A.srm','A NEWER']]);
  assert.deepEqual(r.hand.saves,{'states/Snes9x/Game A.state.auto':'snap','saves/Snes9x/Game A.srm':'A hand'});assert.match(r.hand.end,/opens with that one: game a\./);assert.equal(r.hand.asked[0][2],true);
  assert.match(r.fresh.asked[0][1],/^3 games get their saves back\. Nothing on the stick is replaced\.This stick has not been used in the cabinet yet\./);assert.deepEqual(r.fresh.saves,{});assert.deepEqual(r.freshYes.saves,A);
  assert.match(r.other.end,/could not be restored \| There are no cabinet saves for this setup in other\.zip/);assert.match(r.notzip.end,/bad\.zip is not a zip file, or it is damaged/);assert.deepEqual(r.notzip.saves,A);
  assert.match(r.damaged.end,/damaged/);assert.deepEqual(r.damaged.saves,{});
});

// Arrange the menu (step 4): pages as the theme shows them, moves, and the order written as sort-by inside this manager's parts.
const ARRANGE_HELPERS=`window.slots=()=>[...document.querySelectorAll('#orderPages .slot[data-key]')].map(s=>s.querySelector('.slot-name').textContent+(s.querySelector('.new')?' *':''));
  window.slot=t=>[...document.querySelectorAll('#orderPages .slot[data-key]')].find(s=>s.querySelector('.slot-name').textContent===t);
  window.otabs=()=>[...document.querySelectorAll('#orderTabs .tab:not(#order-favorites):not(#order-sonic)')].map(t=>t.textContent);
  // The systems that have a place on the cabinet's menu: the tabs that can be dragged.
  window.sys=()=>[...document.querySelectorAll('#orderTabs .tab[draggable=true]')].map(t=>t.firstChild.textContent.replace('★ ',''));
  window.pick=t=>{slot(t).click()};window.btn=id=>{$(id).click()};
  window.drag=(a,b)=>{const dt=new DataTransfer(),A=slot(a),B=slot(b);A.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));B.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));B.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));A.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}))};
  // A system dragged to the place of another one; to: a folder, or 0 and -1 for the first and the last.
  window.sysDrag=(from,to)=>{const dt=new DataTransfer(),all=[...document.querySelectorAll('#orderTabs .tab[draggable=true]')],li=f=>all.find(l=>l.dataset.folder===f),A=li(from),B=typeof to==='number'?all.at(to):li(to);A.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));B.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));B.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));A.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}))};
  window.pages=()=>[...document.querySelectorAll('#orderPages .order-page')].map(p=>p.querySelectorAll('.slot').length+':'+p.querySelectorAll('.slot[data-key]').length);
  if(!window.answer){window.snapshot=async()=>{const out={},walk=async(d,p)=>{for await(const [n,h] of d.entries())if(h.kind==='directory'){out[p+n+'/']='';await walk(h,p+n+'/')}else out[p+n]=await (await h.getFile()).text()};await walk(drive,'');return out};
    window.answer=list=>{window.titles=[];window.texts=[];const t=setInterval(()=>{if(!$('confirmOverlay').classList.contains('hidden')){titles.push($('confirmTitle').textContent);texts.push($('confirmText').textContent);(list.shift()?$('confirmOk'):$('confirmCancel')).click()}},30);return ()=>clearInterval(t)};
    window.write=async()=>{$('writeBtn').click();await wait(50);await until(written);return result()}}
  window.calm=async()=>{let at=performance.now();const o=new MutationObserver(l=>{if(l.some(m=>m.attributeName!=='data-moves'))at=performance.now()});o.observe(document.body,{childList:true,subtree:true,attributes:true});const from=at;while(performance.now()-at<350&&performance.now()-from<6000)await wait(30);o.disconnect()};
  // The tiles from before stay until the stick is read: they have to go first (a stick that is not read again keeps them, hence the limit).
  window.reread=async()=>{const old=document.querySelector('#orderPages .slot'),end=performance.now()+4000;$('usbBtn').click();await wait(100);while(old?.isConnected&&performance.now()<end)await wait(30);await until(()=>!document.body.dataset.writing&&document.querySelector('#orderPages .slot'));await calm()};`;
test('arrange: pages match the theme grid; sort and drag; an arrange-only write changes only the menu list',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}
    const head=${JSON.stringify(NES_HEAD)}+'\\ngame: Pinned\\nfile: Pinned.nes\\n';
    await mk(drive,'ROMs/nes/metadata.pegasus.txt',head);for(const n of ['Mario Test (USA)','Kid Test (USA)','Zelda Test (USA)','G01','G02','G03','G04','G05','G06','G07','G08','G09','Pinned'])await mk(drive,'ROMs/nes/'+n+'.nes','rom '+n);
    await mk(drive,'ROMs/nes/notes.txt','x');await mk(drive,'ROMs/nes/._G01.nes','mac');
    const out={empty:!$('orderEmpty').classList.contains('hidden')};$('usbBtn').click();await until(()=>document.querySelector('#orderPages .slot'));await wait(200);
    out.tabs=otabs();out.first=slots();out.pages=pages();out.cols=$('orderPages').style.getPropertyValue('--cols');out.count=$('orderCount').textContent;out.fixed=$('orderFixed').textContent;
    btn('orderNameBtn');out.byName=slots();btn('orderRatingBtn');out.byRating=slots();
    drag('G09','Mario Test (USA)');out.top=slots().slice(0,4);drag('Zelda Test (USA)','Mario Test (USA)');out.up=slots().slice(0,5);
    drag('G01','Mario Test (USA)');drag('G09','Kid Test (USA)');out.moved=slots();out.dirty=!$('orderDirty').classList.contains('hidden');out.tab=otabs();
    out.summary=$('writeSummary').textContent;out.canWrite=!$('writeBtn').disabled;const before=await snapshot();
    const stop=answer([]);out.result=await write();stop();out.asked=[...titles];const after=await snapshot();
    out.changed=Object.keys({...before,...after}).filter(k=>before[k]!==after[k]);out.meta=after['ROMs/nes/metadata.pegasus.txt'];
    await reread();out.back=slots();out.backDirty=!$('orderDirty').classList.contains('hidden');
    const g=await fresh('NEWNES');await mk(g,'Extra Test.nes','EXTRA');await mk(g,'Another.nes','ANOTHER');await addFolder(g);await tab('nes');$('selectAllBtn').click();await wait(100);
    out.withNew=slots();const stop2=answer([]);out.result2=await write();stop2();out.meta2=(await snapshot())['ROMs/nes/metadata.pegasus.txt'];return out`);
  assert.ok(r.empty,'the empty note was not shown without a USB');
  assert.deepEqual(r.tabs,['NES13']);
  assert.deepEqual(r.first,['Mario Test (USA)','Kid Test (USA)','Zelda Test (USA)','G01','G02','G03','G04','G05','G06','G07','G08','G09'],'best rated first, then by name');
  assert.deepEqual(r.pages,['9:9','9:3'],'9 places a page, as in theme.qml');assert.equal(r.cols,'3');assert.equal(r.count,'12 games · 2 pages');
  assert.match(r.fixed,/1 game has its own entry in metadata\.pegasus\.txt.*Pinned/);
  assert.deepEqual(r.byName,['G01','G02','G03','G04','G05','G06','G07','G08','G09','Kid Test (USA)','Mario Test (USA)','Zelda Test (USA)']);assert.deepEqual(r.byRating,r.first);
  assert.deepEqual(r.top,['G09','Mario Test (USA)','Kid Test (USA)','Zelda Test (USA)']);
  assert.deepEqual(r.up,['G09','Zelda Test (USA)','Mario Test (USA)','Kid Test (USA)','G01']);
  const order=['Zelda Test (USA)','G01','Mario Test (USA)','Kid Test (USA)','G09','G02','G03','G04','G05','G06','G07','G08'];
  assert.deepEqual(r.moved,order);assert.ok(r.dirty);assert.deepEqual(r.tab,['NES13 · moved']);
  assert.match(r.summary,/Menu order: NES/);assert.ok(r.canWrite,'Write is off for an order change alone');
  assert.deepEqual(r.result,['Menu order saved','Menu order saved for NES.']);assert.deepEqual(r.asked,[],'an arrange-only write asked about the kit');
  assert.deepEqual(r.changed,['ROMs/nes/metadata.pegasus.txt']);
  const part=order.map((t,i)=>`\ngame: ${t}\nfile: ${t}.nes\nsort-by: ${String(i+1).padStart(4,'0')}\n`).join('');
  assert.equal(r.meta,`${NES_HEAD}\ngame: Pinned\nfile: Pinned.nes\n\n# SonicRetroARCH console start: the arcade manager writes this part and replaces it each time\n${part}\n# SonicRetroARCH console end\n`);
  assert.deepEqual(r.back,order,'the saved order was not read back');assert.ok(!r.backDirty);
  assert.deepEqual(r.withNew,[...order,'Another *','Extra Test *'],'new games go after the saved order');
  assert.equal(r.result2[0],'Games added');assert.match(r.result2[1],/^2 games copied\. Menu order saved for NES\.$/);
  assert.match(r.meta2,/\ngame: G08\nfile: G08\.nes\nsort-by: 0012\n\ngame: Another\nfile: Another\.nes\nsort-by: 0013\n\ngame: Extra Test\nfile: Extra Test\.nes\nsort-by: 0014\n\n# SonicRetroARCH console end\n$/);
  for(const f of [...order,'Pinned','Another','Extra Test'])assert.equal(r.meta2.split('\n').filter(l=>l===`file: ${f}.nes`).length,1,`${f} listed more than once`);
});
test('arrange: Genesis emulator entries keep their launch line and get their place; a CRLF file stays CRLF; no file is listed twice',async()=>{
  const MD_CRLF=MD_HEAD.replace(/\r?\n/g,'\r\n');
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}
    await mk(drive,'ROMs/megadrive/metadata.pegasus.txt',${JSON.stringify(MD_CRLF)});for(const n of ['Alpha.md','Bravo.md','Charlie.md'])await mk(drive,'ROMs/megadrive/'+n,'rom '+n);
    await mk(drive,'cabinet-kit/cores/picodrive_libretro_android.so','core');
    const text=async()=>(await snapshot())['ROMs/megadrive/metadata.pegasus.txt'],gpick=(f,v)=>{const s=document.querySelector('.genesis-row[data-file="'+f+'"] select');s.value=v;s.dispatchEvent(new Event('change'))};
    const out={};$('genesisReadBtn').click();await until(()=>document.querySelector('.genesis-row')&&document.querySelector('#orderPages .slot'));await wait(300);
    gpick('Bravo.md','pico');$('genesisSaveBtn').click();await until(()=>/1 game on PicoDrive/.test($('toast').textContent));await wait(300);
    out.first=slots();drag('Charlie','Alpha');out.moved=slots();
    const stop=answer([]);out.result=await write();stop();out.meta=await text();await reread();out.back=slots();
    gpick('Bravo.md','gpgx');gpick('Alpha.md','pico');$('genesisSaveBtn').click();await until(()=>/1 game on PicoDrive/.test($('toast').textContent)&&!$('genesisSaveBtn').disabled===false);await wait(300);
    out.meta2=await text();await reread();out.back2=slots();return out`);
  assert.deepEqual(r.first,['Alpha','Bravo','Charlie']);assert.deepEqual(r.moved,['Charlie','Alpha','Bravo']);
  assert.deepEqual(r.result,['Menu order saved','Menu order saved for Genesis.']);
  const nl='\r\n',launch=MD_CRLF.slice(MD_CRLF.indexOf('launch:')).replace('genesis_plus_gx_libretro_android.so','picodrive_libretro_android.so').replace(/\r\n$/,'');
  for(const m of [r.meta,r.meta2]){assert.ok(m.startsWith(MD_CRLF),'the Genesis header changed');assert.ok(!/[^\r]\n/.test(m),'LF line end in a CRLF file');
    for(const f of ['Alpha.md','Bravo.md','Charlie.md'])assert.equal(m.split(nl).filter(l=>l===`file: ${f}`).length,1,`${f} listed more than once`)}
  assert.equal(r.meta.slice(MD_CRLF.length),[``,`# SonicRetroARCH Genesis start: the arcade manager writes this part and replaces it each time`,``,`game: Bravo`,`file: Bravo.md`,`sort-by: 0003`,launch,``,`# SonicRetroARCH Genesis end`,
    ``,`# SonicRetroARCH console start: the arcade manager writes this part and replaces it each time`,``,`game: Charlie`,`file: Charlie.md`,`sort-by: 0001`,``,`game: Alpha`,`file: Alpha.md`,`sort-by: 0002`,``,`# SonicRetroARCH console end`,``].join(nl));
  assert.deepEqual(r.back,r.moved,'the saved order was not read back');
  // Alpha moves to the Genesis part with its place; Bravo goes back to Genesis Plus GX and keeps its place in a short entry.
  assert.match(r.meta2,/\r\ngame: Alpha\r\nfile: Alpha\.md\r\nsort-by: 0002\r\nlaunch: am start\r\n(?:.*\r\n)*?.*picodrive_libretro_android\.so/);
  assert.match(r.meta2,/\r\ngame: Charlie\r\nfile: Charlie\.md\r\nsort-by: 0001\r\n/);assert.match(r.meta2,/\r\ngame: Bravo\r\nfile: Bravo\.md\r\nsort-by: 0003\r\n/);
  assert.doesNotMatch(r.meta2,/file: Bravo\.md\r\n[^]*?launch:[^]*?# SonicRetroARCH Genesis end/,'Bravo still has its PicoDrive entry');
  assert.deepEqual(r.back2,['Charlie','Alpha','Bravo']);
});
test('arrange: new arcade games by rating, marked new, per emulator menu; the USB theme sets the page size; arcade order goes in the arcade part',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`${arcadeSetup()}${ARRANGE_HELPERS}const out={};
    for(const n of ['neogame','goodfb','clonefb','robotron'])choose(n);await wait(100);out.tabs=otabs();out.fb=slots();
    for(const [p,t] of Object.entries(${JSON.stringify(BASEKIT)})){const parts=p.split('/'),n=parts.pop();let d=drive;for(const x of parts)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)}
    const fb=await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('fbneo');await put(fb,'mygame.zip','mine');await put(await (await fb.getDirectoryHandle('media',{create:true})).getDirectoryHandle('mygame',{create:true}),'logo.png',red);
    const th=await (await (await drive.getDirectoryHandle('pegasus-frontend',{create:true})).getDirectoryHandle('themes',{create:true})).getDirectoryHandle('oneup',{create:true});
    await put(th,'theme.qml','FocusScope {\\n    property int cols: 4\\n    property int perPage: 8\\n}\\n');
    $('usbBtn').click();await until(()=>slots().length===5);await wait(200);out.usb=slots();await until(()=>slot('mygame').querySelector('img'));out.logo=!!slot('mygame').querySelector('.slot-logo img');out.pages=pages();out.cols=$('orderPages').style.getPropertyValue('--cols');
    drag('mygame','Good Game');tick('arcadePanels',false);const stop=answer([false]);out.result=await write();stop();out.meta=(await snapshot())['ROMs/fbneo/metadata.pegasus.txt'];return out`);
  assert.deepEqual(r.tabs,['Arcade4']);
  assert.deepEqual(r.fb,['Good Game *','Good Game (clone) *','Robotron *','Neo Game *'],'best rated first (a clone has its parent\'s rating), then by name');
  assert.deepEqual(r.usb,['Good Game *','Good Game (clone) *','Robotron *','Neo Game *','mygame'],'a zip already on the USB, without a rating, comes last');
  assert.ok(r.logo,'the logo on the USB is not shown');assert.deepEqual(r.pages,['8:5']);assert.equal(r.cols,'4');
  assert.equal(r.result[0],'Games added',r.result[1]);assert.match(r.result[1],/Menu order saved for Arcade\./);
  assert.ok(r.meta.startsWith(joinedHead(FBHEAD)+'\n# SonicRetroARCH arcade start'),r.meta);
  assert.match(r.meta,/\ngame: Good Game\nfile: goodfb\.zip\nsort-by: 0002\n/);assert.match(r.meta,/\ngame: Good Game \(clone\)\nfile: clonefb\.zip\nsort-by: 0003\n/);assert.match(r.meta,/\ngame: Neo Game\nfile: neogame\.zip\nsort-by: 0005\n/);
  assert.match(r.meta,/ignore-files:\n {2}neogeo\.zip\n\ngame: mygame\nfile: mygame\.zip\nsort-by: 0001\n\ngame: Good Game\n/,'entries are in menu order');assert.match(r.meta,/sort-by: 0005\n(?:.+\n)+\n# SonicRetroARCH arcade end\n$/);assert.doesNotMatch(r.meta,/file: neogeo\.zip/,'the BIOS zip got an entry');
});

// Screenshots of each step for a person to look at: only when SONICRETROARCH_SHOTS names a folder.
if(process.env.SONICRETROARCH_SHOTS)test('screenshots of the five steps',async()=>{
  const dir=process.env.SONICRETROARCH_SHOTS;mkdirSync(dir,{recursive:true});
  const shot=async(name,sel)=>{const box=await run(`const e=document.querySelector('${sel}');e.scrollIntoView();await wait(150);const b=e.getBoundingClientRect();return {x:b.x+scrollX,y:b.y+scrollY,width:b.width,height:b.height}`);
    const p=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{...box,scale:1}});writeFileSync(join(dir,name),Buffer.from(p.result.data,'base64'))};
  await usb('SonicUpdate.state',RATED);
  await shot('0-start.png','main');
  await run(`web['/data/console-button-usage.json']=()=>new Response(JSON.stringify(${JSON.stringify(CONSOLE_DATA)}));${arcadeSetup()}await serveKit(await make(${JSON.stringify(BASEKIT)}));
    const nes=await roms.getDirectoryHandle('NES',{create:true});await put(nes,'mario.nes','${INES}'+'M'.repeat(1024));await put(nes,'Zelda Test (USA).nes','ZELDA');await put(nes,'Kid Test (Europe) [!].nes','KID');
    const sn=await roms.getDirectoryHandle('SNES',{create:true});await put(sn,'Hop Hero (USA).sfc','SNES HOP HERO');await put(sn,'Mystery Game.sfc','MYSTERY');await put(sn,'big.sfc','SNES BIG');
    web['/data/console-button-usage.json']=()=>new Response(JSON.stringify(${JSON.stringify(CONSOLE_DATA)}));
    for(const [p,t] of Object.entries(${JSON.stringify(BASEKIT)})){const parts=p.split('/'),n=parts.pop();let d=drive;for(const x of parts)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)}
    web['/drives']=()=>new Response(JSON.stringify([{root:'E:\\\\',label:'USB',free:6.2*2**30,total:7.4*2**30}]));
    await rescan('#tabs .tab');$('usbBtn').click();await until(()=>/GB/.test($('usbFree').textContent));document.querySelector('.top-btn[data-n="25"]').click();await wait(300)`);
  await shot('1-usb.png','#step1');await shot('2-folders.png','#step2');await shot('3-pick-arcade.png','#step3');
  await run(`await tab('snes');tick('fitsOnly',false);await wait(100)`);await shot('3-pick-snes.png','#step3');
  await run(`await tab('nes');await wait(100)`);await shot('3-pick-nes.png','#step3');
  // Arrange: more games on the USB's NES menu, so there are full pages, and one game picked to move.
  await run(`const n=await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('nes',{create:true});await put(n,'metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});for(const t of ['Balloon Trip','Castle Quest','Dragon Path','Excite Ride','Gold Rush Adventures of the Long Name','Hammer Time','Ice Climb','Jump Man','Kart Race','Lode Run','Metal Storm','Ninja Kid'])await put(n,t+'.nes','rom '+t);
    $('usbBtn').click();await wait(800);document.querySelector('#order-arcade')?.click();await wait(100);document.querySelector('#orderPages .slot[data-key]')?.click();await wait(100)`);
  await shot('4-arrange-arcade.png','#step4');
  await run(`document.querySelector('#order-nes').click();await wait(200);const s=[...document.querySelectorAll('#orderPages .slot[data-key]')];s[4].click();await wait(300)`);
  await shot('4-arrange-nes.png','#step4');await shot('5-write.png','#step5');
  await run(`const stop=answer([true]);await write();stop();await wait(200)`);await shot('5-result.png','#step5');await shot('full.png','body');
});

// Last, because it stops the test server.
test('arrange: the order of the systems can be changed; it is saved in each menu header, line ends kept',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}
    await mk(drive,'ROMs/sonic/metadata.pegasus.txt','collection: Sonic Arcade\\nshortname: sonic\\nsort-by: 00\\nextensions: 1up\\n\\ngame: Sonic Arcade\\nfile: Sonic Arcade.1up\\n');await mk(drive,'ROMs/sonic/Sonic Arcade.1up','');
    await mk(drive,'ROMs/psx/metadata.pegasus.txt','collection: PlayStation\\nshortname: psx\\nsort-by: 04\\nextensions: cue\\n');
    await mk(drive,'ROMs/nes/metadata.pegasus.txt','collection: NES\\r\\nshortname: nes\\r\\nsort-by: 07\\r\\nextensions: nes\\r\\n');await mk(drive,'ROMs/nes/Mario Test (USA).nes','M');
    await mk(drive,'ROMs/gba/metadata.pegasus.txt','collection: Game Boy Advance\\nshortname: gba\\nextensions: gba\\n');await mk(drive,'ROMs/gba/Some.gba','G');
    $('usbBtn').click();await until(()=>document.querySelector('#order-gba'));await wait(200);
    const places=()=>[...document.querySelectorAll('#orderTabs .tab')].map(t=>t.dataset.folder+' '+(t.dataset.place||'-'));const out={sys:sys(),tabs:otabs(),places:places()};
    $('order-sonic').click();out.sonic=[$('orderArea').classList.contains('hidden'),$('orderEmpty').textContent,$('order-sonic').getAttribute('aria-selected'),$('order-sonic').textContent];$('order-nes').click();sysDrag('sonic',-1);out.last=sys();sysDrag('sonic',0);out.first=sys();
    // Dragging a game over the systems moves nothing.
    {const dt=new DataTransfer();document.querySelector('.slot[data-key]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));document.querySelector('#orderTabs .tab:last-child').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));document.querySelector('.slot[data-key]').dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}))}out.game=sys();
    sysDrag('gba','nes');out.moved=sys();out.placesMoved=places();out.tabsMoved=otabs();out.dirty=!$('orderDirty').classList.contains('hidden');
    out.summary=$('writeSummary').textContent;const before=await snapshot();const stop=answer([]);out.result=await write();stop();const after=await snapshot();
    out.changed=Object.keys({...before,...after}).filter(k=>before[k]!==after[k]);out.nes=after['ROMs/nes/metadata.pegasus.txt'];out.gba=after['ROMs/gba/metadata.pegasus.txt'];out.psx=after['ROMs/psx/metadata.pegasus.txt'];
    await reread();out.back=sys();out.backDirty=!$('orderDirty').classList.contains('hidden');return out`);
  assert.deepEqual([r.places,r.placesMoved],[['favorites -','sonic 1st','nes 2nd','gba 3rd'],['sonic 1st','favorites -','gba 2nd','nes 3rd']],'the place on the cabinet; Favorites without games has none');
  assert.deepEqual(r.sys,['Sonic Arcade (built-in)','NES','GBA'],'empty menus hidden; a menu without sort-by goes last (Pegasus: by name)');
  assert.deepEqual(r.tabs,['NES1','GBA1']);
  assert.equal(r.sonic[0],true);assert.match(r.sonic[1],/own Sonic menu.*nothing to arrange/);assert.deepEqual(r.sonic.slice(2),['true','Sonic Arcade (built-in)']);assert.deepEqual(r.last,['NES','GBA','Sonic Arcade (built-in)']);assert.deepEqual(r.first,r.sys);assert.deepEqual(r.game,r.sys,'a dragged game moved a system');assert.deepEqual(r.moved,['Sonic Arcade (built-in)','GBA','NES']);assert.deepEqual(r.tabsMoved,['GBA1','NES1'],'the menu tabs follow the systems order');assert.ok(r.dirty);
  assert.match(r.summary,/Menu order: the systems/);
  assert.deepEqual(r.result,['Menu order saved','Order of the systems saved: Sonic Arcade (built-in), GBA, NES.']);
  assert.deepEqual(r.changed.sort(),['ROMs/gba/metadata.pegasus.txt','ROMs/nes/metadata.pegasus.txt','ROMs/psx/metadata.pegasus.txt']);
  assert.equal(r.psx,'collection: PlayStation\nshortname: psx\nsort-by: 01\nextensions: cue\n');
  assert.equal(r.gba,'collection: Game Boy Advance\nshortname: gba\nsort-by: 02\nextensions: gba\n','sort-by added after shortname');
  assert.equal(r.nes,'collection: NES\r\nshortname: nes\r\nsort-by: 03\r\nextensions: nes\r\n','CRLF kept');
  assert.deepEqual(r.back,['Sonic Arcade (built-in)','GBA','NES'],'the saved order was not read back');assert.ok(!r.backDirty);
});
test('arrange: Sonic Arcade can be hidden from the menu and shown again; its file comes back as it was, Favorites stay',async()=>{
  const SONIC='collection: Sonic Arcade\r\nshortname: sonic\r\nsort-by: 01\r\nextensions: 1up\r\nlaunch: am start -n com.arcade/.X\r\n\r\ngame: Sonic Arcade (2 players)\r\nfile: Sonic Arcade.1up\r\n';
  await usb('SonicUpdate.state',RATED);const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}const M='ROMs/sonic/metadata.pegasus.txt',out={off:$('sonicBtn').classList.contains('hidden')};
    await mk(drive,M,${JSON.stringify(SONIC)});await mk(drive,'ROMs/sonic/Sonic Arcade.1up','');await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});await mk(drive,'ROMs/nes/Mario Test (USA).nes','M');
    await mk(drive,'ROMs/gba/metadata.pegasus.txt','collection: Game Boy Advance\\nshortname: gba\\nsort-by: 03\\nextensions: gba\\n');await mk(drive,'ROMs/gba/Some.gba','G');
    $('usbBtn').click();await until(()=>document.querySelector('#order-gba'));await wait(200);const btn=$('sonicBtn'),store=async()=>{const stop=answer([]),x=await write();stop();return x},look=()=>[btn.textContent,sys(),!!$('order-sonic'),$('writeBtn').disabled];
    out.first=[btn.classList.contains('hidden'),...look()];$('order-sonic').click();btn.click();out.hidden=[...look(),$('orderArea').classList.contains('hidden'),$('writeSummary').textContent];btn.click();out.undone=look();btn.click();
    $('order-nes').click();slot('Mario Test (USA)').querySelector('.slot-fav').click();const before=await snapshot();out.result=await store();const after=await snapshot();out.text=after[M];out.changed=Object.keys({...before,...after}).filter(k=>before[k]!==after[k]).sort();
    await reread();out.reread=look();out.stars=Object.keys(await snapshot()).some(k=>k.endsWith('sra-favorites.metadata.pegasus.txt'))&&sys().includes('Favorites');
    sysDrag('gba','nes');out.result2=await store();out.moved=(await snapshot())[M];await reread();out.still=look();btn.click();out.wait=$('writeSummary').textContent;out.result3=await store();out.back=(await snapshot())[M];await reread();out.end=look();return out`);
  const S='Sonic Arcade (built-in)';assert.equal(r.off,true,'the button is there without a stick');assert.equal(r.first[0],false);assert.equal(r.first[1],'Hide Sonic Arcade');assert.ok(r.first[2].includes(S)&&r.first[3]&&r.first[4]);
  assert.equal(r.hidden[0],'Show Sonic Arcade');assert.ok(!r.hidden[1].includes(S));assert.deepEqual(r.hidden.slice(2,5),[false,false,false],'no tab, something to write, another menu open');assert.match(r.hidden[5],/Sonic Arcade hidden/);assert.deepEqual(r.undone,r.first.slice(1));
  assert.match(r.result[1],/Sonic Arcade is hidden from the menu\. Nothing was deleted\./);assert.ok(r.text.split('\r\n').every(l=>!l||l.startsWith('# ')),'Pegasus still reads a line: '+r.text);assert.ok(!r.changed.some(k=>/1up$/.test(k)));
  assert.deepEqual([r.reread[0],r.reread[1].includes(S),r.reread[2],r.reread[3]],['Show Sonic Arcade',false,false,true]);assert.ok(r.stars,'Favorites went with it');
  assert.ok(r.moved.split('\r\n').every(l=>!l||l.startsWith('# ')),'moving the systems showed it again');assert.equal(r.still[0],'Show Sonic Arcade');assert.match(r.wait,/Sonic Arcade shown again/);assert.match(r.result3[1],/Sonic Arcade is in the menu again\./);
  assert.equal(r.back.replace(/sort-by: \d+/,''),SONIC.replace(/sort-by: \d+/,''),'the file did not come back as it was');assert.equal(r.end[0],'Hide Sonic Arcade');assert.ok(r.end[1].includes(S)&&r.end[2]&&r.end[3]);
});
test('favorites: games of several systems in one menu, with its own order; stand-ins start the real games; read back, changed and removed',async()=>{
  const SONIC='collection: Sonic Arcade\nshortname: sonic\nsort-by: 00\nextensions: 1up\n\ngame: Sonic Arcade\nfile: Sonic Arcade.1up\n';
  const PICO='\ngame: Pico Game\nfile: Pico\'s Game.md\nlaunch: am start\n  -n com.retroarch/.X\n  -e ROM "{file.path}"\n  -e LIBRETRO pico.so\n';
  await usb('SonicUpdate.state',RATED);const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}
    for(const [p,b] of Object.entries({...${JSON.stringify(BASEKIT)},'ROMs/sonic/metadata.pegasus.txt':${JSON.stringify(SONIC)},'ROMs/sonic/Sonic Arcade.1up':'','ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)},'ROMs/megadrive/metadata.pegasus.txt':${JSON.stringify(MD_HEAD+PICO)},
      'ROMs/nes/Mario Test (USA).nes':'M','ROMs/nes/Kid Test (USA).nes':'K','ROMs/nes/media/Mario Test (USA)/logo.png':'LOGO','ROMs/megadrive/Hog.md':'H',"ROMs/megadrive/Pico's Game.md":'P'}))await mk(drive,p,b);
    $('usbBtn').click();await until(()=>document.querySelector('#order-nes'));await wait(200);
    const tabs=()=>[...document.querySelectorAll('#orderTabs .tab')].map(t=>t.textContent),open=async f=>{$('order-'+f).click();await wait(50)},star=t=>slot(t).querySelector('.slot-fav').click(),FILE='ROMs/sonic/sra-favorites.metadata.pegasus.txt';
    const out={tabs0:tabs(),sys0:sys(),off:$('writeBtn').disabled};await open('favorites');out.empty=[slots().length,$('orderHelp').textContent];
    await open('nes');star('Mario Test (USA)');star('Kid Test (USA)');star('Kid Test (USA)');out.pressed=slot('Mario Test (USA)').querySelector('.slot-fav').getAttribute('aria-pressed');
    await open('megadrive');star('Hog');const fixed=$('orderFixed').textContent;out.fixed=/Pico Game/.test(fixed);
    await open('favorites');out.list=slots();out.names=[...document.querySelectorAll('#orderPages .sys')].map(x=>x.textContent);drag('Hog','Mario Test (USA)');out.dragged=slots();out.sys=sys();out.tabs=tabs();out.summary=$('writeSummary').textContent;
    const before=await snapshot();let stop=answer([]);out.result=await write();stop();const after=await snapshot();out.changed=Object.keys({...before,...after}).filter(k=>before[k]!==after[k]).sort();out.file=after[FILE];
    await reread();await open('favorites');out.back=slots();out.clean=[$('writeBtn').disabled,$('orderDirty').classList.contains('hidden')];
    // Last place in the systems order, one game less, and a logo chosen in the Favorites menu goes to the game's own folder.
    sysDrag('favorites',-1);star('Mario Test (USA)');out.sys2=sys();
    slot('Hog').querySelector('.slot-logo').click();await until(()=>document.querySelector('#logoResults button'));document.querySelector('#logoResults button').click();await wait(200);
    stop=answer([]);out.result2=await write();stop();const s2=await snapshot();out.file2=s2[FILE];out.stands=Object.keys(s2).filter(k=>/sra-fav/.test(k)).sort();out.logo='ROMs/megadrive/media/Hog/logo.png' in s2;out.headers=['sonic','nes','megadrive'].map(f=>/sort-by: (\\S+)/.exec(s2['ROMs/'+f+'/metadata.pegasus.txt'])[1]);
    await reread();out.sys3=sys();await open('favorites');star('Hog');out.gone=sys();stop=answer([]);out.result3=await write();stop();const s3=await snapshot();out.left=Object.keys(s3).filter(k=>/sra-fav/.test(k));out.games=['ROMs/nes/Mario Test (USA).nes','ROMs/megadrive/Hog.md'].every(k=>k in s3);return out`);
  assert.deepEqual(r.tabs0[0],'★ Favorites0');assert.ok(!r.sys0.includes('Favorites'),'an empty Favorites menu is not on the cabinet');assert.ok(r.off);assert.equal(r.empty[0],0);assert.match(r.empty[1],/click the star on a game/);
  assert.equal(r.pressed,'true');assert.deepEqual(r.list,['Mario Test (USA)','Hog']);assert.deepEqual(r.names,['NES','Genesis']);assert.deepEqual(r.dragged,['Hog','Mario Test (USA)']);
  assert.equal(r.sys[0],'Favorites');assert.equal(r.tabs[0],'★ Favorites2 · changed');assert.match(r.summary,/Menu order: Favorites/);
  assert.deepEqual(r.result,['Menu order saved','Favorites saved: 2 games.']);
  assert.deepEqual(r.changed,['ROMs/sonic/sra-favorites.metadata.pegasus.txt','ROMs/sonic/sra-favorites/','ROMs/sonic/sra-favorites/megadrive - Hog.md.fav','ROMs/sonic/sra-favorites/nes - Mario Test (USA).nes.fav'],'something else changed');
  const entry=n=>r.file.split('\n\n').find(b=>b.includes(`game: ${n}`));
  assert.match(r.file,/^# Favorites[^\n]*\ncollection: Favorites\nshortname: favorites\nsort-by: 0\n\n/);
  assert.equal(entry('Mario Test (USA)').trim(),['game: Mario Test (USA)','file: sra-favorites/nes - Mario Test (USA).nes.fav','sort-by: 0002','launch: am start -n com.retroarch/.browser.retroactivity.RetroActivityFuture -e ROM "{file.dir}/../../nes/Mario Test (USA).nes" -e LIBRETRO /data/data/com.retroarch/cores/fceumm_libretro_android.so -e CONFIGFILE /storage/emulated/0/RetroArch/kit/retroarch.cfg -e QUITFOCUS --activity-clear-task --activity-clear-top --activity-no-history','x-favorite: nes/Mario Test (USA).nes','assets.logo: ../nes/media/Mario Test (USA)/logo.png'].join('\n'));
  assert.match(entry('Hog'),/sort-by: 0001\n.*-e ROM \{file\.dir\}\/\.\.\/\.\.\/megadrive\/Hog\.md .*genesis_plus_gx/);
  assert.deepEqual(r.back,['Hog','Mario Test (USA)'],'not read back');assert.deepEqual(r.clean,[true,true]);
  assert.equal(r.sys2.at(-1),'Favorites');assert.match(r.result2[1],/Favorites saved: 1 game\./);assert.match(r.file2,/assets\.logo: \.\.\/megadrive\/media\/Hog\/logo\.png/);assert.ok(r.logo);
  assert.deepEqual(r.stands,['ROMs/sonic/sra-favorites.metadata.pegasus.txt','ROMs/sonic/sra-favorites/','ROMs/sonic/sra-favorites/megadrive - Hog.md.fav']);
  assert.equal(r.sys3.at(-1),'Favorites','the place of the menu was not read back');assert.ok(/sort-by: (\S+)/.exec(r.file2)[1]>r.headers.sort().at(-1));
  assert.ok(!r.gone.includes('Favorites'));assert.match(r.result3[1],/The Favorites menu was removed/);assert.deepEqual(r.left,[]);assert.ok(r.games);
  const {launchOf,favLaunch}=new Function(`const basename=n=>n.replace(/\\.[^.]*$/,'');${PAGE.slice(PAGE.indexOf('function launchOf('),PAGE.indexOf('// Writes the list and its stand-ins again'))};return {launchOf,favLaunch}`)();
  assert.equal(favLaunch(launchOf(MD_HEAD+PICO,"Pico's Game.md"),'megadrive',"Pico's Game.md"),`am start -n com.retroarch/.X -e ROM "{file.dir}/../../megadrive/Pico's Game.md" -e LIBRETRO pico.so`,"a game's own command");
  assert.match(launchOf(MD_HEAD+PICO,'Hog.md'),/genesis_plus_gx/);assert.equal(favLaunch('am start -d {file.uri}','nes','a.nes'),null);
});
test('arrange: a logo per game, from the picker (title as text offline) or Find missing logos; written by Write',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}
    await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});await mk(drive,'ROMs/nes/Mario Test (USA).nes','M');await mk(drive,'ROMs/nes/Kid Test (USA).nes','K');await mk(drive,'ROMs/nes/Zelda Test (USA).nes','Z');await mk(drive,'ROMs/nes/media/Kid Test (USA)/logo.png','OLD LOGO');
    $('usbBtn').click();await until(()=>document.querySelector('#orderPages .slot'));await wait(200);
    slot('Mario Test (USA)').querySelector('.slot-logo').click();await until(()=>!$('logoOverlay').classList.contains('hidden'));await until(()=>/online/.test($('logoStatus').textContent));
    const out={title:$('logoTitle').textContent,query:$('logoQuery').value,options:[...$('logoResults').querySelectorAll('button')].map(b=>b.title),status:$('logoStatus').textContent,sel:document.querySelector('#orderPages .slot[aria-pressed="true"]')?.textContent||''};
    $('logoResults').querySelector('button').click();await wait(100);out.closed=$('logoOverlay').classList.contains('hidden');out.mine=!!slot('Mario Test (USA)').querySelector('.slot-logo.mine img');await wait(100);
    out.oldKept=!!slot('Kid Test (USA)').querySelector('.slot-logo:not(.mine) img');
    btn('orderLogosBtn');await until(()=>slot('Zelda Test (USA)').querySelector('.slot-logo.mine img'));out.kidAfter=!!slot('Kid Test (USA)').querySelector('.slot-logo:not(.mine) img');out.dirty=!$('orderDirty').classList.contains('hidden');out.summary=$('writeSummary').textContent;
    const stop=answer([]);out.result=await write();stop();const after=await snapshot();out.files=Object.keys(after).filter(k=>k.includes('/media/')).sort();
    out.png=after['ROMs/nes/media/Mario Test (USA)/logo.png']?.slice(1,4);out.kidLogo=after['ROMs/nes/media/Kid Test (USA)/logo.png'];return out`);
  assert.equal(r.title,'Logo for Mario Test (USA)');assert.equal(r.query,'Mario Test','the search starts with the plain title');
  assert.deepEqual(r.options,['Title as text (made here)']);assert.match(r.status,/No logo found online/);assert.equal(r.sel,'','clicking the logo selected the game');
  assert.ok(r.closed);assert.ok(r.mine,'the chosen logo is not shown on the tile');
  assert.ok(r.oldKept,'the USB logo of another game went away when the tiles were drawn again');assert.ok(r.kidAfter,'Find missing logos replaced a logo the USB has');assert.ok(r.dirty);assert.match(r.summary,/Menu order: 2 logos/);
  assert.equal(r.result[0],'Menu order saved');assert.match(r.result[1],/^2 logos you chose were saved\.$/);
  assert.deepEqual(r.files,['ROMs/nes/media/','ROMs/nes/media/Kid Test (USA)/','ROMs/nes/media/Kid Test (USA)/logo.png','ROMs/nes/media/Mario Test (USA)/','ROMs/nes/media/Mario Test (USA)/logo.png','ROMs/nes/media/Zelda Test (USA)/','ROMs/nes/media/Zelda Test (USA)/logo.png']);
  assert.equal(r.kidLogo,'OLD LOGO','a logo the USB has was replaced');
  assert.equal(r.png,'PNG');
});
// Two tiny real 7-Zip files holding "ROM OF GAME A" (Game A (USA).md) and "ROM OF GAME B" (Game B (USA).md).
const ARCHIVE_7Z={
  'Game A (USA).7z':'N3q8ryccAAPsOu7tGAAAAAAAAAB2AAAAAAAAAEPbRh4AKRPFzriB9qpAhRHCxxcNDIT//9qnAAABBAYAAQkYAAcLAQABIwMBAQVdAACAAAwNAAgKAWNUDqsAAAUBESEARwBhAG0AZQAgAEEAIAAoAFUAUwBBACkALgBtAGQAAAAUCgEA60pIFm6L3QESCgEAwSNIFm6L3QETCgEA60pIFm6L3QEVBgEAIIC2gQAA',
  'Game B (USA).7z':'N3q8ryccAAPbFYFlGAAAAAAAAAB2AAAAAAAAABgKAGwAKRPFzriB9qpAhRHCxxexXIT//9qnAAABBAYAAQkYAAcLAQABIwMBAQVdAACAAAwNAAgKAdkFBzIAAAUBESEARwBhAG0AZQAgAEIAIAAoAFUAUwBBACkALgBtAGQAAAAUCgEAMXtNFm6L3QESCgEAMXtNFm6L3QETCgEAMXtNFm6L3QEVBgEAIIC2gQAA',
};
test('console games with known controls get a control picture: also ones already on the USB, never over a picture of the user',async()=>{
  const data={...CONSOLE_DATA,systems:{snes:{games:{'Hop Hero (USA)':cgame('SNES HOP HERO',['B','Y','R'],{labels:{B:'Jump.',Y:'Run',R:'Dash'}}),'Old Game (USA)':cgame('OLD',['B'],{labels:{B:'Swing'}}),'Own Picture (USA)':cgame('OWN',['B'],{labels:{B:'Hidden'}}),'No Labels (USA)':cgame('NOLAB',['B'],{labels:{}})}}}};
  await usb();const r=await run(`${consoleSetup().replace('JSON.stringify('+JSON.stringify(CONSOLE_DATA)+')','JSON.stringify('+JSON.stringify(data)+')')}${ARRANGE_HELPERS}const out={};
    web['/data/genesis-controls.json']=()=>new Response(JSON.stringify({games:{'Road Test':{A:'Horn',B:'Gas',C:'Brake',tip:'Drive on the right'}}}));
    const put2=async(p,t)=>{const parts=p.split('/'),n=parts.pop();let d=drive;for(const x of parts)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)};
    for(const [p,t] of Object.entries(${JSON.stringify({...BASEKIT,'ROMs/snes/metadata.pegasus.txt':SNES_HEAD,'ROMs/megadrive/metadata.pegasus.txt':MD_HEAD,'ROMs/snes/Old Game (USA).sfc':'OLD','ROMs/snes/Own Picture (USA).sfc':'OWN','ROMs/snes/No Labels (USA).sfc':'NOLAB','ROMs/snes/Who Knows.sfc':'?','ROMs/megadrive/Road Test (Europe).md':'R','ROMs/megadrive/Plain Hog.md':'P','ROMs/nes/metadata.pegasus.txt':NES_HEAD,'ROMs/nes/Plain Kid.nes':'K','ROMs/snes/media/Own Picture (USA)/panel.png':'MY OWN PICTURE'})}))await put2(p,t);
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){texts.push(String(t));return fill.call(this,t,...a)};
    const snapshot=async()=>{const out={},walk=async(d,p)=>{for await(const [n,h] of d.entries())if(h.kind==='directory')await walk(h,p+n+'/');else out[p+n]=await (await h.getFile()).text()};await walk(drive,'');return out};
    const shots=s=>Object.keys(s).filter(k=>/panel/.test(k)).sort();
    const stop=answer([false]);$('usbBtn').click();await until(()=>otabs().some(t=>/^SNES/.test(t)));await wait(200);
    $('clearBtn').click();await ctick('Hop Hero (USA).sfc');tick('arcadePanels',false);out.off=(await cwrite())[1];out.offShots=shots(await snapshot());
    tick('arcadePanels',true);$('clearBtn').click();await ctick('Hop Hero (USA).sfc');texts.length=0;out.on=(await cwrite())[1];let s=await snapshot();out.shots=shots(s);out.own=s['ROMs/snes/media/Own Picture (USA)/panel.png'];
    out.texts=['JUMP','RUN','DASH','SWING','HIDDEN','GAS','BRAKE','HORN','SELECT','A BUTTON','B BUTTON','C BUTTON'].filter(t=>texts.includes(t));out.note=texts.join(' ');
    $('clearBtn').click();await ctick('Hop Hero (USA).sfc');out.again=(await cwrite())[1];stop();return out`);
  assert.doesNotMatch(r.off,/control picture/);assert.deepEqual(r.offShots,['ROMs/snes/media/Own Picture (USA)/panel.png']);
  assert.match(r.on,/5 control pictures made for console games\./);assert.equal(r.own,'MY OWN PICTURE');
  assert.deepEqual(r.shots,['ROMs/megadrive/media/Plain Hog/panel.png','ROMs/megadrive/media/Road Test (Europe)/panel.png','ROMs/nes/media/Plain Kid/panel.png','ROMs/snes/media/Hop Hero (USA)/panel.png','ROMs/snes/media/Old Game (USA)/panel.png','ROMs/snes/media/Own Picture (USA)/panel.png']);
  assert.deepEqual(r.texts,['JUMP','RUN','SWING','GAS','BRAKE','HORN','SELECT','A BUTTON','B BUTTON','C BUTTON'],'NES and Genesis games without known labels show the plain buttons');assert.match(r.note,/ALSO USES R \(DASH\): NO BUTTON FOR IT ON THE CABINET/);
  assert.doesNotMatch(r.again,/control picture/,'a picture that is there was made again');
});
test('arrange: Auto logos fills one page: clear background first, then the smallest file, and only the same game',async()=>{
  await usb('SonicUpdate.state',RATED);const games=Array.from({length:11},(_,i)=>`Game ${String.fromCharCode(65+i)} (USA).nes`);
  const r=await run(`${mkfiles}${ARRANGE_HELPERS}const out={};
    await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});for(const g of ${JSON.stringify(games)})await mk(drive,'ROMs/nes/'+g,g);await mk(drive,'ROMs/nes/Hero, The - Part 1 (USA).nes','H');await mk(drive,'ROMs/nes/media/Game B (USA)/logo.png','OLD LOGO');
    const pic=async(colour,{clear=true,noise=0,w=300,h=200}={})=>{const e=document.createElement('canvas');e.width=w;e.height=h;const x=e.getContext('2d');if(!clear){x.fillStyle='#fff';x.fillRect(0,0,w,h)}x.fillStyle=colour;x.fillRect(w/6,h/4,w/1.5,h/2);
      for(let i=0;i<noise;i++){x.fillStyle='rgb(250,'+(i*37%200)+','+(i*91%200)+')';x.fillRect(w/6+(i*53)%(w/1.5-4),h/4+(i*29)%(h/2-4),3,3)}return new Promise(r=>e.toBlob(r,'image/png'))};
    const art={'a1/clearlogo.png':await pic('#f00',{noise:900}),'a1/wheel.png':await pic('#00f'),'a2/wheel.png':await pic('#0f0',{clear:false}),'c1/clearlogo.png':await pic('#0ff'),'e1/clearlogo.png':await pic('#ff0',{w:60,h:40})};
    const rows={'game a':[{title:'Game A',rom_hash:'a1'},{title:'Game A',rom_hash:'a2'},{title:'Game A Deluxe',rom_hash:'e1'}],'the hero part 1':[{title:'The Hero: Part 1',rom_hash:'c1'}]},hex=h=>h.padEnd(32,'0');
    web['/artwork/api/v1/browse']=u=>{const q=new URL(u,location.href).searchParams.get('q').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();return new Response(JSON.stringify({games:(rows[q]||[]).map(x=>({...x,rom_hash:hex(x.rom_hash)}))}))};
    web['/artwork/assets/images/']=u=>{const k=Object.keys(art).find(k=>u.includes('/'+hex(k.split('/')[0])+'/'+k.split('/')[1]));return k?new Response(art[k],{headers:{'content-type':'image/png'}}):new Response('',{status:404})};
    $('usbBtn').click();await until(()=>document.querySelector('#orderPages .slot'));await wait(200);btn('orderNameBtn');await wait(100);
    const colour=async t=>{const i=slot(t).querySelector('.slot-logo.mine img');if(!i)return null;const bm=await createImageBitmap(await (await fetch(i.src)).blob()),e=document.createElement('canvas');e.width=400;e.height=300;const x=e.getContext('2d');x.drawImage(bm,0,0);return [...x.getImageData(200,150,1,1).data].join()};
    const mine=()=>[...document.querySelectorAll('#orderPages .order-page')].map(p=>p.querySelectorAll('.slot-logo.mine').length);
    out.buttons=[...document.querySelectorAll('.page-logos')].map(b=>b.textContent);document.querySelectorAll('.page-logos')[0].click();out.busy=[...document.querySelectorAll('.page-logos'),$('orderLogosBtn')].every(b=>b.disabled);
    await until(()=>/logos? added/.test($('toast').textContent));await wait(100);out.toast=$('toast').textContent;out.mine=mine();out.a=await colour('Game A (USA)');out.old=!slot('Game B (USA)').querySelector('.slot-logo.mine');
    document.querySelectorAll('.page-logos')[1].click();await until(()=>/^3 logos added/.test($('toast').textContent));await wait(100);out.mine2=mine();out.hero=await colour('Hero, The - Part 1 (USA)');
    document.querySelectorAll('.page-logos')[1].click();await until(()=>/no new logos/.test($('toast').textContent));out.none=$('toast').textContent;out.again=[...document.querySelectorAll('.page-logos')].every(b=>!b.disabled&&b.textContent==='Auto logos');return out`);
  assert.deepEqual(r.buttons,['Auto logos','Auto logos']);assert.ok(r.busy);assert.match(r.toast,/^8 logos added: 1 found online, 7 made from the title/);
  assert.deepEqual(r.mine,[8,0],'only the page that was clicked');assert.ok(r.old,'a logo on the USB was replaced');
  assert.equal(r.a,'0,0,255,255','not the smallest logo with a clear background');assert.deepEqual(r.mine2,[8,3]);assert.equal(r.hero,'0,255,255,255','"Hero, The" was not found as "The Hero"');
  assert.equal(r.none,'Page 2: no new logos. 2 still have the title as text: nothing was found online.');assert.ok(r.again);
});
test('arrange: the controls editor shows the picture, changes its labels, and keeps them on the USB as text',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${ARRANGE_HELPERS}const out={};
    for(const [p,t] of Object.entries(${JSON.stringify({...BASEKIT,'ROMs/nes/metadata.pegasus.txt':NES_HEAD,'ROMs/nes/Mario Test (USA).nes':'M','ROMs/nes/Kid Test (USA).nes':'K','ROMs/nes/media/Kid Test (USA)/logo.png':'BROKEN'})})){const parts=p.split('/'),n=parts.pop();let d=drive;for(const x of parts)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)}
    const kid=await (await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('nes')).getDirectoryHandle('media')).getDirectoryHandle('Kid Test (USA)');await put(kid,'panel.png',red);
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){texts.push(String(t));return fill.call(this,t,...a)};
    const form=()=>['ctlJoy','ctlBlue','ctlOrange','ctlRed','ctlNotes'].map(i=>$(i).value),open=async t=>{slot(t).querySelector('.slot-ctl').click();await until(()=>!$('ctlOverlay').classList.contains('hidden'));await wait(300)};
    const shown=()=>$('ctlCanvas').getContext('2d').getImageData(0,0,1280,1024).data.some((v,i)=>i%4===3&&v),stop=answer([false]);
    choose('goodfb');await wait(100);await open('Good Game');out.auto=form();out.mirror=$('ctlMirror').checked;out.drawn=shown()&&texts.includes('PUNCH');out.title=$('ctlTitle').textContent;out.reset=$('ctlResetBtn').classList.contains('hidden');out.sel=document.querySelector('#orderPages .slot[aria-pressed="true"]')?.textContent||'';
    btn('ctlSaveBtn');out.unchanged=$('orderDirty').classList.contains('hidden');
    await open('Good Game');texts.length=0;type('ctlBlue','Big punch');type('ctlNotes','Tip one');await wait(300);out.live=texts.includes('BIG PUNCH')&&texts.includes('TIP ONE');btn('ctlCancelBtn');out.cancelled=$('orderDirty').classList.contains('hidden');
    await open('Good Game');type('ctlBlue','Big punch');type('ctlNotes','Tip one');btn('ctlSaveBtn');out.green=!!slot('Good Game').querySelector('.slot-ctl.mine');
    $('usbBtn').click();await until(()=>otabs().some(t=>/^NES/.test(t)));await wait(200);[...document.querySelectorAll('#orderTabs .tab')].find(t=>/^NES/.test(t.textContent)).click();await wait(100);
    for(const [t,v] of [['Mario Test (USA)','Jump'],['Kid Test (USA)','Shoot']]){await open(t);out.letter=$('ctlBlueLabel').textContent;type('ctlBlue',v);tick('ctlMirror',false);out.copied=$('ctlBlue2').value;type('ctlBlue2','Wait');btn('ctlSaveBtn')}
    out.summary=$('writeSummary').textContent;tick('arcadePanels',false);texts.length=0;out.result=await write();out.texts=['BIG PUNCH','JUMP','SHOOT','WAIT'].map(t=>texts.includes(t));
    let after=await snapshot();out.json=JSON.parse(after['SonicRetroARCH-manager/controls.json']).games;out.files=Object.keys(after).filter(k=>/panel/.test(k)).sort();out.desc=/description: (.*)/.exec(after['ROMs/fbneo/metadata.pegasus.txt'])[1];out.dirty=$('orderDirty').classList.contains('hidden');
    // Written again with the pictures on: the user's labels stay. Then back to automatic.
    tick('arcadePanels',true);texts.length=0;await write();out.again=[texts.includes('BIG PUNCH'),texts.includes('BUTTON 3')];$('clearBtn').click();await wait(100);
    await open('Mario Test (USA)');out.saved=[form()[1],$('ctlBlue2').value,$('ctlMirror').checked];btn('ctlResetBtn');out.back=await write();stop();after=await snapshot();out.left=[Object.keys(JSON.parse(after['SonicRetroARCH-manager/controls.json']).games),'ROMs/nes/media/Mario Test (USA)/panel.png' in after];return out`);
  assert.deepEqual(r.auto,['Move','Button 3','Punch','Kick','FinalBurn Neo. 1 or 2 players.']);assert.equal(r.mirror,true);assert.ok(r.drawn,'no preview');assert.equal(r.title,'Controls for Good Game');assert.ok(r.reset);assert.equal(r.sel,'','the button selected the game');
  assert.ok(r.unchanged);assert.ok(r.live,'typing did not change the preview');assert.ok(r.cancelled);assert.ok(r.green);assert.equal(r.letter,'Blue button (Select)');assert.equal(r.copied,'Shoot');
  assert.match(r.summary,/3 control pictures/);assert.equal(r.result[0],'Games added',r.result[1]);assert.match(r.result[1],/3 control pictures you changed were saved\./);assert.deepEqual(r.texts,[true,true,true,true]);
  assert.deepEqual(Object.keys(r.json),['fbneo/goodfb.zip','nes/kid test (usa).nes','nes/mario test (usa).nes']);assert.deepEqual([r.json['fbneo/goodfb.zip'].blue,r.json['nes/mario test (usa).nes'].blue2,r.json['nes/mario test (usa).nes'].mirror],['Big punch','Wait',false]);
  assert.deepEqual(r.files,['ROMs/fbneo/media/goodfb/panel.png','ROMs/nes/media/Kid Test (USA)/panel.before.png','ROMs/nes/media/Kid Test (USA)/panel.png','ROMs/nes/media/Mario Test (USA)/panel.png']);
  assert.match(r.desc,/left to right: Big punch, Punch, Kick/);assert.ok(r.dirty);assert.deepEqual(r.again,[true,false]);assert.deepEqual(r.saved,['Jump','Wait',false]);assert.match(r.back[1],/1 control picture you changed was saved/);
  assert.deepEqual(r.left,[['fbneo/goodfb.zip','nes/kid test (usa).nes'],true],'back to automatic is the plain picture');
});
test('arrange: a Genesis game opens with its own controls from the Genesis list',async()=>{
  const list=JSON.parse(readFileSync(join(ROOT,'data','genesis-controls.json'),'utf8'));
  await usb();const r=await run(`${arcadeSetup()}${ARRANGE_HELPERS}const out={},mk=async(root,p,t)=>{const a=p.split('/'),n=a.pop();let d=root;for(const x of a)d=await d.getDirectoryHandle(x,{create:true});await put(d,n,t)};web['/data/genesis-controls.json']=()=>new Response(JSON.stringify(${JSON.stringify(list)}));
    await mk(drive,'ROMs/megadrive/metadata.pegasus.txt',${JSON.stringify(MD_HEAD)});for(const n of ['Golden Axe (World) (Rev A)','Streets of Rage II (Europe)','No Such Game (USA)'])await mk(drive,'ROMs/megadrive/'+n+'.md',n);
    for(const [p,t] of Object.entries(${JSON.stringify(BASEKIT)}))await mk(drive,p,t);
    const stop=answer([false]);$('usbBtn').click();await until(()=>otabs().some(t=>/Genesis|Mega ?Drive/i.test(t)));await wait(200);[...document.querySelectorAll('#orderTabs .tab')].find(t=>/Genesis|Mega ?Drive/i.test(t.textContent)).click();await wait(100);
    for(const t of ['Golden Axe','Streets of Rage II','No Such Game']){[...document.querySelectorAll('#orderPages .slot')].find(s=>s.textContent.includes(t)).querySelector('.slot-ctl').click();await until(()=>!$('ctlOverlay').classList.contains('hidden'));await wait(200);
      out[t]=['ctlBlue','ctlOrange','ctlRed'].map(i=>$(i).value);out.letters=['ctlBlueLabel','ctlOrangeLabel','ctlRedLabel'].map(i=>$(i).textContent);btn('ctlCancelBtn')}stop();return out`)
  assert.deepEqual(r['Golden Axe'],['Magic','Attack','Jump']);assert.deepEqual(r['Streets of Rage II'],['Special attack','Attack','Jump']);assert.deepEqual(r['No Such Game'],['A button','B button','C button']);
  assert.deepEqual(r.letters,['Blue button (A)','Orange button (B)','Red button (C)']);
});
test('online: console catalog search, editable IDs, login-lock check, 7z/zip extraction and skip already on USB',async()=>{
  await usb('SonicUpdate.state',RATED);
  const r=await run(`${mkfiles}${ARRANGE_HELPERS}
    localStorage.removeItem('sonicretroarch.archiveIds');
    const zip=await import('/vendor/zipjs/index.min.js'),make=async files=>{const w=new zip.ZipWriter(new zip.BlobWriter('application/zip'),{level:0});for(const [n,t] of Object.entries(files))await w.add(n,new zip.TextReader(t));return w.close()};
    const snesZip=await make({'Hop Hero (USA).sfc':'SNES HOP HERO ONLINE'});
    const z7=${JSON.stringify(ARCHIVE_7Z)};
    const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    web['/data/console-button-usage.json']=()=>new Response(JSON.stringify(${JSON.stringify(CONSOLE_DATA)}));
    await mk(drive,'ROMs/megadrive/metadata.pegasus.txt',${JSON.stringify(MD_HEAD)});
    await mk(drive,'ROMs/megadrive/Game B (USA).md','ALREADY ON USB');
    await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(SNES_HEAD)});
    $('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden'));await wait(150);
    let downloads=[];
    web['archive.org/metadata/locked-item']=()=>new Response(JSON.stringify({metadata:{'access-restricted-item':'true'},files:[{name:'Secret (USA).7z',size:'100',private:'true'}]}));
    web['archive.org/metadata/nointro.md']=()=>new Response(JSON.stringify({metadata:{title:'No-Intro MD'},files:[
      {name:'Game A (USA).7z',size:String(b64(z7['Game A (USA).7z']).length)},
      {name:'Game B (USA).7z',size:String(b64(z7['Game B (USA).7z']).length)},
      {name:'Broken (USA).7z',size:'10'},
      {name:'readme.txt',size:'5'}]}));
    web['archive.org/metadata/custom-snes']=()=>new Response(JSON.stringify({metadata:{title:'Custom SNES'},files:[
      {name:'Hop Hero (USA).zip',size:String(snesZip.size)},
      {name:'Big Fighter (USA).sfc',size:'8'}]}));
    web['cors.archive.org/cors/nointro.md/']=u=>{
      const name=decodeURIComponent(u.split('/').pop());downloads.push('md:'+name);
      if(name==='Broken (USA).7z')return new Response('',{status:403});
      return new Response(b64(z7[name]),{headers:{'content-length':String(b64(z7[name]).length)}});
    };
    web['cors.archive.org/cors/custom-snes/']=u=>{
      const name=decodeURIComponent(u.split('/').pop());downloads.push('snes:'+name);
      if(name==='Hop Hero (USA).zip')return new Response(snesZip,{headers:{'content-length':String(snesZip.size)}});
      return new Response('SNES BIG',{headers:{'content-length':'8'}});
    };
    const out={};
    // 1. Login-locked collection shows a clear error and does not close modal.
    $('addArchiveBtn').click();await until(()=>!$('archiveOverlay').classList.contains('hidden'));
    out.defaultMd=$('archiveIdInput').value;
    $('archiveIdInput').value='locked-item';$('archiveLoadBtn').click();
    await until(()=>/requires signing in online/.test($('archiveStatus').textContent));
    out.lockedErr=$('archiveStatus').textContent;
    // 2. Reset default restores nointro.md, then load Genesis catalog.
    $('archiveResetBtn').click();out.resetMd=$('archiveIdInput').value;
    $('archiveLoadBtn').click();await until(()=>$('archiveOverlay').classList.contains('hidden'));
    out.mdRows=[...document.querySelectorAll('.console-row')].map(e=>e.dataset.file+'|'+(e.querySelector('input').checked?'x':'-')+'|'+(e.dataset.online||'0'));
    // 3. Load SNES catalog via a full collection URL (persisted in localStorage); fits_3 games stay unticked until chosen.
    $('addArchiveBtn').click();await until(()=>!$('archiveOverlay').classList.contains('hidden'));
    $('archiveSys').value='snes';$('archiveSys').dispatchEvent(new Event('change'));out.defaultSnes=$('archiveIdInput').value;
    $('archiveIdInput').value='https://archive.org/details/custom-snes';$('archiveLoadBtn').click();
    await until(()=>$('archiveOverlay').classList.contains('hidden'));
    out.savedIds=JSON.parse(localStorage.getItem('sonicretroarch.archiveIds')||'{}');
    out.snesRows=[...document.querySelectorAll('.console-row')].map(e=>e.dataset.file+'|'+e.dataset.group+'|'+(e.querySelector('input').checked?'x':'-'));
    // Tick Hop Hero (SNES), plus Game A, Game B (already on USB -> skip download), and Broken (403 -> problem reported).
    document.querySelector('.console-row[data-file="custom-snes/Hop Hero (USA).zip"] input').click();
    await tab('megadrive');
    for(const f of ['nointro.md/Game A (USA).7z','nointro.md/Game B (USA).7z','nointro.md/Broken (USA).7z']){
      document.querySelector('.console-row[data-file="'+f+'"] input').click();
    }
    await wait(100);
    out.sources=[...document.querySelectorAll('#archiveList li')].map(li=>li.dataset.sys+':'+li.dataset.archiveId);
    out.summary=$('writeSummary').textContent;
    const stop=answer([]);out.result=await write();stop();
    const after=await snapshot();
    out.downloads=downloads;
    out.gameA=after['ROMs/megadrive/Game A (USA).md'];
    out.gameB=after['ROMs/megadrive/Game B (USA).md'];
    out.hopHero=after['ROMs/snes/Hop Hero (USA).sfc'];
    out.snesMeta=after['ROMs/snes/metadata.pegasus.txt'];
    // Removing the SNES online source removes its tab while keeping Genesis.
    document.querySelector('#archiveList li[data-sys="snes"] .remove').click();await wait(50);
    out.sourcesAfterRemove=[...document.querySelectorAll('#archiveList li')].map(li=>li.dataset.sys+':'+li.dataset.archiveId);
    out.tabsAfterRemove=[...document.querySelectorAll('#tabs .tab')].map(t=>t.dataset.tab);
    return out`);
  assert.equal(r.defaultMd,'nointro.md');
  assert.match(r.lockedErr,/requires signing in online/);
  assert.equal(r.resetMd,'nointro.md');
  assert.deepEqual(r.mdRows,['nointro.md/Broken (USA).7z|-|1','nointro.md/Game A (USA).7z|-|1','nointro.md/Game B (USA).7z|-|1']);
  assert.equal(r.defaultSnes,'ef_nintendo_snes_no-intro_2024-04-20');
  assert.deepEqual(r.savedIds,{snes:'custom-snes'});
  assert.deepEqual(r.snesRows,['custom-snes/Hop Hero (USA).zip|fits|-'],'online SNES fits_3 games are not auto-ticked');
  assert.deepEqual(r.sources,['megadrive:nointro.md','snes:custom-snes']);
  assert.match(r.summary,/Genesis: 3 games \(3 online\).*SNES: 1 game \(1 online\)/);
  assert.equal(r.result[0],'Games added, with problems');
  assert.match(r.result[1],/2 games copied \(2 online\), 1 already there\. 1 SNES \/ GBA game named in the menu by this manager\..*Broken \(USA\)\.7z \(online\): Online download failed/);
  assert.ok(!r.downloads.includes('md:Game B (USA).7z'),'file already on USB was downloaded unnecessarily');
  assert.ok(r.downloads.includes('md:Game A (USA).7z'));
  assert.ok(r.downloads.includes('snes:Hop Hero (USA).zip'));
  assert.equal(r.gameA,'ROM OF GAME A','7z extracted via libarchive.js WASM');
  assert.equal(r.gameB,'ALREADY ON USB','existing USB ROM was kept');
  assert.equal(r.hopHero,'SNES HOP HERO ONLINE','zip extracted via zip.js');
  assert.match(r.snesMeta,/game: Hop Hero \(USA\)\r?\nfile: Hop Hero \(USA\)\.sfc\r?\nsort-by: 0001/);
  assert.deepEqual(r.sourcesAfterRemove,['megadrive:nointro.md']);
  assert.deepEqual(r.tabsAfterRemove,['megadrive']);
});
test('console stacking: stacks versions like arcade with USA retail newest revision on top and hides Europe/Japan/hacks/prototypes by default for online catalogs',async()=>{
  await usb('SonicUpdate.state',RATED);
  const r=await run(`${mkfiles}
    localStorage.removeItem('sonicretroarch.archiveIds');
    web['archive.org/metadata/nointro.md']=()=>new Response(JSON.stringify({metadata:{title:'No-Intro MD'},files:[
      {name:'Sonic (Japan).7z',size:'100'},
      {name:'Sonic (Europe).7z',size:'100'},
      {name:'Sonic (USA).7z',size:'100'},
      {name:'Sonic (USA) (Rev 1).7z',size:'100'},
      {name:'Sonic (USA, Europe).7z',size:'100'},
      {name:'Sonic (USA) (Beta).7z',size:'100'},
      {name:'Sonic (USA) (Proto 1).7z',size:'100'},
      {name:'Sonic (USA) (Hack).7z',size:'100'},
      {name:'Sonic (USA) [h1C].7z',size:'100'},
      {name:'Sonic (USA) (Virtual Console).7z',size:'100'},
      {name:'Streets (USA).7z',size:'100'},
      {name:'Streets (USA) (Rev A).7z',size:'100'},
      {name:'Streets (USA) (Rev B).7z',size:'100'},
      {name:'Pirates! Gold (USA).7z',size:'100'},
      {name:'Tetris (World).7z',size:'100'},
      {name:'Euro Exclusive (Europe).7z',size:'100'},
      {name:'JP Exclusive (Japan).7z',size:'100'},
      {name:'Unreleased (USA) (Proto).7z',size:'100'},
      {name:'Action 52 (USA) (Unl).7z',size:'100'},
      {name:'[BIOS] Sega Mega Drive (World).7z',size:'100'}
    ]}));
    $('addArchiveBtn').click();await until(()=>!$('archiveOverlay').classList.contains('hidden'));
    $('archiveLoadBtn').click();await until(()=>$('archiveOverlay').classList.contains('hidden'));
    const out={};
    out.usaAuto=$('usaOnly').checked;
    out.usaVisible=!$('usaOnlyWrap').classList.contains('hidden');
    out.tabUsa=$('tab-megadrive').textContent;
    out.infoUsa=$('tabInfo').textContent;
    out.rowsUsa=[...document.querySelectorAll('.console-row')].map(e=>e.dataset.file);
    out.sonicBtnUsa=document.querySelector('.console-row[data-file="nointro.md/Sonic (USA) (Rev 1).7z"] .versions-btn')?.textContent;
    out.streetsBtnUsa=document.querySelector('.console-row[data-file="nointro.md/Streets (USA) (Rev B).7z"] .versions-btn')?.textContent;
    // Top 10 selects only the 4 distinct USA/World retail heads (not duplicate revisions or hidden regions/hacks/protos).
    document.querySelector('.top-btn[data-n="10"]').click();
    out.topSelected=[...document.querySelectorAll('.console-row')].filter(e=>e.querySelector('input').checked).map(e=>e.dataset.file);
    $('clearBtn').click();
    // Unticking "USA retail only" reveals Europe/Japan/hacks/prototypes, still stacked under the USA retail head.
    tick('usaOnly',false);
    out.tabAll=$('tab-megadrive').textContent;
    out.rowsAll=[...document.querySelectorAll('.console-row')].map(e=>e.dataset.file);
    const sonicBtn=document.querySelector('.console-row[data-file="nointro.md/Sonic (USA) (Rev 1).7z"] .versions-btn');
    out.sonicBtnAll=sonicBtn?.textContent;
    sonicBtn.click();
    out.sonicExpanded=[...document.querySelectorAll('.console-row.version')].map(e=>e.dataset.file);
    // Ticking an expanded stacked version updates the selection count and collapsed button badge.
    document.querySelector('.console-row.version[data-file="nointro.md/Sonic (Japan).7z"] input').click();
    document.querySelector('.console-row[data-file="nointro.md/Sonic (USA) (Rev 1).7z"] .versions-btn').click();
    out.sonicAfterTick=document.querySelector('.console-row[data-file="nointro.md/Sonic (USA) (Rev 1).7z"] .versions-btn')?.textContent;
    out.countAfterTick=$('tabCount').textContent;
    return out`);
  assert.equal(r.usaAuto,true,'USA retail only should auto-enable when loading an online collection');
  assert.equal(r.usaVisible,true);
  assert.equal(r.tabUsa,'Genesis4');
  assert.match(r.infoUsa,/4 games \(8 versions, USA default on top\)\. 12 Europe, Japan, prototype, hack or re-release files are hidden: untick "USA retail only" to see them\./);
  assert.deepEqual(r.rowsUsa,[
    'nointro.md/Pirates! Gold (USA).7z',
    'nointro.md/Sonic (USA) (Rev 1).7z',
    'nointro.md/Streets (USA) (Rev B).7z',
    'nointro.md/Tetris (World).7z'
  ]);
  assert.equal(r.sonicBtnUsa,'▸ 2 other versions');
  assert.equal(r.streetsBtnUsa,'▸ 2 other versions');
  assert.deepEqual(r.topSelected,r.rowsUsa);
  assert.equal(r.tabAll,'Genesis9');
  assert.deepEqual(r.rowsAll,[
    'nointro.md/[BIOS] Sega Mega Drive (World).7z',
    'nointro.md/Action 52 (USA) (Unl).7z',
    'nointro.md/Euro Exclusive (Europe).7z',
    'nointro.md/JP Exclusive (Japan).7z',
    'nointro.md/Pirates! Gold (USA).7z',
    'nointro.md/Sonic (USA) (Rev 1).7z',
    'nointro.md/Streets (USA) (Rev B).7z',
    'nointro.md/Tetris (World).7z',
    'nointro.md/Unreleased (USA) (Proto).7z'
  ]);
  assert.equal(r.sonicBtnAll,'▸ 9 other versions');
  assert.equal(r.sonicExpanded.length,9);
  assert.equal(r.sonicExpanded[0],'nointro.md/Sonic (USA).7z','older USA retail version sorts first under the head');
  assert.equal(r.sonicExpanded[1],'nointro.md/Sonic (USA, Europe).7z','multi-region USA sorts next');
  assert.ok(r.sonicExpanded.includes('nointro.md/Sonic (Europe).7z'));
  assert.ok(r.sonicExpanded.includes('nointro.md/Sonic (Japan).7z'));
  assert.ok(r.sonicExpanded.includes('nointro.md/Sonic (USA) (Beta).7z'));
  assert.ok(r.sonicExpanded.includes('nointro.md/Sonic (USA) (Proto 1).7z'));
  assert.ok(r.sonicExpanded.includes('nointro.md/Sonic (USA) (Hack).7z'));
  assert.ok(r.sonicExpanded.includes('nointro.md/Sonic (USA) [h1C].7z'));
  assert.ok(r.sonicExpanded.includes('nointro.md/Sonic (USA) (Virtual Console).7z'));
  assert.equal(r.sonicAfterTick,'▸ 9 other versions · 1 ticked');
  assert.match(r.countAfterTick,/^1 game selected/);
});

test('arrange: Find missing logos treats a name drawn as text as no logo; real white logos and the user\'s own pick stay',async()=>{
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}
    const words=(t,ink)=>{const c=document.createElement('canvas');c.width=400;c.height=300;const x=c.getContext('2d');x.font='900 62px Arial Black, Arial';x.textAlign='center';x.textBaseline='middle';x.lineJoin='round';x.lineWidth=10;x.strokeStyle=ink;x.strokeText(t,200,150);x.fillStyle='#fff';x.fillText(t,200,150);return new Promise(r=>c.toBlob(r))};
    await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});for(const n of ['Found','Nowhere','White','Mine','Picked','Red'])await mk(drive,'ROMs/nes/'+n+'.nes','rom '+n);
    for(const n of ['Found','Nowhere'])await mk(drive,'ROMs/nes/media/'+n+'/logo.png',await words('ZIPNAME','#0d1020'));await mk(drive,'ROMs/nes/media/White/logo.png',await words('WHITE','#000000'));await mk(drive,'ROMs/nes/media/Red/logo.png',red);await reread();
    const text=async n=>{pick(n);slot(n).querySelector('.slot-logo').click();await until(()=>document.querySelector('#logoResults button'));document.querySelector('#logoResults button').click();await wait(100)};
    // Our own text logo, written to the stick first.
    await text('Mine');await write();await reread();const out={},blue=await (()=>{const c=document.createElement('canvas');c.width=400;c.height=300;const x=c.getContext('2d');x.fillStyle='#00f';x.fillRect(50,50,300,200);return new Promise(r=>c.toBlob(r))})(),mine=()=>[...document.querySelectorAll('.slot-logo.mine')].map(b=>b.closest('.slot').querySelector('.slot-name').textContent).sort(),toasted=()=>$('toast').textContent;
    const go=async()=>{$('toast').textContent='';$('orderLogosBtn').click();await until(()=>toasted()&&!$('orderLogosBtn').disabled);return [toasted(),mine()]};
    await text('Picked');web['/thumbs/']=u=>decodeURIComponent(u).endsWith('/Found.png')?new Response(blue):new Response('',{status:404});
    out.first=await go();out.again=await go();web['/thumbs/']=()=>new Response(blue);out.online=await go();await write();out.last=await go();return out`);
  assert.match(r.first[0],/^2 logos added in 1 system: 1 found online, 1 made from the title\. 1 still has the title as text: nothing was found online\. Click/);assert.deepEqual(r.first[1],['Found','Nowhere','Picked']);
  assert.equal(r.again[0],'All systems: no new logos. 2 still have the title as text: nothing was found online.');assert.deepEqual(r.again[1],r.first[1]);
  assert.match(r.online[0],/^2 logos added in 1 system: 2 found online, 0 made from the title\. Click/);assert.deepEqual(r.online[1],['Found','Mine','Nowhere','Picked'],'a white logo or the user\'s own pick was replaced');
  assert.match(r.last[0],/^1 logo added/,'the text the user picked is found once it is on the stick');
});
const MK=`${mkfiles.split('\n')[0]}\n`;
// Menu look (step 5): our own menu theme on the stick, with the kit's kept beside it.
const LOOK_HELPERS=`const nes=${JSON.stringify(NES_HEAD)},at='${THEME_AT}',pic=async(w,h,c)=>{const e=document.createElement('canvas');e.width=w;e.height=h;const x=e.getContext('2d');x.fillStyle=c;x.fillRect(0,0,w,h);return new Promise(r=>e.toBlob(r))};
  await mk(drive,'ROMs/nes/metadata.pegasus.txt',nes);for(const n of ['Alpha','Bravo','Charlie'])await mk(drive,'ROMs/nes/'+n+'.nes','rom '+n);await mk(drive,'ROMs/nes/media/Alpha/logo.png',red);
  const theme=t=>mk(drive,at+'theme.qml',t),packOn=n=>document.querySelector('.look-pack[data-pack="'+n+'"]').click(),bandIs=()=>$('bandBtn').textContent==='Disable band'&&!$('bandBtn').disabled,
    // A new look starts with the band and the panel. pack takes both off again, for the tests that are about something else.
    pack=n=>{const first=$('bandBtn').disabled;packOn(n);if(first&&bandIs()){$('bandBtn').click();if($('lookSide').checked)$('lookSide').click()}},shown=()=>until(()=>$('lookCanvas').dataset.drawn);
  const pixel=async f=>{const b=await createImageBitmap(f),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);return [b.width,b.height,...x.getImageData(b.width/2,b.height/2,1,1).data.slice(0,3)]};
  const file=async p=>{let d=drive;const s=p.split('/'),n=s.pop();for(const x of s)d=await d.getDirectoryHandle(x);return (await d.getFileHandle(n)).getFile()};
  const own=async b=>{const t=new DataTransfer();t.items.add(new File([b],'mine.png',{type:'image/png'}));$('lookFile').files=t.files;$('lookFile').dispatchEvent(new Event('change'));await until(()=>$('lookBack').value==='own')};
  // The background of one system, in the popout of its name. ownBack: what stands below that name without the band.
  const sysBack=(f,v)=>{const b=document.querySelector('.band-face[data-folder="'+f+'"]');if(b.getAttribute('aria-expanded')!=='true')b.click();const s=$('bandPopBack');s.value=v;s.dispatchEvent(new Event('change',{bubbles:true}))},ownBack=f=>document.querySelector('.band-face[data-folder="'+f+'"] small')?.textContent;
  const back=v=>{$('lookBack').value=v;$('lookBack').dispatchEvent(new Event('change'))},state=()=>$('lookState').textContent;`;
test('menu look: a pack, own colors and an own picture are saved as our theme; games and lists stay; the kit\'s look comes back exactly',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={};
    out.none=$('lookBox').classList.contains('hidden');await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,at+'theme.qml.original','ORIGINAL');await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await reread();
    out.first=[state(),$('lookPreview').classList.contains('hidden'),$('lookKit').disabled,$('writeBtn').disabled];$('lookBox').open=true;const start=await snapshot();
    pack('Sunset');await shown();out.sunset=[state(),$('writeSummary').textContent,$('writeBtn').disabled,$('lookPreview').classList.contains('hidden')];out.size=[$('lookCanvas').width,$('lookCanvas').height];
    document.querySelector('[data-shape="4:3"]').click();await wait(200);out.size2=$('lookCanvas').height;
    $('lookUndo').click();out.undone=[state(),$('writeBtn').disabled];pack('Sunset');out.untouched=JSON.stringify(await snapshot())===JSON.stringify(start);
    out.write=await write();const one=await snapshot();out.changed=Object.keys({...start,...one}).filter(k=>start[k]!==one[k]);out.qml=one[at+'theme.qml'];out.before=one[at+'theme-before-look.txt'];out.picture=(await pixel(await file(at+'assets/sra-background.jpg'))).slice(0,2);
    out.saved=[state(),$('writeBtn').disabled];await reread();out.reread=[state(),pages(),$('orderPages').style.getPropertyValue('--cols')];
    type('look-high','#00ff00');out.colors=state();back('own');out.asks=$('lookBack').value;await own(await pic(600,300,'#ff0000'));out.write2=await write();const two=await snapshot();
    out.qml2=two[at+'theme.qml'];out.before2=two[at+'theme-before-look.txt'];out.mine=await pixel(await file(at+'assets/sra-background.jpg'));await reread();out.reread2=[state(),$('lookBack').value,$('look-high').value];
    back('kit');await write();out.qml3=(await snapshot())[at+'theme.qml'];
    $('lookKit').click();out.off=[state(),$('lookNone').classList.contains('hidden')];out.write4=await write();const end=await snapshot();out.back=Object.keys({...start,...end}).filter(k=>start[k]!==end[k]);out.end=state();return out`);
  assert.ok(r.none,'Menu look was offered without the kit\'s menu on the stick');assert.deepEqual(r.first,['Default look',true,true,true]);
  assert.equal(r.sunset[0],'Sunset · changed');assert.match(r.sunset[1],/^Menu look: Sunsetonly how the menu looks changes$/);assert.deepEqual(r.sunset.slice(2),[false,false]);assert.deepEqual(r.size,[1280,1024]);assert.equal(r.size2,960);
  assert.deepEqual(r.undone,['Default look',true]);assert.ok(r.untouched,'choosing a look changed the stick before Write');
  assert.deepEqual(r.write,['Menu look saved','Menu look saved. The old menu file is kept on the stick, and "Put the default look back" restores it.']);
  assert.deepEqual(r.changed.sort(),[`${THEME_AT}assets/sra-background.jpg`,`${THEME_AT}theme-before-look.txt`,`${THEME_AT}theme.qml`]);
  assert.equal(r.before,PATCHED_THEME);assert.deepEqual(r.picture,[1280,1024]);assert.deepEqual(r.saved,['Sunset',true]);assert.deepEqual(r.reread,['Sunset',['9:3'],'3']);
  assert.match(r.qml,/^\/\/ SonicRetroARCH menu look:/);assert.match(r.qml,/property color lookMain: "#5a1f6e"/);assert.ok(r.qml.includes(CARD.block.join('\n'))&&r.qml.includes(CARD.key),'the control card is missing');assert.doesNotMatch(r.qml,/CONTROL-CARD/);
  assert.equal(r.colors,'My own look · changed');assert.equal(r.asks,'sun','own picture without a picture');assert.equal(r.write2[0],'Menu look saved');assert.match(r.qml2,/lookHigh: "#00ff00"/);assert.equal(r.before2,PATCHED_THEME,'the kept menu file was replaced by our own');
  assert.deepEqual(r.mine.slice(0,2),[1280,1024]);assert.ok(r.mine[2]>150&&r.mine[3]<30,'not the user\'s picture');assert.deepEqual(r.reread2,['My own look','own','#00ff00']);
  assert.match(r.qml3,/lookPicture: "assets\/local_sonic_bg\.png"\n    property real lookLeft: 0\.335\n    property bool lookPictureLeft: true/);
  assert.deepEqual(r.off,['Default look · changed',false]);assert.deepEqual(r.write4,['Menu look saved','The default menu look is back.']);assert.deepEqual(r.back,[],'the stick is not as it was');assert.equal(r.end,'Default look');
});
test('menu look: every theme pack has its own background, shows in the preview and is written; Sonic needs the kit\'s picture',async()=>{
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;const out={sonic:document.querySelector('.look-pack[data-pack="Sonic"]').disabled,seen:[],bad:[]};
    await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await reread();const c=$('lookCanvas'),pictures=new Set();
    for(const b of document.querySelectorAll('.look-pack')){const n=b.dataset.pack,was=c.dataset.drawn;b.click();await until(()=>c.dataset.drawn!==was);out.seen.push(n);if(state()!==n+' · changed')out.bad.push(n+': '+state());
      const d=c.getContext('2d').getImageData(0,0,1280,890).data;let h=0;const colors=new Set();for(let i=0;i<d.length;i+=2596){h=(h*31+d[i]+d[i+1]*7+d[i+2]*13)|0;colors.add(d[i]+','+d[i+1]+','+d[i+2])}pictures.add(h);if(n!=='Sonic'&&colors.size<20)out.bad.push(n+' is flat')}
    out.pictures=pictures.size;const packs=['Shadow','Chaos Emerald','Speedway'];out.wrote=[];for(const n of packs){pack(n);await write();await reread();out.wrote.push(state())}return out`);
  assert.ok(r.sonic,'Sonic was offered without the kit\'s picture');assert.deepEqual(r.bad,[]);assert.equal(r.seen.length,32);assert.equal(r.pictures,32,'two packs look the same');
  for(const n of ['Sonic','Shadow','Super','Metal','Knuckles','Tails','Amy','Eggman','Rouge','Chaos Emerald','Green Hill','Jungle','Factory','City','Casino','Logarithmic','Schwarzschild','Mandelbrot','Geometric','Buckyball','Neon night','Classic SEGA'])assert.ok(r.seen.includes(n),n);assert.deepEqual(r.wrote,['Shadow','Chaos Emerald','Speedway']);
});
test('menu look: the preview shows a game\'s control picture when the highlighted game is clicked, the one the stick has or will get, and hides it on a click',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas');await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await theme(${JSON.stringify(KIT_THEME)});
    await mk(drive,'ROMs/nes/media/Bravo/panel.png',await pic(1280,1024,'#00ff00'));await reread();choose('goodfb');$('lookBox').open=true;pack('Midnight');$('order-arcade').click();await wait(200);
    const click=async(i,ms)=>{const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:b.left+b.width*(.18+i*.32),clientY:b.top+b.height*.2}));await wait(ms)},card=()=>c.dataset.card,mid=()=>[...c.getContext('2d').getImageData(640,512,1,1).data.slice(0,3)],look=async f=>{await until(f);await wait(50)};
    await click(0,0);await look(()=>card());out.arcade=[card(),$('lookCardBtn').getAttribute('aria-pressed')];const seen=c.toDataURL();
    await click(0,200);out.hidden=card();btn('lookCardBtn');await look(()=>card());out.same=c.toDataURL()===seen;btn('lookCardBtn');await look(()=>!card());
    $('order-nes').click();await wait(200);await click(1,400);out.early=card();await click(1,0);await look(()=>card());out.stick=mid();pack('Sunset');await look(()=>!card());out.afterPack=card();
    $('arcadePanels').checked=false;await click(2,300);out.unknown=card();await click(2,0);await look(()=>/no control picture/.test($('toast').textContent));out.toast=$('toast').textContent;$('arcadePanels').checked=true;await click(2,0);await look(()=>card());out.plain=card();out.dirty=ARRANGE_dirty();return out;function ARRANGE_dirty(){return $('writeSummary').textContent}`);
  assert.equal(r.early,'','it came for a game that was only highlighted');assert.deepEqual(r.arcade,['1','true']);assert.equal(r.hidden,'');assert.ok(r.same,'the button and the click show another picture');
  assert.deepEqual(r.stick,[0,255,0],'not the picture on the stick');assert.equal(r.afterPack,'');assert.equal(r.unknown,'');assert.match(r.toast,/^Charlie gets no control picture/);assert.equal(r.plain,'1','a NES game shows the plain picture it will get');assert.doesNotMatch(r.dirty,/control picture/,'looking changed what is written');
});
// Skraper's files: pictures named after the game and a .dat with the descriptions, on the USB or in another folder.
const DAT=(...g)=>`<?xml version="1.0"?><!DOCTYPE datafile PUBLIC "x" "http://www.logiqx.com/Dats/datafile.dtd"><datafile><header><author>Skraper</author></header>${g.map(([n,f,d])=>`<game name="${n}"><description>${d}</description><year>1991</year><manufacturer>Sega &amp; Co</manufacturer><rom name="${f}" size="1"/></game>`).join('')}</datafile>`;
test('menu look: the side panel shows the game, and Skraper\'s pictures and texts are found, previewed and written',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){if(this.canvas.width===c.width&&!this.canvas.isConnected)texts.push(String(t));return fill.call(this,t,...a)};
    await theme(${JSON.stringify(KIT_THEME)});await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await mk(drive,'cabinet-kit/kit.txt','202612191-x');
    await mk(drive,'ROMs/nes/metadata.pegasus.txt',nes+'\\n\\n# SonicRetroARCH console start\\n\\ngame: Bravo\\nfile: Bravo.nes\\ndeveloper: Menu Maker\\nrelease: 1988\\ndescription: From the menu list.\\n\\n# SonicRetroARCH console end\\n');
    await mk(drive,'ROMs/nes/media/Bravo/boxFront.png',await pic(300,200,'#ff00ff'));await mk(drive,'ROMs/nes/media/images/Alpha.png',await pic(1000,800,'#00ff00'));await mk(drive,'ROMs/nes/media/images/Charlie.png','not a picture');
    await mk(drive,'ROMs/nes/NES.dat',${JSON.stringify(DAT(['A','Alpha.nes','Fast "hog" ü\\\\. '+'word '.repeat(300)],['C','Charlie.nes','Just text.']))});await reread();$('lookBox').open=true;
    const drawn=async f=>{const was=c.dataset.drawn;texts.length=0;await f();await until(()=>c.dataset.drawn!==was);await wait(150);return texts.slice()},side=()=>$('lookSide'),px=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data.slice(0,3)],ready=()=>!$('sideUsbBtn').disabled&&!/^"Make pictures"|^Looking/.test($('sideStatus').textContent);
    const click=i=>{const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:b.left+b.width*(.44+i*.21),clientY:b.top+b.height*.2}))};
    out.start=[side().disabled,$('sideTools').classList.contains('hidden')];await drawn(()=>pack('Midnight'));out.off=state();
    out.on=await drawn(()=>side().click());out.state=[state(),$('sideTools').classList.contains('hidden')];out.kept=(await drawn(()=>pack('Shadow')),side().checked);
    await drawn(()=>back('kit'));out.kit=[side().checked,side().disabled,!$('sideKit').classList.contains('hidden')];await drawn(()=>pack('Midnight'));out.again=side().checked;
    out.bravo=await drawn(()=>click(1));out.bravoPic=px(230,240);
    await drawn(()=>click(0));$('sideUsbBtn').click();await until(ready);await wait(300);out.found=$('sideStatus').textContent;out.summary=$('writeSummary').textContent;out.alphaPic=px(230,240);texts.length=0;await drawn(()=>pack('Midnight'));out.alpha=texts.slice();
    $('sideClearBtn').click();out.cleared=!/side panel info/.test($('writeSummary').textContent);$('sideUsbBtn').click();await until(ready);
    [...document.querySelectorAll('#orderPages .slot')].find(s=>s.textContent.includes('Alpha')).querySelector('.slot-fav').click();const mineBefore=await (await file('ROMs/nes/media/Bravo/boxFront.png')).size;
    out.result=await write();out.pic=await pixel(await file('ROMs/nes/media/Alpha/boxFront.png'));out.mine=mineBefore===(await file('ROMs/nes/media/Bravo/boxFront.png')).size;out.theme=await (await file(at+'theme.qml')).text();out.info=await (await file(at+'sra-info.qml')).text();
    const all=await snapshot();out.fav=Object.entries(all).filter(([k])=>k.endsWith('sra-favorites.metadata.pegasus.txt')).map(([,v])=>v)[0];
    await reread();out.reread=[state(),side().checked,$('sideStatus').textContent];out.after=await drawn(()=>pack('Midnight'));
    // Another folder: EmulationStation's names, and a logo for a game without one.
    const other=await (await navigator.storage.getDirectory()).getDirectoryHandle('SKRAPE',{create:true});await mk(other,'nes/media/images/Bravo-image.png',await pic(50,50,'#0000ff'));await mk(other,'nes/media/wheels/Bravo.png',await pic(80,60,'#ffff00'));await mk(other,'snes/media/images/Charlie.png',await pic(9,9,'#000'));
    await mk(other,'nes/gamelist.xml','<gameList><game><path>./Bravo.nes</path><name>B</name><desc>Eight bits.</desc><developer>Dev</developer><releasedate>19900101T000000</releasedate></game></gameList>');
    const real=window.showDirectoryPicker;window.showDirectoryPicker=async o=>o.id==='sonicretroarch-skraper'?other:real(o);$('sideFolderBtn').click();await until(()=>/^Found/.test($('sideStatus').textContent));out.other=$('sideStatus').textContent;window.showDirectoryPicker=real;
    out.second=await write();out.info2=await (await file(at+'sra-info.qml')).text();return out`);
  const list=t=>JSON.parse(JSON.parse(/property string list: (".*")/.exec(t)[1]));
  assert.deepEqual(r.start,[true,true]);assert.equal(r.off,'Midnight · changed');assert.deepEqual(r.state,['Midnight · changed',false]);assert.equal(r.on.filter(t=>t==='Alpha').length,2,'the title is not in the panel');assert.ok(r.kept);assert.deepEqual(r.kit,[false,true,true]);assert.ok(r.again);
  assert.ok(r.bravo.includes('Menu Maker · 1988')&&r.bravo.includes('From the menu list.'),r.bravo.join('|'));assert.deepEqual(r.bravoPic,[255,0,255]);
  assert.equal(r.found,'Found 2 games. Saved when you write to the USB. 1 picture could not be read.');assert.match(r.summary,/side panel info for 2 games/);assert.deepEqual(r.alphaPic,[0,255,0]);assert.ok(r.alpha.includes('Sega & Co · 1991')&&r.alpha.some(t=>t.startsWith('Fast "hog"'))&&r.alpha.some(t=>t.endsWith(' …')),r.alpha.join('|'));assert.ok(r.cleared);
  assert.match(r.result[1],/Side panel: 2 games from Skraper saved\./);assert.deepEqual(r.pic,[480,384,0,255,0]);assert.ok(r.mine);assert.match(r.theme,/property bool lookSide: true\n/);assert.match(r.theme,/property real lookLeft: 0\.335\n/);
  assert.deepEqual(Object.keys(list(r.info)),['nes/alpha.nes','nes/charlie.nes']);assert.ok(list(r.info)['nes/alpha.nes'][1].startsWith('Fast "hog" ü\\\\.')||list(r.info)['nes/alpha.nes'][1].startsWith('Fast "hog" ü\\.'));assert.ok(list(r.info)['nes/alpha.nes'][1].length<=601);
  assert.match(r.fav,/assets\.boxFront: \.\.\/nes\/media\/Alpha\/boxFront\.png/);assert.deepEqual(r.reread,['Midnight',true,'2 games have texts from Skraper on this stick.']);assert.ok(r.after.includes('Sega & Co · 1991'));
  assert.equal(r.other,'Found 1 game and 1 logo. Saved when you write to the USB.');assert.match(r.second[1],/1 boxFront\.png picture you added yourself was kept\./);assert.deepEqual(list(r.info2)['nes/bravo.nes'],['Dev · 1990','Eight bits.']);assert.equal(Object.keys(list(r.info2)).length,3);
});
test('menu look: with games; a kit copied again; a stick that refuses; and not for Team Encoder\'s menu',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},stop=answer([]);await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await theme(${JSON.stringify(KIT_THEME)});await reread();
    choose('goodfb');pack('Emerald');out.both=await write();let s=await snapshot();out.qml=s[at+'theme.qml'];out.before=s[at+'theme-before-look.txt'];out.game='ROMs/fbneo/goodfb.zip' in s;
    $('clearBtn').click();choose('neogame');out.later=await write();out.same=(await snapshot())[at+'theme.qml']===out.qml;
    $('clearBtn').click();await theme('// kit 2\\n'+${JSON.stringify(KIT_THEME)});await reread();out.again=state();pack('Midnight');await write();out.before2=(await snapshot())[at+'theme-before-look.txt'];
    const real=FileSystemFileHandle.prototype.createWritable,was=(await snapshot())[at+'theme.qml'];FileSystemFileHandle.prototype.createWritable=function(...a){return this.name==='theme.qml'?Promise.reject(new TypeError('Name is not allowed.')):real.apply(this,a)};
    pack('Neon grid');out.refused=await write();out.kept=(await snapshot())[at+'theme.qml']===was;out.waits=state();
    FileSystemFileHandle.prototype.createWritable=function(...a){return this.name==='sra-background.jpg'?Promise.reject(new Error('disk full')):real.apply(this,a)};out.full=await write();out.kept2=(await snapshot())[at+'theme.qml']===was;
    FileSystemFileHandle.prototype.createWritable=real;await write();out.last=state();await drive.getDirectoryHandle('pegasus-frontend').then(d=>d.removeEntry('themes',{recursive:true}));await reread();out.gone=$('lookBox').classList.contains('hidden');stop();return out`);
  assert.equal(r.both[0],'Games added',r.both[1]);assert.match(r.both[1],/Menu look saved\./);assert.ok(r.game);assert.equal(r.before,PATCHED_THEME,'the kept file is the menu as the games part left it');
  assert.equal(r.later[0],'Games added');assert.doesNotMatch(r.later[1],/menu theme|Menu look/);assert.ok(r.same,'adding games changed the look');
  assert.equal(r.again,'Default look');assert.equal(r.before2,`// kit 2\n${KIT_THEME}`,'the newer kit\'s menu file was not kept');
  assert.deepEqual(r.refused,['Menu saved, with problems','Chrome would not write the menu look to this stick, so the menu was left as it is.']);assert.ok(r.kept);assert.equal(r.waits,'Neon grid · changed','the choice was lost');
  assert.deepEqual(r.full,['The menu look could not be written','disk full']);assert.ok(r.kept2);assert.equal(r.last,'Neon grid');assert.ok(r.gone);
  await usb();assert.ok(await run(`${mkfiles}${ARRANGE_HELPERS}await reread();return $('lookBox').classList.contains('hidden')`),'offered for Team Encoder\'s menu');
});
// Things the user chose, or has to be told, that went missing without a word.
test('while the manager writes, the USB button at the top is off too',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}await theme(${JSON.stringify(KIT_THEME)});await reread();pack('Midnight');
    const real=FileSystemFileHandle.prototype.createWritable,pick=window.showDirectoryPicker,b=$('driveBtn');let asked=0;FileSystemFileHandle.prototype.createWritable=async function(...a){await wait(300);return real.apply(this,a)};window.showDirectoryPicker=async(...a)=>{asked++;return pick(...a)};
    $('writeBtn').click();b.click();await wait(200);const during=!!b.closest('[inert]');b.click();await wait(50);const out=[during,asked];await until(written);FileSystemFileHandle.prototype.createWritable=real;out.push(result()[0],!!b.closest('[inert]'));b.click();await wait(100);out.push(asked);return out`);
  assert.deepEqual(r,[true,0,'Menu look saved',false,1]);
});
test('arcade: zips with capital letters are recognized, and written with small ones; also when they are on the USB already',async()=>{
  await usb('SonicUpdate.state',{sources:[{id:'t',name:'Test',url:'https://example.invalid',licence:'CC0',version:'1'}],rules:'test',systems:{},arcade:{}});
  const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}const out={},stop=answer([]);await roms.removeEntry('goodfb.zip');await put(roms,'GOODFB.ZIP',await make({'a.bin':'ROM A','b.bin':'ROM B'}));await roms.removeEntry('neogeo.zip');await put(roms,'NeoGeo.Zip',await make({'n1.bin':'BIOS 1'}));await rescan('.arcade-row');
    out.rows=rows().filter(x=>/^(good|neo)/.test(x));await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await mk(drive,'ROMs/fbneo/ROBOTRON.ZIP','on the stick');await reread();choose('goodfb');out.slots=slots();out.result=await write();out.files=Object.keys(await snapshot()).filter(k=>/^ROMs\\/fbneo\\/(goodfb|robotron|media.*panel)/i.test(k)).sort();out.meta=(await snapshot())['ROMs/fbneo/metadata.pegasus.txt'];stop();return out`);
  assert.deepEqual(r.rows,['goodfb | FinalBurn Neo ✓ · MAME 2010 ✓','neogame | FinalBurn Neo ✓'].map(x=>r.rows.find(y=>y.split(' | ')[0]===x.split(' | ')[0])));assert.equal(r.rows.length,2);
  assert.deepEqual(r.slots.map(s=>s.replace(' *','')).sort(),['Good Game','Robotron FB'],'the title of a game on the USB');
  assert.equal(r.result[0],'Games added');assert.deepEqual(r.files,['ROMs/fbneo/ROBOTRON.ZIP','ROMs/fbneo/goodfb.zip','ROMs/fbneo/media/ROBOTRON/panel.png','ROMs/fbneo/media/goodfb/panel.png']);assert.match(r.meta,/file: goodfb\.zip/);
});
// A font file of this computer for the font test: the tests bring none.
const SOME_FONT=['C:/Windows/Fonts/arial.ttf','/System/Library/Fonts/Supplemental/Arial.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'].find(f=>existsSync(f));
const BAND_HELPERS=`const c=$('lookCanvas'),blade=f=>document.querySelector('.band-face[data-folder="'+f+'"]'),row=f=>{const p=$('bandPop');if(!p.matches(':popover-open')||blade(f).getAttribute('aria-expanded')!=='true')blade(f).click();return p},choice=(f,v)=>{const s=row(f).querySelector('select');s.value=v;s.dispatchEvent(new Event('change',{bubbles:true}))},set=(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))},color=(f,v)=>set(row(f).querySelector('[type=color]'),v);
  const drawn=()=>wait(450),toStick=async()=>{const w=await write();return {w,q:(await snapshot())[at+'theme.qml']}},look=q=>JSON.parse(/^\\/\\/ look: (.*)$/m.exec(q)[1]),rowsIn=q=>JSON.parse(/property var bandRows: \\((.*)\\)$/m.exec(q)[1]),lines=(q,r)=>q.split('\\n').filter(x=>r.test(x)).map(x=>x.trim());
  const give=async(id,b,name)=>{const t=new DataTransfer();t.items.add(new File([b],name,{type:b.type}));$(id).files=t.files;$(id).dispatchEvent(new Event('change'));await wait(500)},bandFiles=async()=>Object.keys(await snapshot()).filter(k=>/\\/sra-(system|font)-/.test(k)).map(k=>k.split('/').pop()).sort();
  const dot=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data.slice(0,3)],many=(...k)=>{const d=c.getContext('2d').getImageData(0,0,478,96).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]===k[0]&&d[i+1]===k[1]&&d[i+2]===k[2])n++;return n},icon=(f,v)=>{const s=row(f).querySelector('[data-kind=icon]');s.value=v;s.dispatchEvent(new Event('change',{bubbles:true}))},face=f=>{const e=blade(f).querySelector('canvas'),d=e.getContext('2d').getImageData(0,0,380,92).data,n={};for(let i=0;i<d.length;i+=4){const k=d[i]+','+d[i+1]+','+d[i+2];n[k]=(n[k]||0)+1}return Object.entries(n).sort((a,b)=>b[1]-a[1]).slice(0,2).map(x=>x[0])};`;
test('menu look: the systems in a band along the top: on in a new look, disabled and enabled, seen, moved along, written, read back, and taken off again',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${BAND_HELPERS}const out={};
    await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(SNES_HEAD)});await mk(drive,'ROMs/gba/metadata.pegasus.txt',nes.replace(/nes/g,'gba').replace('NES','GBA'));for(const n of ['Delta','Echo'])await mk(drive,'ROMs/snes/'+n+'.sfc','rom '+n);await reread();$('lookBox').open=true;
    document.querySelector('#lookTabs [data-part="band"]').click();out.tab=[!document.querySelector('.look-panel[data-part="band"]').classList.contains('hidden'),$('bandBtn').disabled,$('bandNone').classList.contains('hidden')];
packOn('Midnight');await shown();await drawn();out.on=[$('lookSide').checked,$('lookTiles').children[1].textContent,$('lookTilesNote').textContent,$('bandBtn').textContent,$('bandOffHint').checkVisibility(),!!c.dataset.band];
    // Off: the systems are only text, and a name still opens the choice of a background. The panel stays.
    const before=c.dataset.band;$('bandBtn').click();await drawn();const at3=()=>['bandNext','bandIcons','bandFont','bandOffHint'].map(id=>$(id).checkVisibility());out.off=[c.dataset.band,$('lookSide').checked,$('bandBtn').textContent,at3(),document.querySelectorAll('.band-face canvas').length,[...document.querySelectorAll('.band-face')].map(e=>e.innerText.trim()).sort()];
    row('snes');out.pop=['bandPopBack','bandPopColor','bandPopLogo','bandPopText','bandPopIcon'].map(id=>$(id).checkVisibility());sysBack('snes','Rouge');await drawn();out.back=blade('snes').innerText.trim();$('bandPopReset').click();await drawn();out.reset=blade('snes').innerText.trim();$('bandPopDone').click();
    $('bandBtn').click();await drawn();while(c.dataset.band!==before){$('bandNext').click();await wait(900)}out.rows=[...document.querySelectorAll('.band-face')].map(e=>e.dataset.folder).sort();
    const first=c.dataset.band;out.first=first;out.red=dot(8,86);out.drop=[dot(8,92),dot(560,70),dot(560,92)];$('bandNext').click();await until(()=>c.dataset.band!==first);out.moving=dot(8,86);await wait(700);out.second=[c.dataset.band,dot(8,86)];
    const b=c.getBoundingClientRect(),click=(x,y)=>c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:b.left+x*b.width/1280,clientY:b.top+y*b.height/1024}));click(600,30);await wait(900);out.third=[c.dataset.band,dot(8,86)];
    const one=await toStick(),q=one.q;out.write=one.w;out.files=await bandFiles();out.lines=lines(q,/property (int (cols|perPage)|bool (band|lookSide)|string bandFont|color bandInk):/);out.qrows=rowsIn(q);out.look=look(q).band;
    out.logo=await createImageBitmap(await file(at+'assets/sra-system-snes-ffffff.png')).then(b=>[b.width,b.height]);await reread();out.reread=[state(),bandIs(),$('writeBtn').disabled];
    $('bandBtn').click();const two=await toStick();out.gone=[await bandFiles(),lines(two.q,/property (bool band|int perPage):/),look(two.q).band??null];return out`);
  assert.deepEqual(r.tab,[true,true,false],'without a look of ours there is no band');assert.deepEqual(r.off,['',true,'Enable band',[false,false,false,true],0,['NES','SNES']]);assert.deepEqual(r.on.slice(3),['Disable band',false,true],'a new look does not start with the band');
  assert.deepEqual(r.pop,[true,false,false,false,false]);assert.match(r.back,/^SNES\s+Rouge$/);assert.equal(r.reset,'SNES');
  assert.equal(r.on[0],true,'the panel does not come with the band');assert.match(r.on[1],/3 × 3/,'the band changes the grid');assert.match(r.on[2],/\b9 games/);assert.deepEqual(r.rows,['nes','snes'],'a system without games is in the band');
  const far=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));assert.ok(far(r.drop[0],r.red)<12&&far(r.drop[1],r.drop[2])>40,`the open system does not reach lower than the others: ${JSON.stringify([r.red,r.drop])}`);
  assert.notDeepEqual(r.second[1],r.red,'the band has the color of the first system');assert.notDeepEqual(r.moving,r.second[1],'the band did not slide');assert.notEqual(r.second[0],r.first);assert.deepEqual(r.third,[r.first,r.red],'a click on the band does not open that system');
  assert.equal(r.write[0],'Menu look saved',r.write[1]);assert.deepEqual(r.look,{on:true});assert.ok(r.files.includes('sra-system-snes-ffffff.png')&&r.files.includes('sra-system-sra-star-ffffff.png'));assert.ok(!r.files.some(f=>/font/.test(f)));
  assert.deepEqual(r.lines,['property bool lookSide: true','property int cols: 3','property int perPage: 9','property bool band: true','property color bandInk: "#ffffff"','property string bandFont: "slant"']);
  assert.deepEqual(r.qrows.snes,['SNES','#7d5bd0',r.qrows.snes[2],'assets/sra-system-snes-ffffff.png',false,'assets/sra-system-pad-snes-ffffff.png',false]);for(const [,,,f,,i] of Object.values(r.qrows))for(const x of [f,i])assert.ok(!x||r.files.includes(x.slice(7)),`${x} is not on the stick`);assert.equal(r.qrows.arcade[5],'assets/sra-system-pad-arcade-ffffff.png');assert.deepEqual(['favorites','homebrew','menu-','','sonic'].map(k=>[r.qrows[k][3],r.qrows[k][5].slice(18,-11)]),[['','sra-star'],['','sra-beer'],['','sra-game'],['','sra-game'],['','pad-arcade']]);assert.ok(r.logo[0]>200&&r.logo[1]<=128);
  assert.deepEqual(r.reread,['Midnight',true,true]);assert.deepEqual(r.gone,[[],['property int perPage: 9','property bool band: false'],{on:false}]);
});
test('menu look: the background takes the color of the system only when that is chosen, in the preview and on the stick, and a system that comes later gets its own',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${BAND_HELPERS}const out={},ground=()=>dot(1262,860);
    await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(SNES_HEAD)});await mk(drive,'ROMs/snes/Delta.sfc','rom');await reread();$('lookBox').open=true;out.none=$('lookGlow').disabled;
    const at2=async f=>{$('order-'+f).click();await drawn();await wait(200);return ground()},seen=async()=>[await at2('nes'),await at2('snes')];
    pack('Lava');await shown();await drawn();out.plain=await seen();$('bandBtn').click();await drawn();out.band=await seen();
    $('lookGlow').click();await drawn();out.glow=await seen();$('bandTint').click();await drawn();out.untinted=await seen();$('bandTint').click();$('bandBtn').click();await drawn();out.noBand=await seen();
    const files=async()=>Object.keys(await snapshot()).filter(k=>k.startsWith(at+'assets/sra-look-')).map(k=>k.slice((at+'assets/').length)).sort(),map=q=>JSON.parse(/property var glowBacks: \\((.*)\\)/.exec(q)[1]);
    const one=await toStick();out.one=[one.w[0],map(one.q),await files(),look(one.q).more];const px=async f=>{const b=await createImageBitmap(await file(at+f)),k=document.createElement('canvas');k.width=b.width;k.height=b.height;const x=k.getContext('2d');x.drawImage(b,0,0);return [...x.getImageData(1262,860,1,1).data.slice(0,3)]};
    out.stick=[await px(out.one[1].nes),await px(out.one[1].snes),await px('assets/sra-background.jpg')];await reread();out.reread=[$('lookGlow').checked,$('writeBtn').disabled];
    // Another pack keeps the choice; backgrounds without the highlight, the user's own and the kit's have nothing to color.
    pack('Midnight');out.pack=$('lookGlow').checked;const s=$('lookBack');s.value='gems';s.dispatchEvent(new Event('change'));out.gems=[$('lookGlow').disabled,$('lookGlow').checked,$('glowNote').textContent];$('lookUndo').click();
    await mk(drive,'ROMs/gba/metadata.pegasus.txt',nes.replace(/nes/g,'gba').replace('NES','GBA'));await mk(drive,'ROMs/gba/Echo.gba','rom');await reread();out.later=$('writeBtn').disabled;const two=await toStick();out.two=[Object.keys(map(two.q)).sort(),(await files()).length];
    sysBack('nes','Rouge');const three=await toStick();out.own=[Object.keys(map(three.q)).sort(),(await files()).includes('sra-look-rouge.jpg'),(await files()).length];
    $('lookGlow').click();const four=await toStick();out.gone=[map(four.q),await files(),look(four.q).more.glow??null];return out`),far=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
  assert.equal(r.none,true);assert.ok(far(r.plain[0],r.plain[1])<4,'the background is not the same for all systems');assert.deepEqual(r.band,r.plain,'the band colors the background without being asked');
  assert.ok(far(r.glow[0],r.glow[1])>25&&far(r.glow[1],r.plain[1])>25,`the background does not take the color of the system: ${JSON.stringify([r.plain,r.glow])}`);assert.deepEqual([r.untinted,r.noBand],[r.glow,r.glow],'it needs the band');
  assert.equal(r.one[0],'Menu look saved');assert.deepEqual(Object.keys(r.one[1]).sort(),['nes','snes']);assert.deepEqual(r.one[2],Object.values(r.one[1]).map(f=>f.slice(7)).sort());assert.ok(r.one[2].every(f=>/^sra-look-glow-[0-9a-f]{6}\.jpg$/.test(f)));assert.equal(r.one[3].glow,true);
  assert.ok(far(r.stick[0],r.glow[0])<14&&far(r.stick[1],r.glow[1])<14&&far(r.stick[2],r.plain[0])<14,`the stick has other colors than the preview: ${JSON.stringify([r.stick,r.glow,r.plain])}`);assert.deepEqual(r.reread,[true,true]);
  assert.equal(r.pack,true);assert.deepEqual(r.gems.slice(0,2),[true,false]);assert.match(r.gems[2],/keeps its colors/);assert.equal(r.later,false,'a system that came later is not noticed');assert.deepEqual(r.two,[['gba','nes','snes'],3]);assert.deepEqual(r.own,[['gba','snes'],true,3]);assert.deepEqual(r.gone,[{},['sra-look-rouge.jpg'],null]);
});
test('menu look: a click on a system in the list opens its popout with color, logo, text and icon, and shows that system',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${BAND_HELPERS}const out={},P=$('bandPop'),open=()=>[P.matches(':popover-open'),blade('nes').getAttribute('aria-expanded'),blade('snes').getAttribute('aria-expanded')];
    await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(SNES_HEAD)});for(const n of ['Delta','Echo'])await mk(drive,'ROMs/snes/'+n+'.sfc','rom '+n);for(const [f,n] of [['homebrew','My Homebrew'],['oddity','Oddity'],['atarilynx','Lynx']]){await mk(drive,'ROMs/'+f+'/metadata.pegasus.txt',nes.replace(/nes/g,f).replace(/collection: .*/,'collection: '+n));await mk(drive,'ROMs/'+f+'/One.fds','rom '+f)}await reread();$('lookBox').open=true;document.querySelector('#lookTabs [data-part="band"]').click();pack('Midnight');await shown();$('bandBtn').click();await drawn();
    out.start=open();out.plain=$('bandList').querySelectorAll('input,select').length;const other=c.dataset.band==='nes'?'snes':'nes',first=c.dataset.band;out.other=other;blade(first).click();await wait(100);out.first=[...open(),c.dataset.band===first];blade(other).click();await wait(900);out.next=[...open(),c.dataset.band===other,$('bandPopName').textContent];
    const box=P.getBoundingClientRect(),b=blade(other).getBoundingClientRect();out.place=[box.left>=0&&box.right<=innerWidth,box.top>=b.bottom||box.bottom<=b.top];out.none=$('bandPopReset').disabled;
    out.icons={};for(const f of ['homebrew','oddity','nes']){row(f);const look1=()=>$('bandPop').querySelector('canvas').toDataURL();await wait(500);const a=look1();icon(f,'none');await wait(500);out.icons[f]=[$('bandPopLogo').selectedOptions[0].textContent,look1()!==a];icon(f,'');await wait(200)}const all=(await toStick()).q,have=await bandFiles();out.found=['homebrew','oddity','atarilynx'].map(f=>{const x=rowsIn(all)[f];return [x[3],x[5],[x[3],x[5]].every(p=>!p||have.includes(p.slice(7)))]});
    const shot=()=>$('bandPop').querySelector('canvas').toDataURL();row('nes');choice('nes','name');await wait(500);const texted=shot();choice('nes','none');await wait(500);const bare=shot();out.bare=[bare!==texted,$('bandPopLogo').selectedOptions[0].textContent,rowsIn((await toStick()).q).nes.slice(3)];icon('nes','none');await wait(500);out.blank=shot()!==bare;icon('nes','');choice('nes','');await wait(200);
    row('nes');out.empty=[$('bandPopText').value,$('bandPopText').placeholder];const before=face('nes').length;set($('bandPopText'),'  My "old" $& \\u2028 box\\n</b> with far too many letters ');$('bandPopText').dispatchEvent(new Event('change',{bubbles:true}));await drawn();out.text=$('bandPopText').value;
    const one=(await toStick()).q;out.rows=[rowsIn(one).nes[0],look(one).band.own];await reread();await drawn();row('nes');out.again=$('bandPopText').value;out.lineCount=one.split('\\n').length;
    set($('bandPopText'),'NES');out.same=[$('bandPopReset').disabled];set($('bandPopText'),'Box');choice('nes','name');color('nes','#0a5a3b');await drawn();out.reset=[$('bandPopReset').disabled];$('bandPopReset').click();await drawn();out.after=[$('bandPopReset').disabled,$('bandPopText').value,$('bandPopLogo').value,$('bandPopColor').value,P.matches(':popover-open')];
    const two=(await toStick()).q;out.plainAgain=[rowsIn(two).nes[0],look(two).band,two.split('\\n').length];row('nes');$('bandPopDone').click();out.done=open();row('nes');$('bandBtn').click();out.off=P.matches(':popover-open');return out`);
  assert.deepEqual(r.start,[false,'false','false']);assert.equal(r.plain,0,'the list has more than the blades');const is=f=>[true,String(f==='nes'),String(f==='snes')];
  assert.deepEqual(r.first,[...is(r.other==='nes'?'snes':'nes'),true]);assert.deepEqual(r.next.slice(0,4),[...is(r.other),true],'the preview does not show the system that was clicked');assert.match(r.next[4],/^(NES|SNES)$/);assert.deepEqual(r.place,[true,true]);assert.equal(r.none,true);
  assert.deepEqual(r.icons,{homebrew:['Text only (default)',true],oddity:['Text only (default)',true],nes:['Default logo',true]},'with and without the default icon look the same');
  assert.deepEqual(r.found,[['','assets/sra-system-sra-beer-ffffff.png',true],['','assets/sra-system-sra-game-ffffff.png',true],['assets/sra-system-atarilynx-ffffff.png','assets/sra-system-pad-atarilynx-ffffff.png',true]]);
  assert.deepEqual(r.bare,[true,'No logo',['',false,'assets/sra-system-pad-nes-ffffff.png',true]]);assert.equal(r.blank,true,'no icon is seen without the logo');
  assert.deepEqual(r.empty,['','NES']);assert.equal(r.text,'My "old" $& box</b> with far t');assert.deepEqual(r.rows,[r.text,{nes:{text:r.text}}]);assert.equal(r.again,r.text);assert.deepEqual(r.same,[true],'the usual name counts as a change');
  assert.deepEqual(r.reset,[false]);assert.deepEqual(r.after,[true,'','','#a3262f',true]);assert.deepEqual(r.plainAgain,['NES',{on:true},r.lineCount]);assert.deepEqual(r.done,[false,'false','false']);assert.equal(r.off,false);
});
test('menu look: one system gets a background picture of the user, with the band and without it, and only systems with games are listed',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${BAND_HELPERS}const out={},green=()=>{const [r,g,b]=dot(20,860);return g>150&&r<30&&b<30},mine=async()=>Object.keys(await snapshot()).filter(k=>/\\/sra-look-/.test(k)).map(k=>k.split('/').pop()).sort(),looks=q=>JSON.parse(/property var systemLooks: \\((.*)\\)$/m.exec(q)[1]),see=async f=>{$('order-'+f).click();await drawn();return green()};
    await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(SNES_HEAD)});await mk(drive,'ROMs/snes/Delta.sfc','rom');await mk(drive,'ROMs/gba/metadata.pegasus.txt',nes.replace(/nes/g,'gba').replace('NES','GBA'));await reread();$('lookBox').open=true;document.querySelector('#lookTabs [data-part="band"]').click();pack('Midnight');await shown();$('bandBtn').click();await drawn();
    out.blades=[...document.querySelectorAll('.band-face')].map(e=>e.dataset.folder).sort();
    row('nes');await drawn();out.start=[green(),$('bandPopBack').value,$('bandPopReset').disabled];$('bandPop').querySelector('[data-back]').click();await give('backFile',new Blob(['x'],{type:'image/png'}),'x.png');out.bad=[$('bandPopBack').value,$('toast').textContent];
    await give('backFile',await pic(400,300,'#00ff00'),'green.png');await drawn();out.now=[green(),$('bandPopBack').value,$('bandPopBack').selectedOptions[0].textContent,$('bandPopReset').disabled,$('lookOwnNote').textContent];out.snes=await see('snes');out.nes=await see('nes');
    const one=await toStick();out.w=one.w;out.files=await mine();out.row=looks(one.q).nes;out.size=await createImageBitmap(await file(at+'assets/'+out.files[0])).then(b=>[b.width,b.height]);await reread();await drawn();out.again=[state(),await see('nes'),$('writeBtn').disabled];
    const real=FileSystemFileHandle.prototype.createWritable,wrote=[];FileSystemFileHandle.prototype.createWritable=function(...a){wrote.push(this.name);return real.apply(this,a)};$('bandPopDone').click();$('bandBtn').click();row('snes');out.plain=[$('bandPop').querySelector('canvas').checkVisibility(),$('bandPopLogo').checkVisibility(),$('bandPopBack').checkVisibility()];$('bandPop').querySelector('[data-back]').click();await give('backFile',await pic(200,400,'#00ff00'),'b.png');out.names=[ownBack('nes'),ownBack('snes')];await drawn();out.both=await see('snes');await toStick();FileSystemFileHandle.prototype.createWritable=real;out.files2=await mine();out.wrote=wrote.filter(n=>/^sra-look-/.test(n));
    await see('nes');const s=$('bandPopBack');row('nes');s.value='Rouge';s.dispatchEvent(new Event('change',{bubbles:true}));await drawn();out.pack=[green(),ownBack('nes')];await toStick();out.files3=await mine();row('nes');$('bandPopReset').click();await drawn();out.reset=[s.value,$('bandPopReset').disabled];const two=(await toStick()).q;out.last=[await mine(),Object.keys(looks(two))];
    await (await (await (await (await drive.getDirectoryHandle('pegasus-frontend')).getDirectoryHandle('themes')).getDirectoryHandle('oneup')).getDirectoryHandle('assets')).removeEntry(out.last[0][0]);return out`);
  assert.deepEqual(r.blades,['nes','snes'],'a system without games is listed');assert.deepEqual(r.plain,[false,false,true],'without the band only the background can be chosen');assert.deepEqual(r.names,['My own picture','My own picture']);assert.deepEqual(r.start,[false,'',true]);assert.equal(r.bad[0],'');assert.match(r.bad[1],/could not be read/);
  const own=r.now[1];assert.match(own,/^own-[0-9a-f]{8}$/);assert.deepEqual(r.now,[true,own,'My own picture',false,'This menu has its own look: your own picture. Change it under Systems.']);assert.deepEqual([r.snes,r.nes],[false,true]);
  assert.equal(r.w[0],'Menu look saved',r.w[1]);assert.deepEqual(r.files,[`sra-look-${own}.jpg`]);assert.deepEqual(r.size,[1280,1024]);assert.equal(r.row[0],r.row.length===9&&r.row[0]);assert.equal(r.row[5],`assets/sra-look-${own}.jpg`);assert.deepEqual(r.again,['Midnight',true,true]);
  assert.equal(r.both,true);assert.ok(r.files2.length<=2&&r.files2.includes(r.files[0]));assert.ok(!r.wrote.includes(r.files[0]),'the same picture was written again');assert.deepEqual(r.pack,[false,'Rouge']);assert.ok(r.files3.includes('sra-look-rouge.jpg'));assert.deepEqual(r.reset,['',true]);assert.equal(r.last[0].length,1);assert.deepEqual(r.last[1],['snes']);
});
test('menu look: the band takes the user\'s logos, icons, colors and font, keeps them on the stick, and drops what is not used',async()=>{
  const font=SOME_FONT?readFileSync(SOME_FONT).toString('base64'):'';
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${BAND_HELPERS}const out={};await theme(${JSON.stringify(PATCHED_THEME)});await reread();$('lookBox').open=true;pack('Midnight');await shown();$('bandBtn').click();await drawn();
    const values=k=>[...row('nes').querySelectorAll('[data-kind='+k+'] option')].map(o=>o.value).filter(v=>!['','name','none','own'].includes(v));out.logos=values('logo');out.pads=values('icon');out.face=face('nes');choice('nes','megadrive');await drawn();const other=(await toStick()).q;out.other=[look(other).band.own,rowsIn(other).nes[3],(await bandFiles()).includes('sra-system-megadrive-ffffff.png')];
    choice('nes','name');await drawn();out.name=rowsIn((await toStick()).q).nes[3];choice('nes','');color('nes','#0a5a3a');set($('bandInk'),'#ffee88');$('bandTint').click();await drawn();out.color=face('nes');out.edge=dot(500,1024-133+2);
    const pickFor=f=>row(f).querySelector('[data-pick]').click();pickFor('nes');await give('bandFile',new Blob(['no picture'],{type:'image/png'}),'x.png');out.bad=row('nes').querySelector('select').value;
    await give('bandFile',await pic(300,300,'#ff0000'),'icon.png');await drawn();out.icon=[row('nes').querySelector('select').value,many(255,0,0)];const sign=(await toStick()).q;out.sign=rowsIn(sign).nes;
    await give('bandFile',new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="400" height="80"><rect x="20" y="20" width="300" height="40" fill="#0f0"/></svg>'],{type:'image/svg+xml'}),'logo.svg');await drawn();out.logo=many(0,255,0);
    icon('nes','pad-gb');const gb=rowsIn((await toStick()).q).nes[5];icon('nes','none');await drawn();out.pad=[gb,rowsIn((await toStick()).q).nes[5],many(0,255,0)];row('nes').querySelector('[data-pick=icon]').click();await give('bandFile',await pic(300,200,'#0000ff'),'pad.png');await drawn();out.mine=[row('nes').querySelector('[data-kind=icon]').value,row('nes').querySelector('select').value,many(0,0,255),many(0,255,0),rowsIn((await toStick()).q).nes[5]];
    $('bandIcons').click();await drawn();const off=await toStick();out.off=[many(0,0,255),Object.values(rowsIn(off.q)).filter(x=>x[5]).length,look(off.q).band.icons,(await bandFiles()).filter(f=>/pad-/.test(f)).length,(await bandFiles()).includes(out.mine[4].slice(7)),row('nes').querySelector('[data-kind=icon]').disabled];$('bandIcons').click();await drawn();out.back=many(0,0,255);icon('nes','');await drawn();
    await give('bandFontFile',new Blob(['wOF2 not for the cabinet']),'x.woff2');out.badFont=[$('bandFont').value,$('toast').textContent];const f=${JSON.stringify(font)};if(f){await give('bandFontFile',new Blob([Uint8Array.from(atob(f),c=>c.charCodeAt(0))]),'My <b>Font.ttf');out.font=[$('bandFont').value,$('bandFont').querySelector('[value=own]').textContent]}
    const all=await toStick();out.write=all.w;out.files=await bandFiles();out.q=lines(all.q,/bandFont:|bandInk:/);out.nes=rowsIn(all.q).nes;const size=await createImageBitmap(await file(at+out.nes[3])).then(b=>b.width/b.height);out.size=size;
    await reread();await drawn();out.again=[state(),many(0,255,0),row('nes').querySelector('select').value];const real=FileSystemFileHandle.prototype.createWritable,wrote=[];FileSystemFileHandle.prototype.createWritable=function(...a){wrote.push(this.name);return real.apply(this,a)};
    color('nes','#0a5a3b');await toStick();FileSystemFileHandle.prototype.createWritable=real;out.wrote=wrote.filter(n=>/^sra-(system|font)/.test(n));out.files2=await bandFiles();
    $('bandClear').click();$('lookUndo').click();await drawn();out.undo=row('nes').querySelector('[type=color]').value;$('bandClear').click();out.clear=look((await toStick()).q).band;out.files3=await bandFiles();
    pack('Sunset');out.kept=bandIs();$('lookKit').click();await write();out.end=await bandFiles();
    await theme(other.replace(/^\\/\\/ look: .*$/m,'// look: '+JSON.stringify({main:'#12306b',high:'#5fd8ff',bar:'#0d1f45',back:'stars',band:{on:true,own:{'../x':{color:'#ffffff'},nes:{color:'red',logo:'own-zz'},snes:{logo:'constructor',icon:'pad-x360',text:7},gba:{logo:'x360',icon:'../x'}},ink:'x',font:'own',file:'../a.ttf',name:5}})));await reread();color('nes','#010203');out.damaged=look((await toStick()).q).band;return out`);
  // Only systems the cabinet can play, up to the Dreamcast; each logo has its file, and no file is left over.
  assert.deepEqual([...r.logos,'nes'].sort(),readdirSync('app/systems').map(f=>f.replace('.png','')).filter(f=>!/^(sra|pad)-/.test(f)).sort());assert.deepEqual([...r.pads].sort(),readdirSync('app/systems').filter(f=>/^(pad|sra)-/.test(f)).map(f=>f.replace('.png','')).sort());assert.ok(r.logos.includes('dreamcast')&&!r.logos.some(l=>/^(n64|x360|ps2|psp|gc|wii|switch|saturn|windows)$/.test(l)));
  assert.deepEqual(r.face,['163,38,47','255,255,255'],'the button shows the color with the white logo');assert.deepEqual(r.other,[{nes:{logo:'megadrive'}},'assets/sra-system-megadrive-ffffff.png',true]);assert.equal(r.name,'');
  assert.deepEqual(r.color,['10,90,58','255,238,136']);assert.deepEqual(r.edge,[95,216,255],'the theme\'s highlight does not come back');assert.equal(r.bad,'','a damaged picture was taken');
  assert.equal(r.icon[0],'own');assert.ok(r.icon[1]>3000&&r.icon[1]<4200,`a sign of ${r.icon[1]} dots`);assert.match(r.sign[3],/^assets\/sra-system-own-[0-9a-f]{8}i\.png$/);assert.equal(r.sign[4],true,'a square picture is a sign with the name beside it');
  assert.ok(r.logo>9000,`a logo of ${r.logo} dots`);assert.equal(r.pad[0],'assets/sra-system-pad-gb-ffee88.png');assert.equal(r.pad[1],'');assert.ok(r.pad[2]>r.logo,'without an icon the logo gets its room');
  assert.deepEqual(r.mine.slice(0,2),['own','own'],'the icon took the place of the logo');assert.ok(r.mine[2]>3500&&r.mine[3]>9000,`${r.mine}`);assert.match(r.mine[4],/^assets\/sra-system-own-[0-9a-f]{8}\.png$/);
  assert.deepEqual(r.off,[0,0,false,0,true,true],'icons off: none is shown or written, and the picture of the user stays');assert.equal(r.back,r.mine[2]);assert.ok(Math.abs(r.size-7.5)<.3,'the empty edge was not cut off');assert.equal(r.badFont[0],'slant');assert.match(r.badFont[1],/TTF or OTF/);
  if(SOME_FONT){assert.deepEqual(r.font,['own','My own: My bFont']);const f=/^property string bandFont: "assets\/(sra-font-[0-9a-f]{8}\.ttf)"$/.exec(r.q[1]);assert.ok(f,r.q[1]);assert.ok(r.files.includes(f[1]))}
  assert.equal(r.write[0],'Menu look saved',r.write[1]);assert.equal(r.q[0],'property color bandInk: "#ffee88"');assert.match(r.nes[3],/^assets\/sra-system-own-[0-9a-f]{8}\.png$/);assert.equal(r.nes[2],'');assert.ok(r.files.includes(r.nes[3].slice(7)));assert.equal(r.files.filter(f=>/own-/.test(f)).length,1,'the icon that was not kept is on the stick');
  assert.deepEqual(r.again,['Midnight',r.logo,'own']);assert.deepEqual(r.wrote,[],'files that are there already were written again');assert.deepEqual(r.files2,r.files);
  assert.equal(r.undo,'#0a5a3b');assert.deepEqual(r.clear,{on:true});assert.ok(!r.files3.some(f=>/own-|font|ffee88/.test(f)));assert.equal(r.kept,true,'another pack keeps the band');assert.deepEqual(r.end,[]);assert.deepEqual(r.damaged,{on:true,own:{nes:{color:'#010203'}}});
});
// Pictures made here: the page asks libretro for screenshots and boxes; the test answers. have: what each kind has. listed: the names it says it
// has, when they are others (the page asks for them once). asked: the pictures asked for.
const PICS=`const shape=async(w,h,c)=>{const e=document.createElement('canvas');e.width=w;e.height=h;const x=e.getContext('2d');x.fillStyle=c;x.fillRect(0,0,w,h);return new Promise(r=>e.toBlob(r))};window.have={snaps:{},boxes:{}};window.listed={};window.asked=[];
  web['/picture-names/']=u=>new Response(JSON.stringify(listed[u.split('/')[2]]||Object.keys(have[u.split('/')[2]])));web['/pictures/']=(u,o)=>{const [,,kind,repo,n]=u.split('/'),name=decodeURIComponent(n).replace(/\\.png$/,''),b=have[kind][name];asked.push(kind+' '+repo+' '+name);return typeof b==='function'?b(o):b?new Response(b,{headers:{'content-type':'image/png'}}):new Response('',{status:404})};
  window.pics=async()=>{$('sidePicsBtn').click();await until(()=>$('sidePicsBtn').textContent==='Make pictures'&&!$('sidePicsBtn').disabled);return $('sideStatus').textContent};
  window.dots=async(f,...at)=>{const b=await createImageBitmap(f),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);return [[b.width,b.height],...at.map(([l,t])=>[...x.getImageData(l,t,1,1).data])]};`;
const PIC_START=`await theme(${JSON.stringify(KIT_THEME)});await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await mk(drive,'cabinet-kit/kit.txt','202612191-x');`;
test('menu look: pictures are made from a screenshot, the box and the logo for games without one; what is there stays',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${PICS}const out={};${PIC_START}for(const n of ['Delta (Europe)','Echo'])await mk(drive,'ROMs/nes/'+n+'.nes','rom '+n);
    await mk(drive,'ROMs/nes/media/Bravo/boxFront.png',await pic(300,200,'#ff00ff'));await mk(drive,'ROMs/nes/NES.dat',${JSON.stringify(DAT(['C','Charlie.nes','Skraper says.']))});await reread();$('lookBox').open=true;pack('Midnight');await wait(200);if(!$('lookSide').checked)$('lookSide').click();await wait(100);
    const snap=await shape(256,224,'#0000ff'),box=await shape(500,700,'#00ff00');have.snaps={Alpha:snap,Bravo:snap,Charlie:snap,'Delta (USA)':snap,'Delta (USA) (Beta)':snap};have.boxes={Alpha:box,'Delta (USA)':()=>new Response('Alpha.png')};listed.snaps=[...Object.keys(have.snaps),'Echo'];
    out.button=$('sidePicsBtn').textContent;out.said=await pics();out.asked=[...asked];out.summary=$('writeSummary').textContent;$('sideUsbBtn').click();await until(()=>/^Found/.test($('sideStatus').textContent));
    out.again=(asked.length=0,await pics());out.askedAgain=[...asked];out.result=(await write())[1];
    const f=n=>file('ROMs/nes/media/'+n+'/boxFront.png');out.alpha=await dots(await f('Alpha'),[300,60],[90,300],[2,2],[455,340]);out.charlie=await dots(await f('Charlie'),[240,60],[4,200],[90,390]);out.delta=await dots(await f('Delta (Europe)'),[300,60],[90,300]);out.mine=await pixel(await f('Bravo'));
    out.none=await f('Echo').then(()=>1,()=>0);out.info=await (await file(at+'sra-info.qml')).text();await reread();out.last=(asked.length=0,have.snaps={},await pics());out.lastAsked=asked.length;
    have.snaps={Echo:snap};await pics();out.only=(await write())[1];out.done=await pics();return out`);
  assert.equal(r.button,'Make pictures');assert.equal(r.said,'Made 3 pictures. Saved when you write to the USB. Nothing found online for 1 game: Echo.');assert.match(r.summary,/side panel info for 3 games/);
  assert.ok(!r.asked.some(a=>/Bravo|Beta/.test(a)),r.asked.join(' | '));assert.ok(r.asked.includes('snaps Nintendo_-_Nintendo_Entertainment_System Delta (USA)'),'another region was not used');assert.ok(!r.asked.some(a=>a==='boxes Nintendo_-_Nintendo_Entertainment_System Charlie'),'a box that is not in the list was asked for');
  assert.deepEqual(r.askedAgain,['snaps Nintendo_-_Nintendo_Entertainment_System Echo']);assert.match(r.again,/^Nothing found online for 1 game: Echo\.$/);assert.match(r.result,/Side panel: 1 game from Skraper saved\. Side panel: 3 pictures made here saved\./);
  assert.deepEqual(r.alpha[0],[480,400]);assert.deepEqual(r.alpha[1],[0,0,255,255],'the screenshot');assert.ok(r.alpha[2][1]>200&&r.alpha[2][2]<60,`the box: ${r.alpha[2]}`);assert.equal(r.alpha[3][3],0,'the corner is not clear');assert.ok(r.alpha[4][0]>200&&r.alpha[4][2]<60,`the logo: ${r.alpha[4]}`);
  assert.deepEqual(r.charlie.slice(1).map(p=>p[3]===255),[true,false,false],'without a box the screenshot is in the middle');assert.ok(r.delta[2][1]>200,'a link to another box was not followed');assert.deepEqual(r.mine,[300,200,255,0,255],'the user\'s own picture was changed');assert.equal(r.none,0);
  const list=JSON.parse(JSON.parse(/property string list: (".*")/.exec(r.info)[1]));assert.deepEqual(Object.keys(list),['nes/charlie.nes'],'a picture without a text was put in the list of texts');
  assert.equal(r.lastAsked,1);assert.match(r.last,/^Nothing found online for 1 game: Echo\.$/);assert.match(r.only,/Side panel: 1 picture made here saved\./);assert.doesNotMatch(r.only,/Skraper/);assert.equal(r.done,'Every game in your menus has a picture already.');
});
test('menu look: making pictures can be stopped, ends without internet or when the site asks for a break, and a write takes what is ready',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${PICS}const out={};${PIC_START}for(let i=10;i<40;i++)await mk(drive,'ROMs/nes/Game '+i+'.nes','rom '+i);await reread();$('lookBox').open=true;pack('Midnight');await wait(200);if(!$('lookSide').checked)$('lookSide').click();await wait(100);
    const snap=await shape(256,224,'#0000ff'),all=f=>{have.snaps=Object.fromEntries(['Alpha','Bravo','Charlie',...Array.from({length:30},(_,i)=>'Game '+(i+10))].map(n=>[n,f]));asked.length=0};all(snap);listed.snaps=Object.keys(have.snaps);
    all(()=>new Response('',{status:502}));out.down=[await pics(),asked.length];all(()=>new Response('',{status:429}));out.pause=[await pics(),asked.length];
    let n=0;all(o=>++n<=6?new Response(snap):new Promise((_,no)=>o.signal.addEventListener('abort',()=>no(o.signal.reason))));$('sidePicsBtn').click();await until(()=>n>9);out.running=[$('sidePicsBtn').textContent,$('sideUsbBtn').disabled,/^Making pictures: \\d+ of 33…$/.test($('sideStatus').textContent)];$('sidePicsBtn').click();await until(()=>$('sidePicsBtn').textContent==='Make pictures');out.stopped=$('sideStatus').textContent;
    n=0;$('sidePicsBtn').click();await until(()=>n>9);const stop=answer([true,true,true]);out.result=(await write())[1];stop();out.after=[$('sidePicsBtn').textContent,$('writeBtn').disabled];let files=0;for(const [k] of Object.entries(await snapshot()))if(/ROMs\\/nes\\/media\\/.*boxFront\\.png$/.test(k))files++;out.files=files;
    let once=false;all(()=>{if(!once){once=true;return new Response('',{status:502})}return new Response(snap)});out.missed=await pics();return out`);
  assert.match(r.down[0],/^The site with the pictures could not be reached\./);assert.ok(r.down[1]<=10,`asked ${r.down[1]} times without internet`);assert.match(r.pause[0],/asks for a break/);assert.ok(r.pause[1]<=4);
  assert.deepEqual(r.running,['Stop',true,true]);assert.equal(r.stopped,'Stopped. Made 6 pictures. Saved when you write to the USB.');assert.match(r.result,/Side panel: 12 pictures made here saved\./);assert.deepEqual(r.after,['Make pictures',true]);assert.equal(r.files,12);
  assert.match(r.missed,/^1 game could not be looked up\. Click again to try once more\. Made 20 pictures\./);
});
test('menu look: the shapes of pictures made here: upright and flat for arcade, wide boxes, handhelds',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${PICS}const out={};${PIC_START}
    const span=async(f,green)=>{const b=await createImageBitmap(f),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let l=c.width,t=c.height,r=0,e=0;for(let i=0;i<d.length;i+=4){const [R,G,B]=[d[i],d[i+1],d[i+2]];if(d[i+3]>250&&(green?G>90&&G>R+60&&G>B+60:B>240&&R<20&&G<20)){const p=i/4%c.width,q=Math.floor(i/4/c.width);l=Math.min(l,p);r=Math.max(r,p);t=Math.min(t,q);e=Math.max(e,q)}}return [l,t,r-l+1,e-t+1]};
    // name: [folder, extension, screenshot, box]; the box is measured when there is one.
    const all={tv:['nes','nes',[256,224]],atari:['atari2600','a26',[160,210]],gba:['gba','gba',[240,160]],upright:['fbneo','zip',[224,288]],wide:['fbneo','zip',[864,224]],tall:['nes','nes',[256,224],[500,700]],flat:['snes','sfc',[256,224],[700,500]],flyer:['fbneo','zip',[224,288],[500,700]],poster:['fbneo','zip',[224,288],[1400,500]],alone:['snes','sfc',null,[700,500]]};
    for(const [f,e] of [['atari2600','a26'],['gba','gba'],['fbneo','zip'],['snes','sfc']])await mk(drive,'ROMs/'+f+'/metadata.pegasus.txt','collection: '+f+'\\nextensions: '+e+'\\n');
    for(const [n,[f,e,s,b]] of Object.entries(all)){await mk(drive,'ROMs/'+f+'/'+n+'.'+e,'rom '+n);if(s)have.snaps[n]=await shape(...s,'#0000ff');if(b)have.boxes[n]=await shape(...b,'#00ff00')}
    await reread();$('lookBox').open=true;pack('Midnight');await wait(200);if(!$('lookSide').checked)$('lookSide').click();await wait(100);out.said=await pics();const stop=answer([true,true,true]);await write();stop();
    out.size={};for(const [n,[f,,,b]] of Object.entries(all))out.size[n]=await span(await file('ROMs/'+f+'/media/'+n+'/boxFront.png'),!!b);return out`);
  assert.match(r.said,/^Made 10 pictures\./);for(const k in r.size)r[k]=r.size[k];delete r.size;delete r.said;
  const ratio=k=>r[k][2]/r[k][3],near=(a,b)=>Math.abs(a-b)<.04;assert.ok(near(ratio('tv'),4/3)&&near(ratio('atari'),4/3),JSON.stringify(r));assert.ok(near(ratio('gba'),1.5));assert.ok(near(ratio('upright'),3/4));assert.ok(Math.abs(ratio('wide')-864/224)<.12);
  for(const [k,[l,t,w,h]] of Object.entries(r))assert.ok(l>=2&&t>=2&&l+w<=478&&t+h<=398,`${k} is cut off: ${r[k]}`);
  for(const k of ['tall','flat','flyer','poster'])assert.ok(r[k][0]+r[k][2]<=250,`${k} leaves no room for the logo: ${r[k]}`);assert.ok(ratio('tall')<1&&ratio('flat')>1);
});
test('menu look: a logo from Skraper stays when missing logos are looked up',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;pack('Midnight');$('lookSide').click();
    const other=await (await navigator.storage.getDirectory()).getDirectoryHandle('SKRLOGO',{create:true});await mk(other,'nes/media/wheels/Bravo.png',await pic(80,60,'#ffff00'));const real=window.showDirectoryPicker;window.showDirectoryPicker=async o=>o.id==='sonicretroarch-skraper'?other:real(o);$('sideFolderBtn').click();await until(()=>/^Found/.test($('sideStatus').textContent));
    const blue=await pic(400,300,'#0000ff');web['/thumbs/']=()=>new Response(blue);const color=async n=>(await pixel(await (await realFetch(slot(n).querySelector('.slot-logo.mine img').src)).blob())).slice(2);
    $('toast').textContent='';$('orderLogosBtn').click();await until(()=>$('toast').textContent&&!$('orderLogosBtn').disabled);await wait(100);return [$('toast').textContent,await color('Bravo'),await color('Charlie')]`);
  assert.match(r[0],/^1 logo added/);assert.deepEqual(r[1],[255,255,0],'the logo from Skraper was replaced');assert.deepEqual(r[2],[0,0,255]);
});
test('online: a game that unpacks to another file type keeps its star, its logo and its own labels',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`${mkfiles}${ARRANGE_HELPERS}localStorage.removeItem('sonicretroarch.archiveIds');web['/data/console-button-usage.json']=()=>new Response(JSON.stringify(${JSON.stringify(CONSOLE_DATA)}));
    const z=await make({'Hop Hero (USA).smc':'SNES HOP HERO ONLINE'});for(const [p,b] of Object.entries({...${JSON.stringify(BASEKIT)},'ROMs/snes/metadata.pegasus.txt':${JSON.stringify(SNES_HEAD)}}))await mk(drive,p,b);
    web['archive.org/metadata/custom-snes']=()=>new Response(JSON.stringify({metadata:{title:'Custom SNES'},files:[{name:'Hop Hero (USA).zip',size:String(z.size)}]}));web['cors.archive.org/cors/custom-snes/']=()=>new Response(z,{headers:{'content-length':String(z.size)}});
    $('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden'));await wait(200);$('addArchiveBtn').click();$('archiveSys').value='snes';$('archiveSys').dispatchEvent(new Event('change'));$('archiveIdInput').value='custom-snes';$('archiveLoadBtn').click();await until(()=>document.querySelector('.console-row'));
    document.querySelector('.console-row input').click();await wait(100);const name=slots()[0].replace(' *',''),out={name,key:document.querySelector('#orderPages .slot[data-key]').dataset.key};
    slot(name).querySelector('.slot-fav').click();slot(name).querySelector('.slot-logo').click();await until(()=>document.querySelector('#logoResults button'));document.querySelector('#logoResults button').click();await wait(150);
    slot(name).querySelector('.slot-ctl').click();await until(()=>!$('ctlOverlay').classList.contains('hidden'));await wait(200);type('ctlBlue','My label');$('ctlSaveBtn').click();await wait(100);
    const stop=answer([]);out.result=await write();stop();const s=await snapshot();out.files=Object.keys(s).filter(k=>/Hop Hero/.test(k)).sort();out.fav=Object.entries(s).find(([k])=>k.endsWith('sra-favorites.metadata.pegasus.txt'))?.[1]||'';out.own=Object.entries(s).find(([k])=>k.endsWith('controls.json'))?.[1]||'';
    await reread();out.starred=!!document.querySelector('.slot-fav[aria-pressed="true"]');return out`);
  assert.match(r.key,/\.sfc$/);assert.ok(r.files.includes('ROMs/snes/Hop Hero (USA).smc'),r.files.join('|'));assert.match(r.fav,/x-favorite: snes\/Hop Hero \(USA\)\.smc/);assert.ok(r.starred);
  assert.match(r.own,/"snes\/hop hero \(usa\)\.smc"/);assert.match(r.own,/My label/);assert.ok(r.files.includes('ROMs/snes/media/Hop Hero (USA)/logo.png'));assert.equal(r.result[0],'Games added',r.result[1]);
});
test('too little space on the stick: restoring saves says so, and Write asks first',async()=>{
  await usb('');const r=await run(`${mkfiles}${ARRANGE_HELPERS}const out={},P='Android/data/com.retroarch/files/saves/Snes9x/',f=new File([await make({[P+'G.srm']:'save'})],'b.zip');web['/drives']=()=>new Response(JSON.stringify([{root:'X:',label:'USB',free:10,total:1000,fs:'FAT32'}]));
    for(const [p,b] of Object.entries({'cabinet-kit/kit.txt':'202612191-x','ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)}}))await mk(drive,p,b);$('usbBtn').click();await until(()=>/10 B/.test($('usbFree').textContent));await wait(200);
    const real=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){if(this.id!=='basePicker')return real.call(this);const d=new DataTransfer();d.items.add(f);this.files=d.files;this.dispatchEvent(new Event('change'))};
    let stop=answer([true]);$('restoreSavesBtn').click();await until(()=>/could not be restored/.test($('progressTitle').textContent));await wait(100);out.seen=[!$('progressOverlay').classList.contains('hidden'),$('progressText').textContent];$('completeDoneBtn').click();stop();HTMLInputElement.prototype.click=real;out.closed=$('progressOverlay').classList.contains('hidden');
    const g=await fresh('BIG');await mk(g,'nes/Big.nes','MORE THAN TEN BYTES');await addFolder(g);await tab('nes');$('selectAllBtn').click();await wait(100);const before=JSON.stringify(await snapshot());
    stop=answer([]);$('writeBtn').click();await wait(400);await until(()=>!document.body.dataset.writing);stop();out.asked=[titles,texts];out.same=JSON.stringify(await snapshot())===before;out.on=[!$('writeBtn').disabled,!$('step3').inert,!!document.querySelector('.console-row input:checked')];
    stop=answer([true]);out.result=await write();stop();out.big=(await snapshot())['ROMs/nes/Big.nes'];return out`);
  assert.deepEqual(r.seen,[true,'There is not enough free space on the stick. Nothing was changed.']);assert.ok(r.closed);
  assert.deepEqual(r.asked[0],['Not enough space on the USB']);assert.match(r.asked[1][0],/19 B.*10 B/);assert.ok(r.same,'something was written before the answer');assert.deepEqual(r.on,[true,true,true]);assert.equal(r.result[0],'Games added');assert.equal(r.big,'MORE THAN TEN BYTES');
});
test('menu look: side panel info of a game that is gone does not wait forever',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}await theme(${JSON.stringify(KIT_THEME)});for(const n of ['Alpha','Bravo'])await mk(drive,'ROMs/nes/media/images/'+n+'.png',await pic(100,80,'#00ff00'));await reread();$('lookBox').open=true;pack('Midnight');$('lookSide').click();$('sideUsbBtn').click();await until(()=>/^Found/.test($('sideStatus').textContent));
    const d=await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('nes');await d.removeEntry('Alpha.nes');const out={result:await write()};out.summary=$('writeSummary').textContent;out.off=$('writeBtn').disabled;return out`);
  assert.match(r.result[1],/Side panel: 1 game from Skraper saved\. 1 game is no longer on the stick, so its info was left out\./);assert.doesNotMatch(r.summary,/side panel/);assert.ok(r.off);
});
test('menu look: with the kit\'s look back, the control pictures still show',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},stop=answer([]),kit=${JSON.stringify(KIT_THEME)},qml=async()=>(await snapshot())[at+'theme.qml'];await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await theme(kit);await reread();$('arcadePanels').checked=false;
    pack('Midnight');await write();$('lookKit').click();await wait(50);out.plain=(await write(),await qml()===kit);$('arcadePanels').checked=true;
    pack('Midnight');await write();choose('goodfb');await write();$('clearBtn').click();await wait(50);$('lookKit').click();await wait(50);out.result=await write();out.card=await qml();out.kept=(await snapshot())[at+'theme.qml.original']===kit;await reread();out.state=state();stop();return out`);
  assert.ok(r.plain,'a stick without control pictures gets the kit\'s file back exactly');assert.match(r.card,/cardShown/);assert.doesNotMatch(r.card,/\/\/ look: /);assert.ok(r.kept);assert.match(r.result[1],/The default menu look is back/);
});
test('Genesis: saving the emulator choices keeps what is not written yet in step 4',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`${mkfiles}${ARRANGE_HELPERS}for(const [p,b] of Object.entries({...${JSON.stringify(BASEKIT)},'cabinet-kit/cores/picodrive_libretro_android.so':'core','ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)},'ROMs/megadrive/metadata.pegasus.txt':${JSON.stringify(MD_HEAD)},
      'ROMs/nes/A.nes':'A','ROMs/nes/B.nes':'B','ROMs/megadrive/Hog.md':'H','ROMs/megadrive/Fox.md':'F'}))await mk(drive,p,b);
    $('usbBtn').click();await until(()=>document.querySelector('#order-nes'));await wait(200);const open=async f=>{$('order-'+f).click();await wait(50)},star=t=>slot(t).querySelector('.slot-fav').click(),sys=()=>[...document.querySelectorAll('#sysList li')].map(l=>l.dataset.folder),out={};
    await open('nes');star('A');let stop=answer([]);await write();await open('nes');star('B');drag('B','A');out.nes=slots();await open('megadrive');star('Hog');drag(slots()[1],slots()[0]);out.md=slots();{const l=[...document.querySelectorAll('#orderTabs .tab[draggable=true]')],i=l.findIndex(x=>x.dataset.folder==='megadrive');sysDrag('megadrive',l[i-1].dataset.folder)}out.sys=sys();const fav=async()=>Object.entries(await snapshot()).find(([k])=>k.endsWith('sra-favorites.metadata.pegasus.txt'))[1];out.fav=await fav();
    const s=document.querySelector('.genesis-row[data-file="Hog.md"] select');s.value='pico';s.dispatchEvent(new Event('change'));$('genesisSaveBtn').click();await until(()=>/Genesis choices saved/.test($('toast').textContent));await wait(100);
    await open('nes');out.nes2=slots();await open('megadrive');out.md2=slots();out.sys2=sys();out.fav2=await fav();await open('favorites');out.list=slots();out.result=await write();stop();out.fav3=await fav();await reread();await open('nes');out.nes3=slots();await open('megadrive');out.md3=slots();return out`);
  assert.deepEqual(r.nes2,r.nes);assert.deepEqual(r.md2,r.md);assert.deepEqual(r.sys2,r.sys);assert.deepEqual(r.list,['A','B','Hog']);assert.equal(r.fav2,r.fav,'favorites that were not written yet are not saved here');
  assert.match(r.result[1],/Favorites saved: 3 games/);assert.match(r.fav3,/launch: .*megadrive\/Hog\.md .*picodrive/);assert.deepEqual(r.nes3,r.nes);assert.deepEqual(r.md3,r.md);
});
test('remove: console games go with their pictures, entries and star; saves, other games and what waits in step 4 stay',async()=>{
  const GEN='\n# SonicRetroARCH Genesis start: x\n\ngame: Hog\nfile: Hog.md\nlaunch: am start\n  -e LIBRETRO pico.so\n\n# SonicRetroARCH Genesis end\n';
  await usb('SonicUpdate.state',RATED);const r=await run(`${mkfiles}${ARRANGE_HELPERS}const out={},SAVE='Android/data/com.retroarch/files/saves/Nestopia/A.srm',home=await fresh('HOME');
    for(const [p,b] of Object.entries({...${JSON.stringify(BASEKIT)},'ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)}+'\\ngame: Own entry\\nfile: Own.nes\\n','ROMs/megadrive/metadata.pegasus.txt':${JSON.stringify(MD_LF)}+${JSON.stringify(GEN)},[SAVE]:'my save','ROMs/nes/A.nes':'AAAA','ROMs/nes/._A.nes':'mac','ROMs/nes/B.nes':'B','ROMs/nes/C.nes':'C','ROMs/nes/Own.nes':'O',
      'ROMs/nes/media/A/logo.png':'LOGO','ROMs/nes/media/A/mine.jpg':'x','ROMs/nes/media/B/logo.png':'LOGO B','ROMs/megadrive/Hog.md':'H','ROMs/megadrive/Hog.gen':'G','ROMs/megadrive/media/Hog/logo.png':'HOG'}))await mk(drive,p,b);
    $('usbBtn').click();await until(()=>document.querySelector('#order-nes'));await wait(200);const open=async f=>{$('order-'+f).click();await wait(50)},b=$('orderRemoveBtn'),mark=async t=>{pick(t);b.click();await wait(100)},star=t=>slot(t).querySelector('.slot-fav').click();
    await open('nes');out.none=b.disabled;star('A');star('B');drag('C','A');let stop=answer([]);await write();stop();out.fixed=/Own/.test($('orderFixed').textContent);
    // Marked, unmarked, and marked again with the Delete key.
    await open('nes');await mark('A');out.marked=[b.textContent,slot('A').classList.contains('leaving'),$('writeSummary').textContent,$('orderDirty').classList.contains('hidden')];b.click();await wait(100);out.kept=[b.textContent,$('writeBtn').disabled];
    slot('A').dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}));await wait(100);
    // What still waits: an order and a logo for another game, and a logo for the one that goes.
    drag('B','C');for(const n of ['A','C']){slot(n).querySelector('.slot-logo').click();await until(()=>document.querySelector('#logoResults button'));document.querySelector('#logoResults button').click();await wait(100)}
    await open('favorites');pick('B');out.fav=[b.disabled,b.title];await open('nes');
    const before=await snapshot();stop=answer([false]);$('writeBtn').click();await wait(400);await until(()=>!document.body.dataset.writing);stop();out.ask=[titles[0],texts[0]];out.same=JSON.stringify(await snapshot())===JSON.stringify(before);out.still=[slots(),slot('A').classList.contains('leaving'),document.querySelectorAll('.slot-logo.mine').length,$('writeBtn').disabled];
    await open('megadrive');document.querySelector('.slot[data-key="hog.md"]').click();b.click();await wait(100);await open('nes');stop=answer([true]);out.result=await write();stop();const after=await snapshot();
    out.gone=Object.keys(before).filter(k=>!(k in after)).sort();out.new=Object.keys(after).filter(k=>!(k in before)).sort();out.nes=after['ROMs/nes/metadata.pegasus.txt'];out.md=after['ROMs/megadrive/metadata.pegasus.txt'];out.save=after[SAVE];out.favs=Object.entries(after).find(([k])=>k.endsWith('sra-favorites.metadata.pegasus.txt'))[1];await open('nes');out.after=slots();out.clean=$('writeBtn').disabled;return out`);
  assert.ok(r.none);assert.ok(r.fixed);assert.equal(r.marked[0],'Keep on USB');assert.ok(r.marked[1]);assert.match(r.marked[2],/^Remove: 1 game from the USBfrees 4 B$/);assert.equal(r.marked[3],false);assert.deepEqual(r.kept,['Remove from USB',true]);
  assert.deepEqual(r.fav,[true,'Open the game\'s own system to remove it. The star takes it out of Favorites']);assert.equal(r.ask[0],'Delete 1 game from the USB?');assert.match(r.ask[1],/A \(NES\).*cannot be undone.*Saves stay/);
  assert.ok(r.same,'something was written after Cancel');assert.deepEqual(r.still,[['B','C','A'],true,2,false],'Cancel lost what was waiting');
  assert.equal(r.result[0],'Games removed',r.result[1]);assert.match(r.result[1],/^2 games deleted from the USB \(5 B freed\)\. Saves were not touched\./);assert.equal(r.save,'my save');
  assert.deepEqual(r.gone.filter(k=>!/sra-fav/.test(k)),['ROMs/megadrive/Hog.md','ROMs/nes/._A.nes','ROMs/nes/A.nes','ROMs/nes/media/A/','ROMs/nes/media/A/logo.png','ROMs/nes/media/A/mine.jpg','ROMs/nes/media/A/panel.png'],'the pictures of the other Hog stay');
  assert.equal(r.md,MD_LF,'the Genesis list is as it was without the game');assert.ok(r.new.every(k=>k.startsWith('ROMs/nes/media/C/')),r.new.join('|'));assert.doesNotMatch(r.nes,/file: A\.nes/);assert.match(r.nes,/file: B\.nes\nsort-by: 0001/);assert.match(r.nes,/file: C\.nes\nsort-by: 0002/);assert.match(r.nes,/game: Own entry\nfile: Own\.nes/);
  assert.doesNotMatch(r.favs,/A\.nes/);assert.match(r.favs,/B\.nes/);assert.deepEqual(r.after,['B','C']);assert.ok(r.clean);
});
test('remove: an arcade zip that another game needs is only hidden; disk images go when nobody needs them; a picked game cannot be marked',async()=>{
  const chd={...LISTS,fbneo:{...LISTS.fbneo,games:{...LISTS.fbneo.games,diskgame:game('Disk Game',[crc('ROM Z')],{d:[['disk','aa',1]]})}}};
  await usb();const r=await run(`${arcadeSetup(chd)}${MK}${ARRANGE_HELPERS}const out={};await serveKit(await make({...${JSON.stringify(BASEKIT)}}));let stop=answer([]);
    for(const [p,b] of Object.entries({'ROMs/fbneo/diskgame.zip':'z','ROMs/fbneo/diskgame/disk.chd':'chd!','ROMs/mame/other.zip':'o'}))await mk(drive,p,b);await reread();for(const n of ['goodfb','clonefb','neogame'])choose(n);await write();$('clearBtn').click();await wait(50);
    const b=$('orderRemoveBtn'),mark=async t=>{pick(t);b.click();await wait(100)},meta=async()=>(await snapshot())['ROMs/fbneo/metadata.pegasus.txt'];$('order-arcade').click();await wait(50);
    choose('neogame');pick('Neo Game');out.picked=[b.disabled,b.title];$('clearBtn').click();await wait(50);
    await mark('Good Game');await mark('Neo Game');await mark('Disk Game');out.marked=document.querySelectorAll('.slot.leaving').length;choose('neogame');await wait(50);out.unmarked=document.querySelectorAll('.slot.leaving').length;$('clearBtn').click();await wait(50);await mark('Neo Game');stop();
    const before=await snapshot();stop=answer([true]);out.result=await write();out.hand=$('writeRemovable').textContent;const s=await snapshot();out.gone=Object.keys(before).filter(k=>!(k in s)).sort();out.meta=s['ROMs/fbneo/metadata.pegasus.txt'];out.slots=slots();
    // Then the clone goes as well: nobody needs the hidden zip any more.
    await mark(slots()[0]);stop();stop=answer([true]);out.last=await write();out.hand2=$('writeRemovable').textContent;out.zip='ROMs/fbneo/goodfb.zip' in await snapshot();out.meta2=await meta();
    // Without the lists nothing is deleted.
    stop();return out`);
  await usb();Object.assign(r,await run(`${arcadeSetup({...LISTS,mame2003plus:{name:'x',games:{}}})}${MK}${ARRANGE_HELPERS}const out={};await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await mk(drive,'ROMs/mame/other.zip','o');await reread();$('order-arcade').click();await wait(50);pick('other');$('orderRemoveBtn').click();await wait(100);const stop=answer([true]);out.nolist=await write();out.other='ROMs/mame/other.zip' in await snapshot();stop();return out`));
  assert.deepEqual(r.picked,[true,'Picked in step 3: untick it there']);assert.equal(r.marked,3);assert.equal(r.unmarked,2);
  assert.equal(r.result[0],'Games removed');assert.match(r.result[1],/^2 games deleted from the USB/);assert.match(r.result[1],/Hidden from the menu but not deleted, because another game needs its file: Good Game \(for Good Game \(clone\)\)\./);
  assert.deepEqual(r.gone,['ROMs/fbneo/diskgame.zip','ROMs/fbneo/diskgame/','ROMs/fbneo/diskgame/disk.chd','ROMs/fbneo/media/goodfb/','ROMs/fbneo/media/goodfb/panel.png','ROMs/fbneo/media/neogame/','ROMs/fbneo/media/neogame/panel.png','ROMs/fbneo/neogame.zip']);
  assert.match(r.hand,/ROMs\/fbneo\/neogeo\.zip/);assert.match(r.meta,/ignore-files:\n {2}goodfb\.zip\n {2}neogeo\.zip\n/);assert.doesNotMatch(r.meta,/file: (goodfb|neogame|diskgame)\.zip/);assert.match(r.meta,/file: clonefb\.zip/);assert.deepEqual(r.slots,['Good Game (clone)','other']);
  assert.match(r.last[1],/^1 game deleted/);assert.match(r.hand2,/ROMs\/fbneo\/goodfb\.zip/);assert.ok(r.zip);assert.doesNotMatch(r.meta2,/^game:/m);
  assert.equal(r.nolist[0],'Games removed, with problems');assert.match(r.nolist[1],/cannot tell whether other games need these files/);assert.ok(r.other);
});
test('remove: a file that cannot be deleted is named, and the others still go; not offered for Team Encoder\'s menu',async()=>{
  await usb('SonicUpdate.state',RATED);const r=await run(`${mkfiles}${ARRANGE_HELPERS}const out={};for(const [p,b] of Object.entries({...${JSON.stringify(BASEKIT)},'ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)},'ROMs/nes/A.nes':'A','ROMs/nes/B.nes':'B','ROMs/nes/C.nes':'C'}))await mk(drive,p,b);await reread();
    for(const t of ['A','B']){pick(t);$('orderRemoveBtn').click();await wait(100)}const real=FileSystemDirectoryHandle.prototype.removeEntry;FileSystemDirectoryHandle.prototype.removeEntry=function(n,...a){return n==='A.nes'?Promise.reject(new DOMException('In use','NoModificationAllowedError')):real.call(this,n,...a)};
    const stop=answer([true]);out.result=await write();stop();FileSystemDirectoryHandle.prototype.removeEntry=real;out.slots=slots();return out`);
  assert.equal(r.result[0],'Games removed, with problems');assert.match(r.result[1],/^1 game deleted.*A could not be removed: In use/);assert.deepEqual(r.slots,['A','C']);
  await usb();assert.ok(await run(`${ARRANGE_HELPERS}$('usbBtn').click();await until(()=>document.querySelector('#orderPages .slot'));return $('orderRemoveBtn').classList.contains('hidden')`));
});
// The menu's music and sounds: part of the look, in files of their own beside the kit's.
// The page's own sound code, taken out of it: the page is a module, so tests cannot call it.
const SOUND_CODE=`const page=(await (await realFetch('/')).text()).replace(/\\r\\n/g,'\\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b,page.indexOf(a)));
  const S=new Function(part('const KIT_SONG=','const LOOK={root')+part('const TUNES={','const tuneOf=')+';return {TUNES,EFFECTS,SOUND_FX,makeTune,makeEffect,wavBlob,soundClean}')();`;
const SOUND_HELPERS=`${SOUND_CODE}const mp3=new Uint8Array(417*60);for(let i=0;i<60;i++)mp3.set([255,251,144,0],i*417);
  const tone=S.wavBlob(Float32Array.from({length:8000},(_,i)=>Math.sin(i/5)/2),8000),names=()=>[...document.querySelectorAll('#soundList span')].map(s=>s.textContent),tile=s=>names().findIndex(n=>n.includes(s));
  const give=async(id,files)=>{const t=new DataTransfer();for(const [n,b] of files)t.items.add(new File([b],n));$(id).files=t.files;$(id).dispatchEvent(new Event('change'));if(id==='soundFile')await until(()=>!$('soundBox').disabled&&/Added|Not added/.test($('toast').textContent))};
  const set=(id,v)=>{const e=typeof id==='string'?$(id):id;e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))},does=(i,what)=>document.querySelector('[data-song="'+i+'"][data-do="'+what+'"]').click(),effect=k=>document.querySelector('[data-effect="'+k+'"]');
  const assets=async()=>Object.keys(await snapshot()).filter(k=>k.startsWith(at+'assets/')).map(k=>k.slice((at+'assets/').length)).filter(Boolean).sort();
  for(const n of ['menu_bg_music.mp3','navigation.wav','accept.wav','back.wav'])await mk(drive,at+'assets/'+n,'kit '+n);await theme(${JSON.stringify(PATCHED_THEME)});await reread();$('lookBox').open=true;`;
test('menu look: songs, tunes and sounds are chosen, written beside the kit\'s own, kept with another pack, and taken off again',async()=>{
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${SOUND_HELPERS}const out={},start=await snapshot();
    out.off=[$('soundBox').disabled,$('soundKit').classList.contains('hidden')];pack('Sunset');out.on=[$('soundBox').disabled,$('soundMode').value,names()];
    $('soundTune').value='run';$('soundTune').dispatchEvent(new Event('change'));out.tune=[$('soundMode').value,names(),[...$('soundTune').options].some(o=>o.value==='run')];
    $('toast').textContent='';await give('soundFile',[['My song.mp3',new Blob([mp3])],['Beep.wav',tone]]);out.added=[$('toast').textContent,names()];$('toast').textContent='';await give('soundFile',[['Not music.mp3',new Blob(['text'])],['Nor this.ogg',new Blob(['text'])]]);out.bad=[$('toast').textContent,names().length];
    out.free=JSON.stringify(await snapshot())===JSON.stringify(start);does(2,'up');does(0,'down');does(1,'down');does(2,'down');out.order=names();set('soundMode','system');out.systems=[...document.querySelectorAll('#soundSystems select')].map(s=>[s.dataset.system,s.selectedIndex]);
    const nesPick=document.querySelector('[data-system=nes]');set(nesPick,nesPick.options[1].value);set('soundVol','35');set('soundFx','50');set(effect('move'),'blip');set(effect('back'),'none');effect('play').value='own';effect('play').dispatchEvent(new Event('change',{bubbles:true}));out.ask=effect('play').value;out.tops=[$('lookBack').options[0].value,effect('play').options[0].value,[...$('soundTune').options].find(o=>!o.hidden).value];out.kit=/\bkits?\b/i.test($('lookBox').innerText);await give('soundOwn',[['bang.wav',tone]]);await until(()=>effect('play').value==='own');
    out.summary=$('writeSummary').textContent;out.write=await write();const one=await snapshot();out.files=await assets();out.qml=one[at+'theme.qml'];out.kept=out.files.filter(n=>start[at+'assets/'+n]!==undefined&&start[at+'assets/'+n]!==one[at+'assets/'+n]);
    out.mp3=(await file(at+'assets/sra-music-2.mp3')).size;const wav=new DataView(await (await file(at+'assets/sra-music-1.wav')).arrayBuffer());out.wav=[wav.getUint16(22,true),wav.getUint32(24,true),wav.byteLength];
    out.clean=[state(),$('writeBtn').disabled];await reread();out.reread=[state(),names(),$('soundMode').value,$('soundVol').value,document.querySelector('[data-system=nes]').selectedIndex,['move','play','back'].map(k=>effect(k).value)];
    pack('Midnight');out.pack=[state(),names().length,$('soundMode').value];await write();out.files2=await assets();out.qml2=(await snapshot())[at+'theme.qml'];
    does(tile('My song'),'drop');does(tile('Morning'),'drop');set(effect('move'),'kit');$('lookUndo').click();out.undo=[names().length,effect('move').value];does(tile('My song'),'drop');does(tile('Morning'),'drop');set(effect('move'),'kit');$('toast').textContent='';await give('soundFile',[['Later.mp3',new Blob([mp3])]]);await write();out.files3=await assets();
    $('lookKit').click();out.locked=[$('soundBox').disabled];await write();out.end=await assets();out.same=(await snapshot())[at+'theme.qml']===start[at+'theme.qml'];return out`);
  assert.deepEqual(r.off,[true,false]);assert.deepEqual(r.on,[false,'off',['1. Default song']],'a new look is not quiet');assert.deepEqual(r.tune,['order',['1. Default song','2. Morning Run (happy)'],false]);
  assert.equal(r.added[0],'Added 2 songs.');assert.deepEqual(r.added[1],['1. My song','2. Beep','3. Default song','4. Morning Run (happy)'],'my own songs are not on top');assert.deepEqual(r.bad,['Not added, as they could not be read as music: Not music.mp3, Nor this.ogg',4]);assert.ok(r.free,'choosing sounds changed the stick before Write');
  assert.deepEqual(r.order,['1. Default song','2. Beep','3. Morning Run (happy)','4. My song']);assert.deepEqual(r.systems,[['nes',0]]);assert.equal(r.ask,'kit','an own sound without a file');assert.deepEqual(r.tops,['own','own','own'],'my own is not the first choice');assert.equal(r.kit,false,'Menu look still says kit');
  assert.equal(r.summary,'Menu look: Sunsetonly how the menu looks and sounds changes');assert.equal(r.write[0],'Menu look saved',r.write[1]);
  const kit=['accept.wav','back.wav','menu_bg_music.mp3','navigation.wav'],pic='sra-background.jpg';
  assert.deepEqual(r.files,[...kit,pic,'sra-music-1.wav','sra-music-2.mp3','sra-music-tune-run.wav','sra-sound-move.wav','sra-sound-play.wav']);assert.deepEqual(r.kept,[],'a file of the kit was changed');assert.equal(r.mp3,417*60);assert.deepEqual(r.wav,[1,32000,44+32000*2]);
  for(const l of ['string musicMode: "system"','var songs: ["assets/menu_bg_music.mp3","assets/sra-music-1.wav","assets/sra-music-tune-run.wav","assets/sra-music-2.mp3"]','var systemSongs: ({"nes":1})','real musicVolume: 0.35','real soundVolume: 0.5','string moveSound: "assets/sra-sound-move.wav"','string playSound: "assets/sra-sound-play.wav"','string backSound: ""'])assert.ok(r.qml.includes(`    property ${l}\n`),l);
  assert.deepEqual(r.clean,['Sunset',true]);assert.deepEqual(r.reread,['Sunset',r.order,'system','35',1,['blip','own','none']]);
  assert.deepEqual(r.pack,['Midnight · changed',4,'system']);assert.deepEqual(r.files2,r.files);assert.match(r.qml2,/lookMain: "#12306b"/);assert.match(r.qml2,/systemSongs: \(\{"nes":1\}\)/);
  assert.deepEqual(r.undo,[4,'blip']);assert.deepEqual(r.files3,[...kit,pic,'sra-music-1.wav','sra-music-3.mp3','sra-sound-play.wav']);
  assert.deepEqual(r.locked,[true]);assert.deepEqual(r.end,kit);assert.ok(r.same);
});
test('menu look: a new look has no music; a look from before that plays the default song keeps it',async()=>{
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${SOUND_HELPERS}const out={},qml=async()=>(await snapshot())[at+'theme.qml'],mode=q=>/string musicMode: "(\\w+)"/.exec(q)[1],told=q=>JSON.parse(/^\\/\\/ look: (.*)$/m.exec(q)[1]).sound;
    out.kit=$('soundMode').value;pack('Sunset');out.start=[$('soundMode').value,$('soundMode').selectedOptions[0].textContent,$('soundSongs').classList.contains('hidden')];await write();const quiet=await qml();out.quiet=[mode(quiet),told(quiet)];await reread();out.again=[$('soundMode').value,state()];
    for(const q of [quiet.replace('musicMode: "off"','musicMode: "once"'),quiet.replace(/    property string musicMode.*\\n/,'')]){await theme(q);await reread();const one=[$('soundMode').value,state()];pack('Midnight');await write();const now=await qml();(out.old||=[]).push([...one,mode(now),told(now)?.mode])}
    set('soundMode','off');await write();const end=await qml();out.end=[mode(end),told(end)];return out`);
  assert.equal(r.kit,'once');assert.deepEqual(r.start,['off','No music (default)',true]);assert.deepEqual(r.quiet,['off',null]);assert.deepEqual(r.again,['off','Sunset']);
  assert.deepEqual(r.old,[['once','Sunset','once','once'],['once','Sunset','once','once']],'an older look lost its song');assert.deepEqual(r.end,['off',null]);
});
test('menu look: a song that does not fit leaves the menu as it was and can be written again; damaged choices are the kit\'s',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${SOUND_HELPERS}const out={},before=(await snapshot())[at+'theme.qml'],real=FileSystemFileHandle.prototype.createWritable;pack('Emerald');
    set('soundTune','all');out.all=[names().length,$('soundMode').value];while(names().length>1)does(1,'drop');out.one=$('soundMode').value;does(0,'drop');out.none=names();await give('soundFile',[['Big.mp3',new Blob([mp3])]]);out.add=$('soundMode').value;
    FileSystemFileHandle.prototype.createWritable=function(...a){return this.name.startsWith('sra-music')?Promise.reject(new Error('disk full')):real.apply(this,a)};out.full=await write();out.same=(await snapshot())[at+'theme.qml']===before;out.waits=[state(),names()];
    FileSystemFileHandle.prototype.createWritable=real;out.again=await write();out.files=(await assets()).filter(n=>n.startsWith('sra-music'));
    const q=(await snapshot())[at+'theme.qml'];out.look=['x',{mode:'loud',vol:900,songs:[{file:'../../x.mp3'},{file:'sra-music-4.mp3',name:'a\\u2028b'},null],sys:{'a"b':'sra-music-4.mp3'},move:'boom'},{songs:7}].map(sound=>S.soundClean(sound));
    await theme(q.replace('"mode":"loop"','"mode":"??"'));await reread();out.mode=$('soundMode').value;await (await (await drive.getDirectoryHandle('pegasus-frontend')).getDirectoryHandle('themes')).getDirectoryHandle('oneup').then(d=>d.getDirectoryHandle('assets')).then(d=>d.removeEntry(out.files[0]));await reread();out.gone=names();return out`);
  assert.deepEqual(r.all,[7,'shuffle']);assert.equal(r.one,'loop');assert.deepEqual(r.none,['No songs: the menu is quiet.']);assert.equal(r.add,'loop');
  assert.deepEqual(r.full,['The menu look could not be written','disk full']);assert.ok(r.same);assert.deepEqual(r.waits,['Emerald · changed',['1. Big']]);assert.equal(r.again[0],'Menu look saved');assert.equal(r.files.length,1);
  assert.deepEqual(r.look,[null,{mode:'off',vol:100,songs:[{name:'a b',file:'sra-music-4.mp3'}],sys:{},move:'kit',play:'kit',back:'kit',fx:100},null]);assert.equal(r.mode,'off');assert.deepEqual(r.gone,['1. Big (not on this stick)']);
});
test('menu look: the built-in tunes and sounds can be heard, do not clip, and are the same each time',async()=>{
  await usb();const r=await run(`${SOUND_CODE}const {TUNES,EFFECTS,SOUND_FX,makeTune,makeEffect}=S,look=async b=>{const v=new Int16Array((await b.arrayBuffer()).slice(44));let top=0,sum=0,still=0,run=0;for(const x of v){const a=Math.abs(x);top=Math.max(top,a);sum+=x*x;run=a<30?run+1:0;still=Math.max(still,run)}return {top:top/32767,rms:Math.sqrt(sum/v.length)/32767,n:v.length,still}};
    const out={tunes:{},fx:{}};await Promise.all([...Object.keys(TUNES).map(async k=>{const s=TUNES[k];out.tunes[k]={...await look(await makeTune(k)),bars:['a','b'].every(p=>s[p+'m'].split('|').every(m=>m.trim().split(/\\s+/).length===8)&&s[p+'m'].split('|').length===s[p].length||p==='b'&&s.bm.split('|').length%s.b.length===0)}}),...Object.keys(EFFECTS).map(async k=>{out.fx[k]=await look(await makeEffect(k))})]);
    const bytes=async()=>[...new Uint8Array(await (await makeEffect('whoosh')).arrayBuffer())].join();out.same=await bytes()===await bytes();out.names=SOUND_FX.map(([k])=>k).filter(k=>!['kit','none','own'].includes(k)).join()===Object.keys(EFFECTS).join();return out`);
  assert.equal(Object.keys(r.tunes).length,6);for(const [k,t] of Object.entries(r.tunes)){assert.ok(t.top>.4&&t.top<.76,`${k} peak ${t.top}`);assert.ok(t.rms>.11&&t.rms<.14,`${k} is not as loud as the others: ${t.rms}`);assert.ok(t.n>22050*15&&t.n<22050*60,`${k} lasts ${t.n/22050} s`);assert.ok(t.still<22050,`${k} has a silence`);assert.ok(t.bars,`${k} has a bar that is not 8 steps`)}
  for(const [k,t] of Object.entries(r.fx)){assert.ok(t.top>.65&&t.top<.75,`${k} peak ${t.top}`);assert.ok(t.n<44100,`${k} is too long`)}assert.ok(r.same);assert.ok(r.names);
});
// One second of red, made with ffmpeg: H.264, which the cabinet plays, and VP9, which only Chrome does.
const FILM='AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAD9tZGF0AAAAJWWIhAAU//7s2n4FNj3X58U0N7WUtbcrqaemJWAE7ZghquJQK60AAAAKQZohbEEv/rU5WAAAAw1tb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAD6AABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAACXHRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAD6AAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAQAAAADAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAA+gAAAAAAAEAAAAAAdRtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAAEAAAABAAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAF/bWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAABP3N0YmwAAAC/c3RzZAAAAAAAAAABAAAAr2F2YzEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAQAAwAEgAAABIAAAAAAAAAAEMTGF2YyBsaWJ4MjY0AAAAAAAAAAAAAAAAAAAAAAAAAAAY//8AAAA1YXZjQwFkAAr/4QAYZ2QACqzZRHsBEAAAAwAQAAADAEDxIllgAQAGaOvjyyLA/fj4AAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAAG4AAAAAAAAABhzdHRzAAAAAAAAAAEAAAACAAAgAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAACAAAAAQAAABxzdHN6AAAAAAAAAAAAAAACAAAAKQAAAA4AAAAUc3RjbwAAAAAAAAABAAAAMAAAAD11ZHRhAAAANW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAACGlsc3Q=',FILM_VP9='AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAAAAhmcmVlAAAAQm1kYXSCSYNCAAPwAvYAOCQcGEoAADBgAAATv//4cxAACP////cU2/////6sdYAAhgBAkpwAUAAAAyAAAFRwAAAC9m1vb3YAAABsbXZoZAAAAAAAAAAAAAAAAAAAA+gAAAPoAAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAJFdHJhawAAAFx0a2hkAAAAAwAAAAAAAAAAAAAAAQAAAAAAAAPoAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAABAAAAAMAAAAAAAJGVkdHMAAAAcZWxzdAAAAAAAAAABAAAD6AAAAAAAAQAAAAABvW1kaWEAAAAgbWRoZAAAAAAAAAAAAAAAAAAAQAAAAEAAVcQAAAAAAC1oZGxyAAAAAAAAAAB2aWRlAAAAAAAAAAAAAAAAVmlkZW9IYW5kbGVyAAAAAWhtaW5mAAAAFHZtaGQAAAABAAAAAAAAAAAAAAAkZGluZgAAABxkcmVmAAAAAAAAAAEAAAAMdXJsIAAAAAEAAAEoc3RibAAAAKhzdHNkAAAAAAAAAAEAAACYdnAwOQAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAABAADAASAAAAEgAAAAAAAAAAQ9MYXZjIGxpYnZweC12cDkAAAAAAAAAAAAAAAAAAAAAABj//wAAABR2cGNDAQAAAAAKggICAgAAAAAACmZpZWwBAAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAAHQAAAAAAAAABhzdHRzAAAAAAAAAAEAAAACAAAgAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAACAAAAAQAAABxzdHN6AAAAAAAAAAAAAAACAAAAKwAAAA8AAAAUc3RjbwAAAAAAAAABAAAALAAAAD11ZHRhAAAANW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAACGlsc3Q=';
test('menu look: animations move the preview, are written and read back, and stay with another pack',async()=>{
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${SOUND_HELPERS}const out={},line=async()=>(await snapshot())[at+'theme.qml'].split('\\n').filter(l=>/property (bool (?:motion|dimOthers|drift)|string floating|string introVideo):/.test(l)).map(l=>l.split(': ')[1]);
    const c=$('lookCanvas'),moves=async e=>{const was=e.dataset.moves;await wait(500);return e.dataset.moves!==was},now=()=>[$('lookMotion').value,$('motionFloat').value,$('motionDim').checked,$('motionDrift').checked];
    out.off=[$('lookMotion').disabled,$('motionDim').disabled,$('lookIntro').disabled];pack('Lava');out.on=[...now(),$('lookMotion').disabled];await write();out.plain=await line();out.none=/"anim"|"intro"/.test((await snapshot())[at+'theme.qml']);
    c.scrollIntoView();out.still=await moves(c);out.floatOff=$('motionFloat').disabled;set('lookMotion','on');out.state=state();out.moves=await moves(c);await write();out.first=await line();out.paused=((await snapshot())[at+'theme.qml'].match(/paused: .*root\.(?:resting|still)/g)||[]).length;out.calm=((await snapshot())[at+'theme.qml'].match(/paused: .*root\.still/g)||[]).length;out.lists=['lookMotion','motionFloat'].map(id=>[...$(id).options].map(o=>o.textContent).join());
    document.querySelector('#lookTabs [data-part=motion]').click();c.scrollIntoView();out.popup=[$('motionFloat').checkVisibility()&&$('motionBorder').checkVisibility()&&$('motionDim').checkVisibility(),await moves(c)];$('motionDim').click();out.closed=await moves(c);
    set('motionFloat','embers');await write();out.embers=await line();await reread();out.reread=[state(),...now()];pack('Midnight');out.floats=[];for(const f of ['snow','blossom','fireworks','lightning','speed','gem','d12','toaster','escher','matrix','origami','invaders','lament','none']){set('motionFloat',f);await wait(80);c.scrollIntoView();out.floats.push(await moves(c));if(f==='gem'){out.gem=[$('motionDrift').checked,$('motionNote').textContent];tick('motionDrift',true);out.gem.push($('motionNote').textContent);set('motionFloat','rings');set('motionFloat','gem')}await write();out.floats.push(...await line())}
    const q=(await snapshot())[at+'theme.qml'];out.old=[];for(const [level,float] of [['smooth','auto'],['full','auto'],['full','stars'],['loud','rain']]){await theme(q.replace(/"anim":\{[^}]*\}/,'"anim":'+JSON.stringify({level,float,dim:true})));await reread();out.old.push(now().join())}await theme(q);await reread();
    $('motionDrift').click();await wait(80);c.scrollIntoView();out.driftOff=await moves(c);await write();out.steady=await line();await reread();out.steadyAgain=now();$('motionDrift').click();
    // The glitter border: off until it is ticked, drawn in the preview, written, read back, and only while animations are on.
    const has=async()=>/property string border: "(\\w*)"/.exec((await snapshot())[at+'theme.qml'])[1],g=$('motionBorder');out.glitter=[g.value,g.disabled,await has()];
    set('motionFloat','none');if($('motionDrift').checked)$('motionDrift').click();await wait(400);const arcs=CanvasRenderingContext2D.prototype.roundRect,raf=window.requestAnimationFrame;let sparks=0,most=0,later=0;CanvasRenderingContext2D.prototype.roundRect=function(...a){if(this.canvas===c)sparks++;return arcs.apply(this,a)};
    // The sparks in one picture: the page asks for the next picture while it makes this one. later: milliseconds put on the clock, which must not go back.
    window.requestAnimationFrame=f=>raf.call(window,t=>{sparks=0;f(t+later);if(sparks)most=sparks});
    c.scrollIntoView();await wait(300);const none=most;set('motionBorder','glitter');await wait(300);const few=most;later=1200;await wait(150);const more=most;later=9000;await wait(150);const all=most,tiles=[...document.querySelectorAll('#orderPages .slot[data-key]')];tiles[1].click();await wait(300);const next=most;
    // Every other border: drawn, moving, and written.
    out.borders=[];for(const o of [...g.options].slice(1,-1)){set('motionBorder',o.value);await wait(120);const n=most;const was=c.toDataURL();await wait(260);out.borders.push([o.value,n>none,c.toDataURL()!==was])}set('motionBorder','glitter');
    CanvasRenderingContext2D.prototype.roundRect=arcs;out.sparks=[none,few>1&&few<40,more>few&&more<100,all,next>1&&next<40];out.sparkCount=[few,more,all,next].join();await write();out.glitterOn=[await has(),state()];await reread();out.glitterAgain=[g.value,...now()];
    set('motionFloat','gem');out.glitterGem=$('motionNote').textContent;set('motionBorder','fire');await write();out.fire=await has();set('motionBorder','none');await write();out.glitterOff=[await has(),/border":/.test((await snapshot())[at+'theme.qml'])];await theme(q);await reread();
    // The bouncing logo: on until it is unticked; then the logo stands still, in the preview and on the stick. Gem turns it off, and it can be turned on again.
    const b=$('motionBounce'),line2=async()=>/property bool bounce: (\\w+)/.exec((await snapshot())[at+'theme.qml'])[1],lifts=async()=>{const real=CanvasRenderingContext2D.prototype.drawImage,ys=new Set();CanvasRenderingContext2D.prototype.drawImage=function(...a){if(this.canvas===c&&a.length===3)ys.add(a[2]);return real.apply(this,a)};c.scrollIntoView();await wait(400);CanvasRenderingContext2D.prototype.drawImage=real;return ys.size>1};
    set('motionFloat','none');out.bounce=[b.checked,b.disabled,await line2(),await lifts()];b.click();await wait(80);out.still2=await lifts();await write();out.bounceOff=await line2();await reread();out.bounceAgain=[b.checked,...now()];set('motionFloat','none');b.click();const gem=async()=>/property bool gemBounce: (\\w+)/.exec((await snapshot())[at+'theme.qml'])[1];set('motionFloat','gem');out.bounceGem=[b.checked,b.disabled,await lifts()];await write();out.bounceGem.push(await gem());b.click();await wait(80);out.bounceGem.push(b.checked,$('motionNote').textContent,await lifts());await write();out.bounceGem.push(await gem());await reread();out.bounceGem.push(b.checked);b.click();set('motionFloat','none');await wait(80);out.bounceGem.push(b.checked);set('motionFloat','none');b.click();await wait(80);set('motionFloat','gem');set('motionFloat','none');await wait(80);out.bounceBack=await lifts();await write();out.bounceSaved=[await line2(),/bounce":/.test((await snapshot())[at+'theme.qml'])];await theme(q);await reread();
    set('lookMotion','off');out.glitterDead=g.disabled;$('motionDim').click();$('lookUndo').click();out.undo=now();$('lookKit').click();out.kit=[$('lookMotion').disabled,$('motionFloat').disabled&&$('motionBorder').disabled&&$('motionDim').disabled&&$('motionDrift').disabled&&$('motionBounce').disabled];await write();out.same=(await snapshot())[at+'theme.qml']===${JSON.stringify(PATCHED_THEME)};return out`);
  assert.deepEqual(r.off,[true,true,true]);assert.deepEqual(r.on,['off','rings',false,true,false]);assert.deepEqual(r.plain,['false','false','true','""','""']);assert.equal(r.none,false);assert.equal(r.still,false,'the preview moves while animations are off');
  assert.equal(r.state,'Lava · changed');assert.ok(r.moves,'the preview stands still');assert.ok(r.floatOff);assert.equal(r.paused,8);assert.equal(r.calm,2,'the background and the bobbing do not stay still in the attract mode');assert.equal(r.driftOff,true);assert.deepEqual(r.steady,['true','true','false','""','""']);assert.deepEqual(r.steadyAgain,['on','none',true,false]);assert.deepEqual(r.first,['true','false','true','"rings"','""']);assert.deepEqual(r.lists,['Off,On','Rings,Embers,Stars,Snowflakes,Cherry blossoms,Fireworks,Lightning,Speed,Gem,D12,Flying Toasters,ESCHER,Matrix,Origami,Invaders,Lament,No effect']);assert.deepEqual(r.popup,[true,true]);assert.ok(r.closed);
  assert.deepEqual(r.embers,['true','true','true','"embers"','""']);assert.deepEqual(r.reread,['Lava','on','embers',true,true]);assert.deepEqual(r.floats,['"snow"','"blossom"','"fireworks"','"lightning"','"speed"','"gem"','"d12"','"toaster"','"escher"','"matrix"','"origami"','"invaders"','"lament"','""'].flatMap(f=>[true,'true','true',String(f!=='"gem"'),f,'""']));assert.deepEqual(r.gem,[false,'Gem is the lightest animation: only the sparkles move.','Gem is light only without the moving background.'],'Gem turns the moving background off');assert.deepEqual(r.old,['on,none,true,false','on,rings,true,true','on,stars,true,true','off,rings,true,true']);
  assert.deepEqual(r.glitter,['none',false,'']);assert.deepEqual(r.sparks,[1,true,true,121,true],r.sparkCount);assert.deepEqual(r.borders,['laser','fire','rainbow','pulse','electric','neon','ice','bulbs'].map(b=>[b,true,true]));assert.equal(r.fire,'fire');assert.deepEqual(r.glitterOn,['glitter','Midnight']);assert.deepEqual(r.glitterAgain,['glitter','on','none',true,false]);
  assert.equal(r.glitterGem,'Gem is light only without the border effect.');assert.deepEqual(r.glitterOff,['',false]);assert.equal(r.glitterDead,true);
  assert.deepEqual(r.bounce,[true,false,'true',true]);assert.equal(r.still2,false,'the logo moves in the preview');assert.equal(r.bounceOff,'false');assert.deepEqual(r.bounceAgain,[false,'on','none',true,true]);assert.deepEqual(r.bounceGem,[false,false,false,'false',true,'Gem is light only without the bouncing logo.',true,'true',true,false]);assert.equal(r.bounceBack,true);assert.deepEqual(r.bounceSaved,['true',false]);
  assert.deepEqual(r.undo,['on','none',true,true]);assert.deepEqual(r.kit,[true,true]);assert.ok(r.same);
});
test('menu look: cherry blossoms are pink and white, come down, sway to both sides and spin',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b)),code=part('function dice(n)','// The color between a and b')+part('// Cherry blossoms: from here','// End of the cherry blossoms.');
  const {blossomAt}=new Function(code+'return {blossomAt}')();let left=0,right=0;
  for(let n=0;n<200;n++){
    const way=Array.from({length:101},(_,i)=>blossomAt(i/100,n*131)),x=way.map(w=>w[0]),steps=x.slice(1).map((v,i)=>v-x[i]);
    assert.ok(steps.some(v=>v>0)&&steps.some(v=>v<0),`blossom ${n} does not sway`);assert.ok(Math.max(...x)-Math.min(...x)<.12,`blossom ${n} swings too far`);assert.ok(Math.min(...x)>-.06&&Math.max(...x)<1.06,`blossom ${n} leaves the screen`);
    const spin=way[100][1]-way[0][1];assert.ok(Math.abs(spin)>=360&&Math.abs(spin)<=900,`blossom ${n} turns ${spin}`);if(spin>0)right++;else left++;assert.equal(way[50][2],1);assert.ok(way[100][2]<.001);
  }
  assert.ok(left>50&&right>50,'they all turn the same way');
  await usb();const r=await run(`${code}return [0,1,2,3].map(kind=>{const c=document.createElement('canvas');c.width=c.height=100;const x=c.getContext('2d');blossom(x,100,kind);const d=x.getImageData(0,0,100,100).data;let n=0,sum=[0,0,0],edge=0;
    for(let i=0;i<d.length;i+=4){if(d[i+3]>250){n++;for(let k=0;k<3;k++)sum[k]+=d[i+k]}const p=i/4,u=p%100,v=p/100|0;if((u<1||v<1||u>98||v>98)&&d[i+3])edge++}return [n/1e4,...sum.map(v=>v/n),edge]})`);
  for(const [full,red,green,blue,edge] of r){assert.ok(full>.4&&full<.8,`${full} of the square is filled`);assert.ok(red>green+15&&blue>green+5,'not pink');assert.equal(edge,0,'cut off at the edge')}
  assert.ok(r[1][2]>205&&r[1][2]>r[0][2]+10&&r[0][2]>r[2][2]+15,`white, pink and deeper pink: ${r.map(v=>Math.round(v[2]))}`);
});
test('menu look: D12 is a dodecahedron that becomes its three stellations and comes back, in the colors of the theme',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),code=page.slice(page.indexOf('// D12: from here'),page.indexOf('// End of D12.')),D=new Function(code+'return {d12Shape,d12Form,d12Stage,d12At,d12Size}')(),k=D.d12Shape();
  assert.deepEqual([k.at,k.sides,k.spikes,k.tips,k.all,...k.lines].map(l=>l.length),[62,12,60,60,120,30,30,60]);for(const s of k.sides)assert.equal(new Set(s).size,5);
  // In every form each side lies in the plane of one of the twelve faces of the die: that is what makes it a stellation.
  const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),flat=(n,list)=>{const f=D.d12Form(n),at=k.at.map((v,i)=>v.map(x=>x*f[i<12?0:i<32?1:2])),used=new Set();
    for(const s of list){const face=k.at.slice(0,12).findIndex(m=>s.every(i=>Math.abs(dot(m,at[i])-1.37638)<1e-3));assert.ok(face>=0,`form ${n}: a side is in no plane of the die`);used.add(face)}assert.equal(used.size,12)};
  flat(0,k.sides);flat(1,k.spikes);flat(2,k.tips);flat(3,k.tips);assert.deepEqual(D.d12Form(4),D.d12Form(0),'it does not come back');
  assert.deepEqual([1,6,11,16,21].map(t=>D.d12Stage(t)),[[0,0],[1,0],[2,0],[3,0],[0,0]]);let was=0;for(let t=3;t<5;t+=.05){const [n,p]=D.d12Stage(t);assert.ok(n===0&&p>=was&&p-was<.1);was=p}assert.ok(was>.98);
  // The two stay on the screen and never touch, on a 5:4 and a 4:3 one, and come near and go far again. A die is round and fills its square.
  for(const [W,H] of [[1280,1024*.87],[1280/.9375,1024*.87]]){let near=9999,far=0,step=0,was=null;for(let t=0;t<7200;t+=.2){const at=[0,1].map(i=>{const [x,y]=D.d12At(i,t,W,H),s=D.d12Size(i);assert.ok(x>=0&&y>=0&&x+s<=W&&y+s<=H,`number ${i} leaves the screen at ${t}`);return [x+s/2,y+s/2]});
    const d=Math.hypot(at[0][0]-at[1][0],at[0][1]-at[1][1]);near=Math.min(near,d);far=Math.max(far,d);if(was)for(const i of [0,1])step=Math.max(step,Math.hypot(at[i][0]-was[i][0],at[i][1]-was[i][1])/.2);was=at}
    assert.ok(near>=(D.d12Size(0)+D.d12Size(1))/2+10,`they touch: ${near}`);assert.ok(near<340&&far>600,`they do not come near and go away: ${near} to ${far}`);assert.ok(step<190,`too fast: ${step} a second`)}
  await usb();const r=await run(`${code}const k=d12Shape(),look=(t,main,high)=>{const c=document.createElement('canvas');c.width=c.height=200;const x=c.getContext('2d');d12(x,200,t,k,main,high);const d=x.getImageData(0,0,200,200).data;let n=0,solid=0,edge=0,sum=[0,0,0];
    for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;n++;if(d[i+3]>250)solid++;for(let j=0;j<3;j++)sum[j]+=d[i+j];const p=i/4,u=p%200,v=p/200|0;if(u<1||v<1||u>198||v>198)edge++}return [n/4e4,solid/n,edge,...sum.map(v=>v/n)]};
    const out=[];for(let t=0;t<20;t+=.7)out.push(look(t,'#900000','#fcb400'));return {out,blue:look(1,'#12306b','#5fd8ff')}`);
  for(const [full,solid,edge,red,,blue] of r.out){assert.ok(full>.1&&full<.75,`${full} of the square is filled`);assert.ok(solid<.2,`${solid} of it cannot be seen through`);assert.equal(edge,0,'cut off at the edge');assert.ok(red>blue+40,'not in the colors of the theme')}
  assert.ok(r.blue[5]>r.blue[3]+40);
});
test('menu look: flying toasters go to the lower left, beat their wings and carry no bread',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b)),code=part('function dice(n)','// The color between a and b')+part('// Flying toasters: from here','// End of the flying toasters.'),{toasterAt,toasterPose}=new Function(code+'return {toasterAt,toasterPose}')();
  assert.deepEqual(Array.from({length:20},(_,i)=>toasterPose(i+.5)),[0,1,2,3,4,5,4,3,2,1,0,1,2,3,4,5,4,3,2,1]);
  for(let n=0;n<50;n++)for(const lane of [.05,.5,.95]){let was=9;for(let p=0;p<=1;p+=.05){const x=toasterAt(p,n,lane);assert.ok(x<was,'it does not fly to the left');was=x}}
  assert.ok(toasterAt(0,1,.05)<.35&&toasterAt(1,1,.95)>.7,'they do not cross all of the screen');
  await usb();const r=await run(`${code}return [0,.2,.4,.6,.8,1].map(pose=>{const c=document.createElement('canvas');c.width=c.height=200;const x=c.getContext('2d');toaster(x,200,pose);const d=x.getImageData(0,0,200,200).data;let n=0,edge=0,red=0,brown=0,low=0;
    for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;n++;const p=i/4,u=p%200,v=p/200|0,[a,b,e]=d.slice(i,i+3);if(u<1||v<1||u>198||v>198)edge++;if(d[i+3]>250&&a>150&&b<130&&e<80)red++;if(d[i+3]>250&&a>120&&b>130&&e<b-60)brown++;if(v>125&&u>135)low++}return [n/4e4,edge,red,brown,low,c.toDataURL()]})`);
  assert.equal(new Set(r.map(v=>v[5])).size,6,'two wing positions look the same');
  for(const [full,edge,red,brown] of r){assert.ok(full>.2&&full<.5,`${full} of the square is filled`);assert.equal(edge,0,'cut off at the edge');assert.ok(red>40,'the slots do not glow');assert.equal(brown,0,'there is bread in it')}
  assert.ok(r[5][4]>r[0][4]+300,'the wing does not come down');
});
test('menu look: ESCHER has all five Platonic solids and more, in many sizes, true to their shapes',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b)),code=part('function dice(n)','// The color between a and b')+part('// ESCHER: from here','// End of ESCHER.'),{escherList,escherShape,escherAt}=new Function(code+'return {escherList,escherShape,escherAt}')();
  const list=escherList(),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  for(const kind of [0,1,2,3,4])assert.ok(list.some(([k,hollow])=>k===kind&&!hollow),`Platonic solid ${kind} is missing`);
  assert.ok(new Set(list.map(l=>l[0])).size===8&&new Set(list.map(l=>l[2])).size===list.length&&list.some(l=>l[1]));
  // Platonic: the known number of sides, all with the same corners, every edge as long as the others, every corner as far from the middle.
  for(const [kind,sides,corners] of [[0,4,3],[1,6,4],[2,8,3],[3,12,5],[4,20,3]]){
    const shape=escherShape(kind,false,100),edge=gap(shape[0].p[0],shape[0].p[1]);assert.equal(shape.length,sides);
    for(const {p,n,cuts} of shape){assert.equal(p.length,corners);for(let i=0;i<p.length;i++){assert.ok(Math.abs(gap(p[i],p[(i+1)%p.length])-edge)<1e-9,`solid ${kind} is not regular`);assert.ok(Math.abs(Math.hypot(...p[i])-1)<1e-9)}
      assert.ok(dot(n,p[0])>0,'a side faces inwards');assert.ok(cuts.length>1);for(const q of cuts.flat())assert.ok(Math.abs(dot(q,n)-dot(p[0],n))<1e-9,'a line leaves its side')}
  }
  assert.deepEqual([5,6,7].map(k=>escherShape(k,false,100).length),[24,14,12]);assert.equal(escherShape(1,true,100).length,72);
  // They all move, slowly, and spread over the screen.
  const still=list.map((_,i)=>escherAt(i,50));for(const [i] of list.entries()){const a=escherAt(i,50),b=escherAt(i,50.04),d=gap(a,b);assert.ok(a.every(v=>v>=0&&v<1));assert.ok(d>0&&d<.001||d>.9)}assert.ok(Math.max(...still.map(v=>v[0]))-Math.min(...still.map(v=>v[0]))>.6);
  await usb();const r=await run(`${code}return escherList().map(([kind,hollow,size],i)=>{const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d'),shape=escherShape(kind,hollow,size);let edge=0,most=0,ink=0,paper=0;
    for(let t=0;t<30;t+=6){x.clearRect(0,0,size,size);escher(x,size,t,shape,i);const d=x.getImageData(0,0,size,size).data;let n=0;for(let k=0;k<d.length;k+=4){if(!d[k+3])continue;n++;const p=k/4,u=p%size,v=p/size|0;if(u<1||v<1||u>size-2||v>size-2)edge++;if(d[k+3]>250){if(d[k]<60)ink++;if(d[k]>220)paper++}}most=Math.max(most,n/size/size)}return [edge,most,ink,paper]})`);
  for(const [i,[edge,most,ink,paper]] of r.entries()){assert.equal(edge,0,`solid ${i} is cut off at the edge`);assert.ok(most>.15&&most<.75,`solid ${i} fills ${most}`);assert.ok(ink>50&&paper>100,`solid ${i} has no lines or no light`)}
});
test('menu look: Matrix rains signs of many scripts that stay where they are, fade behind the first one and change now and then, in the color of the theme',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b)),code=part('function dice(n)','// The color between a and b')+part('// The color between a and b','// The point at way p')+part('// Matrix: from here','// End of Matrix.'),
    {matrixSigns,matrixStreams,matrixAt,matrixSign}=new Function(code+'return {matrixSigns,matrixStreams,matrixAt,matrixSign}')(),signs=matrixSigns(),list=matrixStreams();
  assert.equal(new Set(signs.names).size,signs.names.length);for(const n of signs.names)for(const l of signs.lines[n])assert.ok(l.length>3&&l.length%2===0&&l.every((v,i)=>v>=0&&v<=(i%2?8:6)),`the lines of ${n}`);
  for(const [script,least] of [[/[A-Z]/,26],[/[0-9]/,10],[/\p{Script=Cyrillic}/u,15],[/\p{Script=Katakana}/u,40],[/\p{Script=Han}/u,10],[/\p{Script=Hangul}/u,6],[/[.*+?^$()[\]{}|\\]/,14]])assert.ok(signs.names.filter(n=>script.test(n)).length>=least,`too few of ${script}`);
  for(const w of signs.words){assert.ok(w.length<=9&&[...w].every(c=>signs.lines[c]),`${w} has a sign that is not drawn`)}
  // The first sign goes down one row at a step; a new time comes when the last one has left; the streams are spread over the screen.
  for(const [i,one] of list.entries()){let was=null,times=0;for(let k=0;k<400;k++){const [n,head,across]=matrixAt(i,one,k,30);assert.ok(head>=0&&across>-.03&&across<1.03);if(was){if(n===was[0]){assert.equal(head,was[1]+1);assert.equal(across,was[2])}else{times++;assert.equal(head,0);assert.ok(was[1]>=30+one[3]-1,'it went before its last sign had left')}}was=[n,head,across]}assert.ok(times>3)}
  assert.ok(list.reduce((n,one)=>n+one[2],0)<200,'too much to draw for the cabinet');
  const text=[...Array(40)].map((_,seed)=>[...Array(36)].map((_,row)=>matrixSign(signs,seed*13.7,row,0)).join('')).join('\n');assert.ok(signs.words.filter(w=>text.includes(w)).length>12,'hardly any words');
  assert.equal(matrixSign(signs,5,7,1),matrixSign(signs,5,7,1));assert.ok([...Array(50)].filter((_,row)=>matrixSign(signs,5,row,1)!==matrixSign(signs,5,row,2)).length>45,'the signs do not change');
  await usb();const r=await run(`${code}const signs=matrixSigns(),list=matrixStreams(),s=40,out=[];for(const high of ['#30ff60','#ff4338'])for(const i of [2,5,8]){const one=list[i],count=one[3],c=document.createElement('canvas');c.width=48;c.height=(count+1)*s;const x=c.getContext('2d',{willReadFrequently:true}),draw=head=>{x.clearRect(0,0,c.width,c.height);matrix(x,signs,one,i,4,head,99,s,high,1);return x.getImageData(0,0,c.width,c.height).data};
      const light=(d,k)=>{let most=0;for(let y=k*s;y<(k+1)*s;y++)for(let q=0;q<48;q++){const p=(y*48+q)*4;most=Math.max(most,(d[p]+d[p+1]+d[p+2])*d[p+3]/255)}return Math.round(most)},a=draw(40),rows=[...Array(count)].map((_,k)=>light(a,k)),b=draw(41);
      // The first three are thicker, so the four behind them. One step later every sign is one place higher on the canvas, which has gone down by one, so it is where it was.
      const shape=(d,k)=>{let out='';for(let y=k*s+4;y<(k+1)*s-4;y+=2)for(let q=8;q<44;q+=2)out+=d[(y*48+q)*4+3]>70?1:0;return out};let same=0;for(let k=count-7;k<count-3;k++){const p=shape(a,k),q=shape(b,k-1);if([...p].filter((v,j)=>v!==q[j]).length<p.length*.04)same++}
      let edge=0;for(let y=0;y<c.height;y++)for(const q of [0,47])if(a[(y*48+q)*4+3])edge++;const mid=[0,0,0];for(let p=(count-6)*s*48*4;p<(count-3)*s*48*4;p+=4)for(let j=0;j<3;j++)mid[j]+=a[p+j]*a[p+3];out.push({rows,same,edge,mid})}
    const c=document.createElement('canvas');c.width=1280;c.height=890;const x=c.getContext('2d'),from=performance.now();for(let k=0;k<20;k++)list.forEach((one,i)=>matrix(x,signs,one,i,k,14,30,30,'#30ff60',1));return [out,(performance.now()-from)/20]`);
  for(const [i,{rows,same,edge,mid}] of r[0].entries()){assert.equal(edge,0,'a stream is cut off at its side');assert.ok(rows.at(-1)>690,`the first sign is not the brightest: ${rows}`);assert.ok(rows.at(-1)>rows.at(-3)&&rows.at(-3)>rows.at(-6)&&rows.at(-6)>rows[4]&&rows[4]>rows[0]&&rows[0]<120,`it does not fade: ${rows}`);assert.ok(same>=3,`the signs do not stay where they are: ${same}`);assert.ok(i<3?mid[1]>mid[0]*2:mid[0]>mid[1]*2,'not the color of the theme')}
  assert.ok(r[1]<25,`${r[1]} ms for one picture of the preview`);if(process.env.TIMES)console.log(r[1]);
});
test('menu look: Origami cranes are whole at every wing position, fly to the left with a slow sway and come in many papers',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b)),code=part('function dice(n)','// The color between a and b')+part('// The color between a and b','// The point at way p')+part('// Flying toasters: from here','// End of the flying toasters.')+part('// Origami: from here','// End of Origami.'),
    {craneAt,cranePose,craneColor,toasterAt}=new Function(code+'return {craneAt,cranePose,craneColor,toasterAt}')();
  assert.deepEqual(Array.from({length:24},(_,i)=>cranePose(i+.5)),[0,1,2,3,4,5,6,5,4,3,2,1,0,1,2,3,4,5,6,5,4,3,2,1]);
  let sway=0;for(let n=0;n<50;n++)for(const lane of [.05,.5,.95]){let was=9;for(let p=0;p<=1;p+=.05){const x=craneAt(p,n,lane);assert.ok(x<was,'it does not fly to the left');was=x;sway=Math.max(sway,Math.abs(x-toasterAt(p,n,lane)))}}assert.ok(sway>.01&&sway<.02);
  const papers=Array.from({length:10},(_,i)=>craneColor(i,'#5fd8ff'));assert.ok(papers.filter(c=>c==='#5fd8ff').length>=2&&new Set(papers).size>=7,`${papers}`);
  await usb();const r=await run(`${code}return [0,1,2,3,4,5,6].map(i=>{const c=document.createElement('canvas');c.width=c.height=200;const x=c.getContext('2d');crane(x,200,i/6,'#3f97de');const d=x.getImageData(0,0,200,200).data,tones=new Set();let n=0,edge=0,low=0,other=0;
    for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;n++;const p=i/4,u=p%200,v=p/200|0;if(u<1||v<1||u>198||v>198)edge++;if(d[i+3]>250){tones.add(d[i]>>3);if(d[i]>d[i+2])other++}if(v>150&&u>130)low++}return [n/4e4,edge,tones.size,low,other,c.toDataURL()]})`);
  assert.equal(new Set(r.map(v=>v[5])).size,7,'two wing positions look the same');for(const [full,edge,tones,,other] of r){assert.ok(full>.12&&full<.4,`${full} of the square is filled`);assert.equal(edge,0,'cut off at the edge');assert.ok(tones>5,'its sides all have the same light');assert.equal(other,0,'not the color of its paper')}
  assert.ok(r[6][3]>r[0][3]+200,'the wing does not come down');
});
test('menu look: Invaders march from side to side in a grid, one row at a time, move their limbs and stay in the color of the theme',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b)),code=part('// The color between a and b','// The point at way p')+part('// Invaders: from here','// End of Invaders.'),{invaderShape,invaderAt}=new Function(code+'return {invaderShape,invaderAt}')();
  const seen=new Set();for(let kind=0;kind<4;kind++){const [a,b]=[0,1].map(p=>invaderShape(kind,p));for(const s of [a,b]){seen.add(s.join());assert.equal(s.length,8);for(const row of s){assert.match(row,/^[.#]{11}$/);assert.equal(row,[...row].reverse().join(''),'not the same on both sides')}}assert.deepEqual(a.slice(0,4),b.slice(0,4),'its head changes');assert.notDeepEqual(a.slice(4),b.slice(4),'its limbs stand still')}assert.equal(seen.size,8);
  let was=[0,1,2,3].map(r=>invaderAt(r,0)),right=0,left=0;for(let t=1;t<900;t++){
    const now=[0,1,2,3].map(r=>invaderAt(r,t)),moved=now.filter((v,r)=>String(v)!==String(was[r]));assert.equal(moved.length,1,'more than one row moves at a time');
    now.forEach(([x,y,pose],r)=>{assert.ok(x>=0&&x<=1&&y>=0&&y<1);const dx=x-was[r][0],dy=(y-was[r][1]+1)%1;if(String(now[r])===String(was[r]))return;assert.notEqual(pose,was[r][2]);assert.ok(Math.abs(Math.abs(dx)-1/12)<1e-9&&dy===0||dx===0&&dy===1/16,`a step of ${dx}, ${dy}`);if(dx>0)right++;if(dx<0)left++});
    const ys=now.map(v=>v[1]).sort((a,b)=>a-b);assert.ok(ys.every((y,i)=>!i||y-ys[i-1]>=.1875),'two rows are on top of each other');was=now}
  assert.ok(right>300&&left>300);
  await usb();const r=await run(`${code}const out=[];for(let kind=0;kind<4;kind++)for(const side of [-.72,0,.72]){const q=8,c=document.createElement('canvas');c.width=13*q;c.height=10*q;const x=c.getContext('2d');invader(x,q,kind,0,side,'#5fd8ff');const d=x.getImageData(0,0,c.width,c.height).data;let edge=0,front=0,deep=0,hue=0;
    for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;const p=i/4,u=p%c.width,v=p/c.width|0;if(u<1||v<1||u>c.width-2||v>c.height-2)edge++;if(d[i+3]>250){if(d[i+2]>185)front++;else if(d[i+2]<150)deep++;if(d[i]>=d[i+2])hue++}}out.push([edge,front/q/q,deep/q/q,hue,invaderShape(kind,0).join('').split('#').length-1])}return out`);
  for(const [edge,front,deep,hue,blocks] of r){assert.equal(edge,0,'cut off at the edge');assert.ok(Math.abs(front-blocks)<1,`${front} blocks of ${blocks} are lit`);assert.ok(deep>3,'it is flat');assert.equal(hue,0,'not the color of the theme')}
});
test('menu look: Lament boxes are closed most of the time, open one at a time into a jagged star and close again',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),part=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b)),code=part('function dice(n)','// The color between a and b')+part('// The color between a and b','// The point at way p')+part('// Lament: from here','// End of Lament.'),{lamentOpen,lamentList,lamentAt}=new Function(code+'return {lamentOpen,lamentList,lamentAt}')();
  const boxes=lamentList();assert.equal(boxes.length,4);let closed=0,star=0,was=lamentOpen(0);
  for(let t=0;t<160;t+=.04){const [up,turn]=lamentOpen(t);assert.ok(up>=0&&up<=1&&turn>=0&&turn<=1);if(!up&&!turn)closed++;if(!up&&turn===1)star++;
    if(turn>1e-9&&turn<1-1e-9)assert.ok(up>1-1e-9,'its parts turn through each other');assert.ok(Math.abs(up-was[0])<.05&&Math.abs(turn-was[1])<.05,'it jumps');was=[up,turn]}
  assert.ok(closed/4000>.85,'it is open too often');assert.ok(star*.04>6,'the star is gone too soon');assert.deepEqual(lamentOpen(159.99),[0,0]);
  for(let t=0;t<600;t+=.2){const at=boxes.map((_,i)=>lamentAt(i,t));assert.ok(at.filter(a=>a[5]||a[6]).length<2,'two are open');for(const [x,y,,lean] of at)assert.ok(x>.05&&x<.95&&y>.2&&y<.95&&lean>.3&&lean<.8)}
  await usb();const r=await run(`${code}const n=150,pics=[0,1,2].map(k=>{const c=document.createElement('canvas');c.width=c.height=n;lamentFace(c.getContext('2d'),n,k);return c}),out=[pics.map(c=>c.toDataURL())];
    for(const [up,turn] of [[0,0],[.5,0],[1,0],[1,.5],[1,1],[.5,1],[0,1]])for(const angle of [0,.4,1.2,2.9,4.4])for(const lean of [.38,.72]){const c=document.createElement('canvas');c.width=220;c.height=361;const x=c.getContext('2d');lament(x,220,pics,n,[0,0,angle,lean,.07,up,turn]);const d=x.getImageData(0,0,220,361).data;let full=0,edge=0,gold=0,high=361;
      for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;const p=i/4,u=p%220,v=p/220|0;full++;high=Math.min(high,v);if(u<1||v<1||u>218||v>359)edge++;if(d[i]>150&&d[i]>d[i+2]+40)gold++}out.push([up,turn,full/220/220,edge,gold/full,high])}return out`),[faces,...views]=r;
  assert.equal(new Set(faces).size,3,'two sides look the same');
  for(const [up,turn,full,edge,gold,high] of views){assert.equal(edge,0,`cut off at the edge (${up}, ${turn})`);assert.ok(full>.35&&full<1.1,`${full} is filled (${up}, ${turn})`);assert.ok(gold>.1,`hardly any metal: ${gold}`);if(up===1)assert.ok(high<80,'it does not go up');if(!up)assert.ok(high>100,'it is not down')}
});
test('kiosk mode: locks Favorites, the settings menu and the RetroArch menu, is read back, and turning it off brings everything back',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},sent=[];let kiosk=false;
    web['/usb/match']=()=>new Response(JSON.stringify({ok:true,root:'E:',free:5e9,total:8e9,fs:'FAT32',buttons:'ours19',arcadeFresh:true,arcadeKeys:true,kiosk}));const real=window.fetch;window.fetch=async(u,o)=>{if(String(u)!=='/usb/buttons')return real(u,o);const b=JSON.parse(o.body);sent.push([b.way,b.kiosk]);kiosk=b.kiosk;return new Response('{"ok":true}')};
    const theme1=async()=>(await snapshot())[at+'theme.qml'],prop=async n=>new RegExp('property \\\\w+ '+n+': (.*)').exec(await theme1())[1],now=()=>[$('kioskBtn').textContent,$('kioskBtn').getAttribute('aria-pressed'),$('lookStars').checked,$('lookStars').disabled,$('lookSettings').checked,$('lookSettings').disabled,$('kioskNote').textContent];
    await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;out.kit=$('kioskBtn').disabled;const b=$('kioskBtn').closest('section');out.place=[b.nextElementSibling.querySelector('#lookStars')!==null,b.previousElementSibling.querySelector('#statPlays')!==null];
    $('order-nes').click();pack('Midnight');$('lookStars').click();$('lookSettings').click();await write();out.before=[await prop('kiosk'),await prop('starring'),await prop('settings')];const stamp=await prop('lookStamp');sent.length=0;
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){texts.push(String(t));return fill.call(this,t,...a)},hint=async f=>{texts.length=0;f();await wait(400);return texts.includes('ADD TO FAVORITES')};
    out.hint=[await hint(()=>{$('lookRecent').click();$('lookRecent').click()})];out.hint.push(await hint(()=>$('kioskBtn').click()));out.waits=[...now(),$('writeSummary').textContent];out.result=(await write())[1];out.on=[await prop('kiosk'),await prop('starring'),await prop('settings'),await prop('lookStamp')===stamp];
    await reread();out.reread=[...now(),$('writeBtn').disabled];out.hint.push(await hint(()=>$('kioskBtn').click()));out.back=(await write())[1];out.off=[await prop('kiosk'),await prop('lookStamp')===stamp];out.end=[...now(),$('writeBtn').disabled];
    $('kioskBtn').click();await write();kiosk=false;await reread();out.half=[$('writeBtn').disabled,$('writeSummary').textContent];out.halfSaid=(await write())[1];out.sent=sent;CanvasRenderingContext2D.prototype.fillText=fill;return out`);
  assert.equal(r.kit,true);assert.deepEqual(r.place,[true,true],'it stands above Favorites');assert.deepEqual(r.before,['false','true','true']);assert.deepEqual(r.hint,[true,false,true]);
  assert.deepEqual(r.waits.slice(0,6),['Turn off','true',true,true,true,true]);assert.match(r.waits[6],/once it is written/);assert.match(r.waits[7],/kiosk mode on/);assert.match(r.result,/Kiosk mode is on/);assert.deepEqual(r.on,['true','true','true',true],'what was chosen on the cabinet must stay');
  assert.deepEqual(r.reread,['Turn off','true',true,true,true,true,'On.',true]);assert.match(r.back,/Kiosk mode is off/);assert.deepEqual(r.off,['false',true]);assert.deepEqual(r.end,['Turn on','false',true,false,true,false,'',true]);
  assert.equal(r.half[0],false);assert.match(r.half[1],/Kiosk mode: on/);assert.match(r.halfSaid,/Kiosk mode is on/);assert.deepEqual(r.sent,[['ours19',true],['ours19',false],['ours19',true],['ours19',true]]);
});
test('menu look: attract mode, Recently played, stars and a look for one system are written, read back, previewed and taken off',async()=>{
  await usb('SonicUpdate.state',{sources:[],games:[]});const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),set=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event('change'))},px=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data.slice(0,3)].join();
    const line=async()=>(await snapshot())[at+'theme.qml'].split('\\n').filter(l=>/^ {4}property (int attractAfter|bool recents|bool starring|var systemLooks):/.test(l)).map(l=>l.split(/: (.*)/)[1]),mine=async()=>(await assets()).filter(n=>/^sra-(look|background)/.test(n)).sort(),drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(150)},choose=n=>sysBack('nes',n);
    await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(SNES_HEAD)});await mk(drive,'ROMs/snes/Delta.sfc','rom');const assets=async()=>Object.keys(await snapshot()).filter(k=>k.startsWith(at+'assets/')).map(k=>k.slice((at+'assets/').length));await mk(drive,'ROMs/nes/metadata.pegasus.txt',nes+'\\n\\n# SonicRetroARCH console start\\n\\ngame: Bravo\\nfile: Bravo.nes\\nplayers: 1-2\\n\\n# SonicRetroARCH console end\\n');
    await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;out.off=['lookAttract','attractBtn','lookRecent','lookStars','bandBtn'].map(id=>$(id).disabled);
    $('order-nes').click();await drawn(()=>pack('Midnight'));await write();out.plain=await line();out.none=/"more"/.test((await snapshot())[at+'theme.qml']);
    out.preview=$('attractBtn').disabled;set('lookAttract','5');$('lookRecent').click();$('lookStars').click();document.querySelector('#lookTabs [data-part=band]').click();out.popup=[$('bandList').checkVisibility(),[...document.querySelectorAll('.band-face span')].map(b=>b.textContent)];
    await drawn(()=>choose('Rouge'));out.closed=$('looksClearBtn').checkVisibility();out.note=[ownBack('nes'),$('lookOwnNote').textContent,px(640,900)];
    await drawn(()=>$('order-snes').click());out.other=[$('lookOwnNote').classList.contains('hidden'),px(640,900)];await drawn(()=>$('order-nes').click());
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){texts.push(String(t));return fill.call(this,t,...a)};
    await drawn(()=>$('attractBtn').click());out.demo=[c.dataset.demo,$('attractBtn').getAttribute('aria-pressed'),texts.includes('PRESS ANY BUTTON')];await drawn(()=>$('attractBtn').click());out.demoOff=[c.dataset.demo,$('attractBtn').getAttribute('aria-pressed')];
    texts.length=0;await drawn(()=>$('lookSide').click());c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:c.getBoundingClientRect().left+c.getBoundingClientRect().width*.65,clientY:c.getBoundingClientRect().top+c.getBoundingClientRect().height*.2}));await wait(300);out.facts=texts.includes('2 PLAYERS');out.bar=texts.some(t=>/^ADD TO FAVORITES$/.test(t));CanvasRenderingContext2D.prototype.fillText=fill;
    [...document.querySelectorAll('#orderPages .slot')].find(s=>s.textContent.includes('Bravo')).querySelector('.slot-fav').click();
    out.result=(await write())[0];out.first=await line();out.files=await mine();out.size=await pixel(await file(at+'assets/sra-look-rouge.jpg'));out.info=await (await file(at+'sra-info.qml')).text();out.fav=Object.entries(await snapshot()).filter(([k])=>k.endsWith('sra-favorites.metadata.pegasus.txt')).map(([,v])=>v)[0];
    await reread();const now=()=>[state(),$('lookAttract').value,$('lookRecent').checked,$('lookStars').checked,ownBack('nes')];out.reread=now();pack('Shadow');out.kept=now();$('lookUndo').click();
    choose('Amy');await write();out.swapped=await mine();$('looksClearBtn').click();set('lookAttract','0');$('lookRecent').click();$('lookStars').click();out.cleared=now();await write();out.gone=[await mine(),/"more"/.test((await snapshot())[at+'theme.qml'])];
    choose('Rouge');await write();const q=(await snapshot())[at+'theme.qml'];await theme(q.replace(/"more":\\{.*?\\}\\}/,'"more":{"attract":3,"recent":"x","looks":{"nes":"Nobody","../a":"Amy"}}'));await reread();out.damaged=now();await theme(q);await reread();const before=(await snapshot())[at+'theme-before-look.txt'];$('lookKit').click();await write();out.back=[await mine(),!!before&&(await snapshot())[at+'theme.qml']===before];return out`);
  assert.deepEqual(r.off,[true,true,true,true,true]);assert.deepEqual(r.plain,['0','false','false','({})']);assert.equal(r.none,false);assert.equal(r.preview,true);assert.ok(r.popup[0]);assert.equal(r.popup[1].length,3,'NES, SNES and Recently played');assert.ok(r.closed);
  assert.deepEqual(r.note.slice(0,2),['Rouge','This menu has its own look: Rouge. Change it under Systems.']);assert.equal(r.note[2],'207,63,124');assert.deepEqual(r.other,[true,'13,31,69']);
  assert.deepEqual(r.demo,['1','true',true]);assert.deepEqual(r.demoOff,['','false']);assert.ok(r.facts,'no players in the panel');assert.ok(r.bar);
  assert.equal(r.result,'Menu order saved');assert.deepEqual(r.first,['300000','true','true','({"nes":["#2f2f2f","#ffffff","#fd9ccf","#cf3f7c","#ffffff","assets/sra-look-rouge.jpg",0.335,false,true]})']);assert.deepEqual(r.files,['sra-background.jpg','sra-look-rouge.jpg']);assert.deepEqual(r.size.slice(0,2),[1280,1024]);
  assert.match(r.info,/\n {4}property var known: \(\{"nes\/bravo\.nes":\[2,0\]\}\)\n/);assert.match(r.fav,/\nplayers: 2\n/);assert.deepEqual(r.reread,['Midnight','5',true,true,'Rouge']);assert.deepEqual(r.kept,['Shadow · changed','5',true,true,'Rouge']);
  assert.deepEqual(r.swapped,['sra-background.jpg','sra-look-amy.jpg']);assert.deepEqual(r.cleared,['Midnight · changed','0',false,false,'']);assert.deepEqual(r.gone,[['sra-background.jpg'],false]);assert.deepEqual(r.damaged,['Midnight','0',false,false,'']);assert.deepEqual(r.back,[[],true]);
});
test('menu look: the background animation goes on in the attract mode when that is chosen, in the preview and in the menu',async()=>{
  await usb('SonicUpdate.state',{sources:[],games:[]});const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),set=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event('change',{bubbles:true}))},line=async()=>/^ {4}property bool attractMoves: (.*)$/m.exec((await snapshot())[at+'theme.qml'])[1],moves=async()=>{await wait(300);const a=c.dataset.moves;await wait(500);return c.dataset.moves!==a},px=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data.slice(0,3)].reduce((n,v)=>n+v,0);
    await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;out.none=$('lookAttractMove').disabled;pack('Midnight');await shown();set('lookMotion','on');set('motionFloat','toaster');out.off=[$('lookAttractMove').disabled,$('lookAttractMove').checked];set('lookAttract','5');out.on=[$('lookAttractMove').disabled,$('lookAttractMove').checked];c.scrollIntoView();await wait(300);out.menu=await moves();
    $('attractBtn').click();await wait(500);out.still=await moves();const dark=px(640,1000);$('lookAttractMove').click();await wait(600);if(c.dataset.demo!=='1'){$('attractBtn').click();await wait(500)}out.goes=[c.dataset.demo,await moves()];out.dark=[Math.abs(px(640,1000)-dark)<12,dark];out.note=$('attractNote').textContent;await wait(4200);out.next=[c.dataset.demo,await moves()];$('attractBtn').click();await wait(500);out.back=[c.dataset.demo,await moves(),$('attractBtn').getAttribute('aria-pressed')];
    await write();out.line=await line();await reread();out.again=[$('lookAttractMove').checked,$('writeBtn').disabled];set('motionFloat','none');out.hint=$('attractNote').textContent;set('lookAttract','0');out.gone=[$('lookAttractMove').checked,$('lookAttractMove').disabled];await write();out.last=await line();return out`);
  assert.equal(r.none,true);assert.deepEqual(r.off,[true,false]);assert.deepEqual(r.on,[false,false]);assert.equal(r.menu,true);assert.equal(r.still,false,'it moves without being asked');assert.deepEqual(r.goes,['1',true]);assert.equal(r.dark[0],true,`the background is not as dark as before: ${r.dark}`);assert.match(r.note,/busy the whole time/);assert.deepEqual(r.next,['1',true]);assert.deepEqual(r.back,['',true,'false']);
  assert.equal(r.line,'true');assert.deepEqual(r.again,[true,true]);assert.match(r.hint,/No background animation is on/);assert.deepEqual(r.gone,[false,true]);assert.equal(r.last,'false');
});
test('menu look: the settings menu of the cabinet brings all themes and effects, writes a background once and is taken off again',async()=>{
  await usb('SonicUpdate.state',{sources:[],games:[]});const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={};
    const text=async()=>(await snapshot())[at+'theme.qml'],prop=async n=>(await text()).match(new RegExp('^ {4}property \\\\w+ '+n+': (.*)$','m'))[1],mine=async()=>Object.keys(await snapshot()).filter(k=>k.startsWith(at+'assets/sra-look-')).map(k=>k.slice((at+'assets/').length)).sort();
    await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;out.off=$('lookSettings').disabled;
    pack('Midnight');await write();out.plain=[await prop('settings'),await prop('lookStamp'),await prop('themes'),await prop('effects'),await prop('floating'),await mine()];
    $('lookSettings').click();out.result=(await write())[0];const stamp=await prop('lookStamp');out.on=[await prop('settings'),await prop('motion'),await prop('floating')];out.themes=JSON.parse((await prop('themes')).slice(1,-1));out.effects=JSON.parse((await prop('effects')).slice(1,-1));out.borders=JSON.parse((await prop('borders')).slice(1,-1));out.files=await mine();out.size=0;for(const n of out.files)out.size+=(await file(at+'assets/'+n)).size;out.stamp=/^"[a-z0-9]{4,}"$/.test(stamp);
    const time=async n=>(await (await file(at+'assets/'+n)).lastModified),was=await time('sra-look-ocean.jpg');await mk(drive,at+'assets/sra-look-ice.jpg','x'.repeat((await file(at+'assets/sra-look-ice.jpg')).size));await wait(30);
    await reread();out.reread=[$('lookSettings').checked,state()];pack('Shadow');out.kept=$('lookSettings').checked;await write();out.other=await prop('lookStamp')!==stamp;out.once=await time('sra-look-ocean.jpg')===was;out.mended=(await pixel(await file(at+'assets/sra-look-ice.jpg'))).slice(0,2);
    pack('Midnight');await write();out.again=await prop('lookStamp')===stamp;$('lookSettings').click();await write();out.gone=[await prop('settings'),await mine(),/"more"/.test(await text())];return out`);
  assert.equal(r.off,true);assert.deepEqual(r.plain,['false','""','[]','[]','""',[]]);assert.equal(r.result,'Menu look saved');assert.deepEqual(r.on,['true','false','"rings"']);assert.ok(r.stamp);
  assert.ok(r.themes.length>15,`${r.themes.length} themes`);assert.ok(r.size>3.4e6&&r.size<4.6e6,`the page says about 4 MB, it is ${r.size}`);assert.equal(r.files.length,r.themes.length);for(const [n,l] of r.themes){assert.equal(l.length,9,n);assert.ok(r.files.includes(l[5].replace('assets/','')),`${n} has no background`);assert.equal(l[7],false,n)}
  assert.equal(r.borders.length,10);assert.deepEqual(r.borders[0],['none','Off']);assert.equal(r.effects.length,17);assert.deepEqual(r.effects.at(-1),['none','No effect']);assert.deepEqual(r.reread,[true,'Midnight']);assert.equal(r.kept,true);assert.ok(r.other,'a new look has the old stamp');assert.ok(r.once,'a background was written again');assert.deepEqual(r.mended,[1280,1024]);assert.ok(r.again);assert.deepEqual(r.gone,['false',[],false]);
});
test('menu look: the menu grid is 2 x 2, 3 x 3, 3 x 4 or 4 x 4 in the preview, in the pages of step 4 and on the stick, and stays with another pack',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas');for(let i=1;i<=17;i++)await mk(drive,'ROMs/nes/Game '+String(i).padStart(2,'0')+'.nes','rom '+i);
    await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await reread();$('lookBox').open=true;$('order-nes').click();
    const buttons=()=>[...$('lookTiles').children],on=()=>buttons().filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.textContent.slice(0,5)).join(),grid=async n=>{const was=c.dataset.drawn;buttons().find(b=>+b.dataset.grid===n).click();await until(()=>c.dataset.drawn!==was)},cols=()=>$('orderPages').style.getPropertyValue('--cols');
    // The game at a place of the preview: a second click there says that it has no control picture.
    const at2=async(n,col,row,rows=n)=>{const b=c.getBoundingClientRect(),left=.028*1280,wide=1280-left-36,high=1024*.87-74-88;for(let i=0;i<2;i++){const was=c.dataset.drawn;$('toast').textContent='';c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:b.left+(left+(col+.5)*wide/n)*b.width/1280,clientY:b.top+(88+(row+.5)*high/rows)*b.height/1024}));await until(()=>c.dataset.drawn!==was)}await until(()=>$('toast').textContent);return $('toast').textContent.split(' gets')[0]};
    const qml=async()=>(await snapshot())[at+'theme.qml'],lines=q=>q.split('\\n').filter(l=>/^ *property int (cols|perPage):/.test(l)).map(l=>l.trim());
    // A tile with all it can have, a rating and "New" too: how many of its small parts reach past its edge or lie over each other.
    const crowded=()=>{for(const s of document.querySelectorAll('#orderPages .slot[data-key]')){const m=s.querySelector('.slot-meta');m.firstElementChild.insertAdjacentHTML('afterend','<span class="rating">★ 8.6</span>');m.insertAdjacentHTML('beforeend','<span class="new">New</span>')}
      let bad=0;for(const s of document.querySelectorAll('#orderPages .slot[data-key]')){const b=s.getBoundingClientRect(),all=[...s.querySelectorAll('.slot-meta>*,.slot-fav')].map(e=>e.getBoundingClientRect());bad+=all.filter((r,i)=>r.right>b.right||r.left<b.left||all.some((q,k)=>k>i&&r.left<q.right-.5&&q.left<r.right-.5&&r.top<q.bottom-.5&&q.top<r.bottom-.5)).length}return bad};out.crowded=[];
    out.off=[buttons().every(b=>b.disabled),on(),$('lookTilesNote').textContent];pack('Sunset');await shown();out.names=buttons().map(b=>[b.textContent,b.getAttribute('aria-label'),b.querySelectorAll('u').length]);out.three=[on(),pages(),cols()];out.end3=await at2(3,2,2);
    out.crowded.push(crowded());await grid(4);out.four=[on(),state(),pages(),cols(),$('lookTilesNote').textContent];out.crowded.push(crowded());out.end4=await at2(4,3,3);await grid(34);out.twelve=[on(),pages(),cols(),$('lookTilesNote').textContent];out.crowded.push(crowded());out.end34=await at2(3,2,3,4);await grid(2);out.two=[on(),pages(),cols()];out.crowded.push(crowded());out.end2=await at2(2,1,1);
    pack('Midnight');out.pack=[state(),on()];$('lookRandom').click();out.random=on();back('sun');out.back=on();pack('Sunset');await write();out.saved=[state(),lines(await qml()),/^\\/\\/ look: .*"grid":2,"band":\\{"on":false\\}\\}$/m.test(await qml())];await reread();out.reread=[state(),on(),pages().length];
    await grid(4);await write();out.saved4=lines(await qml());$('lookKit').click();out.kit=[on(),pages()[0],cols()];$('lookUndo').click();out.undo=[state(),on(),pages()[0]];
    await grid(34);await write();out.saved34=[lines(await qml()),/^\\/\\/ look: .*"grid":34,"band":\\{"on":false\\}\\}$/m.test(await qml())];await reread();out.reread34=[state(),on(),pages()[0]];
    await grid(3);await write();out.saved3=[lines(await qml()),/"grid":/.test(await qml())];
    await theme((await qml()).replace(/^(\\/\\/ look: .*)\\}$/m,'$1,"grid":7}'));await reread();out.damaged=on();return out`);
  assert.deepEqual(r.off,[true,'3 × 3','Click a theme pack to choose another grid.']);assert.deepEqual(r.names,[['2 × 2','2 by 2',4],['3 × 3','3 by 3',9],['3 × 4','3 by 4',12],['4 × 4','4 by 4',16]]);
  assert.deepEqual(r.three,['3 × 3',['9:9','9:9','9:2'],'3']);assert.deepEqual(r.four,['4 × 4','Sunset · changed',['16:16','16:4'],'4','16 games on a page, with small logos.']);assert.deepEqual(r.twelve,['3 × 4',['12:12','12:8'],'3','12 games on a page.']);assert.deepEqual(r.saved34,[['property int cols: 3','property int perPage: 12'],true]);assert.deepEqual(r.reread34,['Sunset','3 × 4','12:12']);assert.deepEqual(r.crowded,[0,0,0,0],'parts of a tile in step 4 do not fit');assert.deepEqual([r.end2,r.end3,r.end4,r.end34],['Game 01','Game 06','Game 13','Game 09'],'not the last game of the page');
  assert.deepEqual(r.two,['2 × 2',['4:4','4:4','4:4','4:4','4:4'],'2']);assert.deepEqual(r.pack,['Midnight · changed','2 × 2']);assert.equal(r.random,'2 × 2');assert.equal(r.back,'2 × 2');
  assert.deepEqual(r.saved,['Sunset',['property int cols: 2','property int perPage: 4'],true]);assert.deepEqual(r.reread,['Sunset','2 × 2',5]);assert.deepEqual(r.saved4,['property int cols: 4','property int perPage: 16']);
  assert.deepEqual(r.kit,['3 × 3','9:9','3'],'the default menu has 3 across');assert.deepEqual(r.undo,['Sunset','4 × 4','16:16']);assert.deepEqual(r.saved3,[['property int cols: 3','property int perPage: 9'],false]);assert.equal(r.damaged,'3 × 3');
});
test('menu look: an intro video is checked, written, turned off and on, and removed; a stick that is full keeps its menu',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${SOUND_HELPERS}const out={},bytes=b=>Uint8Array.from(atob(b),c=>c.charCodeAt(0)),good=new Blob([bytes('${FILM}')]),film=()=>file(at+'assets/sra-intro.mp4').then(async f=>[f.size,(await pixels(f)).join()],()=>null),real=FileSystemFileHandle.prototype.createWritable;
    const pixels=async f=>[...new Uint8Array(await f.arrayBuffer())],here=async()=>(await assets()).includes('sra-intro.mp4'),line=async()=>/string introVideo: "(.*)"/.exec((await snapshot())[at+'theme.qml'])[1],asks=()=>!$('introOverlay').classList.contains('hidden'),pick=async(n,b)=>{$('introStatus').textContent='';await give('introFile',[[n,b]]);await until(()=>$('introStatus').textContent);return $('introStatus').textContent};
    pack('Emerald');$('lookIntro').click();out.ask=[asks(),$('lookIntro').checked,state()];out.bad=[await pick('a.mp4',new Blob(['not a film'])),await pick('b.mp4',new Blob([bytes('${FILM_VP9}')]))];out.badOff=[$('lookIntro').checked,$('introFilm').classList.contains('hidden')];
    out.good=await pick('Start.mp4',good);out.on=[$('lookIntro').checked,$('introFilm').classList.contains('hidden'),$('introBtn').textContent];$('introCloseBtn').click();out.closed=asks();const before=(await snapshot())[at+'theme.qml'];
    FileSystemFileHandle.prototype.createWritable=function(...a){return this.name==='sra-intro.mp4'?Promise.reject(new Error('disk full')):real.apply(this,a)};out.full=await write();out.kept=(await snapshot())[at+'theme.qml']===before;out.waits=[state(),$('lookIntro').checked];FileSystemFileHandle.prototype.createWritable=real;
    out.write=await write();out.film=(await film())?.[1]===(await pixels(good)).join();out.line=await line();await reread();out.reread=[state(),$('lookIntro').checked,$('introBtn').textContent];pack('Sunset');$('lookIntro').click();await write();out.off=[await line(),await here()];await reread();$('lookIntro').click();out.again=[asks(),$('lookIntro').checked];await write();out.on2=await line();
    $('introBtn').click();await until(()=>/On this stick/.test($('introStatus').textContent));$('introRemoveBtn').click();out.removed=[$('lookIntro').checked,$('introNone').classList.contains('hidden'),state(),await here()];$('introCloseBtn').click();await write();out.gone=[await line(),await here(),state()];
    $('introBtn').click();await pick('Start.mp4',good);$('lookUndo').click();out.undo=[$('lookIntro').checked,state()];await pick('Start.mp4',good);$('introCloseBtn').click();await write();out.back=await here();$('lookKit').click();await write();out.end=await assets();return out`);
  assert.deepEqual(r.ask,[true,false,'Emerald · changed']);assert.deepEqual(r.bad,['That file is not an MP4 video.','The cabinet cannot play this kind of video. Save it as an MP4 with H.264 video.']);assert.deepEqual(r.badOff,[false,true]);
  assert.match(r.good,/^Start\.mp4, not written yet · /);assert.deepEqual(r.on,[true,false,'Video…']);assert.equal(r.closed,false);assert.deepEqual(r.full,['The menu look could not be written','disk full']);assert.ok(r.kept);assert.deepEqual(r.waits,['Emerald · changed',true]);
  assert.equal(r.write[0],'Menu look saved',r.write[1]);assert.ok(r.film);assert.equal(r.line,'assets/sra-intro.mp4');assert.deepEqual(r.reread,['Emerald',true,'Video…']);assert.deepEqual(r.off,['',true]);assert.deepEqual(r.again,[false,true]);assert.equal(r.on2,'assets/sra-intro.mp4');
  assert.deepEqual(r.removed,[false,false,'Sunset · changed',true]);assert.deepEqual(r.gone,['',false,'Sunset']);assert.deepEqual(r.undo,[false,'Sunset']);assert.ok(r.back);assert.deepEqual(r.end,['accept.wav','back.wav','menu_bg_music.mp3','navigation.wav']);
});
test('Genesis games on the USB: only in step 4, with their emulators folded under the Genesis tab',async()=>{
  await usb();const r=await run(`const roms=await drive.getDirectoryHandle('ROMs',{create:true}),md=await roms.getDirectoryHandle('megadrive',{create:true}),nes=await roms.getDirectoryHandle('nes',{create:true});
    await put(md,'metadata.pegasus.txt',${JSON.stringify(MD_HEAD)});await put(md,'Sonic.md','rom');await put(md,'Hog.md','rom');await put(nes,'metadata.pegasus.txt',${JSON.stringify(kitHead('NES','nes','05','nes','fceumm'))});await put(nes,'A.nes','rom');
    let k=drive;for(const n of ['cabinet-kit','cores'])k=await k.getDirectoryHandle(n,{create:true});await put(k,'picodrive_libretro_android.so','core');
    const see=i=>$(i).checkVisibility(),line=()=>$('genesisFound').textContent,out={};
    $('usbBtn').click();await until(()=>$('order-megadrive')&&$('order-nes')&&document.querySelector('.genesis-row'));await wait(300);
    out.step3=[...document.querySelectorAll('#tabs .tab')].length+' | '+see('pickArea')+' | '+$('pickEmpty').innerText;
    $('order-megadrive').click();out.md=[see('genesisPanel'),$('step4').contains($('genesisPanel')),see('genesisList'),line()];
    $('genesisPanel').querySelector('summary').click();await wait(50);out.open=see('genesisList');const s=document.querySelector('.genesis-row[data-file="Hog.md"] select');s.value='pico';s.dispatchEvent(new Event('change'));out.changed=[line(),$('genesisSaveBtn').disabled];
    $('order-nes').click();out.nes=see('genesisPanel');$('order-favorites').click();out.fav=see('genesisPanel');$('order-megadrive').click();out.kept=[line(),see('genesisList')];
    $('genesisSaveBtn').click();await until(()=>/1 game on PicoDrive/.test($('toast').textContent));await wait(200);out.saved=[line(),$('genesisSaveBtn').disabled];return out`);
  assert.match(r.step3,/^0 \| false \| No games yet\s*Add a folder or an online collection in step 2/);
  assert.deepEqual(r.md,[true,true,false,'All 2 on Genesis Plus GX (default)']);assert.equal(r.open,true);
  assert.deepEqual(r.changed,['1 on PicoDrive · 1 on Genesis Plus GX · saved when you write',false]);assert.deepEqual([r.nes,r.fav],[false,false]);
  assert.deepEqual(r.kept,['1 on PicoDrive · 1 on Genesis Plus GX · saved when you write',true]);assert.deepEqual(r.saved,['1 on PicoDrive · 1 on Genesis Plus GX',true]);
});
test('Genesis emulators: Write to USB saves them too, alone or with the menu order, and keeps them when it stops',async()=>{
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}const md=await (await drive.getDirectoryHandle('ROMs',{create:true})).getDirectoryHandle('megadrive',{create:true});
    await put(md,'metadata.pegasus.txt',${JSON.stringify(MD_HEAD)});for(const n of ['Alpha.md','Bravo.md','Hog.md'])await put(md,n,'rom');
    let k=drive;for(const n of ['cabinet-kit','cores'])k=await k.getDirectoryHandle(n,{create:true});await put(k,'picodrive_libretro_android.so','core');
    const line=()=>$('genesisFound').textContent,pick=(f,v)=>{const s=document.querySelector('.genesis-row[data-file="'+f+'"] select');s.value=v;s.dispatchEvent(new Event('change'))},text=async()=>(await (await md.getFileHandle('metadata.pegasus.txt')).getFile()).text(),on=async()=>(await text()).split(/\\r?\\n[ \\t]*\\r?\\n/).filter(b=>b.includes('picodrive_libretro')&&/^game:/m.test(b)).map(b=>/^file: (.+?)\\r?$/m.exec(b)?.[1]).sort();
    const save=async()=>{$('writeBtn').click();await wait(50);await until(written);return result()},sum=()=>[...$('writeSummary').querySelectorAll('td')].map(t=>t.textContent).join(' | '),out={};
    $('usbBtn').click();await until(()=>$('order-megadrive')&&document.querySelectorAll('.genesis-row').length===3);await wait(300);$('order-megadrive').click();out.start=[$('writeBtn').disabled,$('orderDirty').classList.contains('hidden')];
    pick('Hog.md','pico');out.picked=[$('writeBtn').disabled,$('orderDirty').classList.contains('hidden'),sum(),line()];
    pick('Hog.md','gpgx');out.undone=[$('writeBtn').disabled,$('orderDirty').classList.contains('hidden')];
    pick('Hog.md','pico');out.alone=await save();out.on1=await on();out.line1=line();out.after=$('writeBtn').disabled;
    drag('Hog','Alpha');out.want=slots();pick('Bravo.md','pico');pick('Hog.md','gpgx');out.sum=sum();out.both=await save();out.on2=await on();out.text2=await text();out.slots=slots();
    pick('Alpha.md','pico');const real=FileSystemFileHandle.prototype.createWritable;FileSystemFileHandle.prototype.createWritable=function(...a){return this.name==='metadata.pegasus.txt'?Promise.reject(new Error('stick pulled out')):real.apply(this,a)};
    out.fail=await save();FileSystemFileHandle.prototype.createWritable=real;out.kept=[line(),$('writeBtn').disabled,await on()];out.again=await save();out.on3=await on();return out`);
  assert.deepEqual(r.start,[true,true]);assert.deepEqual(r.picked,[false,false,'Emulator: 1 Genesis game | only the menu lists and pictures change','1 on PicoDrive · 2 on Genesis Plus GX · saved when you write'],JSON.stringify(r));assert.deepEqual(r.undone,[true,true]);
  assert.equal(r.alone[0],'Emulators saved');assert.match(r.alone[1],/^Genesis choices saved: 1 game on PicoDrive\./);assert.deepEqual(r.on1,['Hog.md']);assert.equal(r.line1,'1 on PicoDrive · 2 on Genesis Plus GX');assert.equal(r.after,true);
  assert.match(r.sum,/Menu order: the emulator of 2 Genesis games, Genesis/);assert.equal(r.both[0],'Menu order saved');assert.deepEqual(r.on2,['Bravo.md'],r.text2);assert.deepEqual(r.slots,r.want,'the menu order is kept');
  assert.match(r.fail.join(' '),/could not be written.*stick pulled out/);assert.deepEqual(r.kept,['2 on PicoDrive · 1 on Genesis Plus GX · saved when you write',false,['Bravo.md']]);assert.deepEqual([r.again[0],r.on3.sort()],['Emulators saved',['Alpha.md','Bravo.md']]);
});
// One Arcade menu for every arcade emulator, and menus the user makes.
const ARC_FB=kitHead('Arcade (FinalBurn Neo)','fbneo','06','zip, 7z','fbneo'),ARC_MAME=kitHead('Arcade (MAME 2003-Plus)','mame','05','zip','mame2003_plus'),SONIC_HEAD='collection: Sonic Arcade\nshortname: sonic\nsort-by: 00\nextensions: 1up\n\ngame: Sonic Arcade\nfile: Sonic Arcade.1up\n';
const arcPart=(name,...games)=>`\n# SonicRetroARCH arcade start: x\ncollection: ${name}\n${games.map(([t,f,n,m])=>`\ngame: ${t}\nfile: ${f}\nsort-by: ${n}\ndeveloper: ${m}\nrelease: 1982\n`).join('')}\n# SonicRetroARCH arcade end\n`;
const ARC_FILES={'ROMs/sonic/metadata.pegasus.txt':SONIC_HEAD,'ROMs/sonic/Sonic Arcade.1up':'','ROMs/fbneo/metadata.pegasus.txt':ARC_FB+arcPart('Arcade (FinalBurn Neo)',['Alpha','alpha.zip','0001','Capcom'],['Defender','defender.zip','0002','Williams']),'ROMs/fbneo/alpha.zip':'a','ROMs/fbneo/defender.zip':'d',
  'ROMs/mame/metadata.pegasus.txt':ARC_MAME+arcPart('Arcade (MAME 2003-Plus)',['Joust','joust.zip','0001','Williams']),'ROMs/mame/joust.zip':'j','ROMs/nes/metadata.pegasus.txt':kitHead('NES','nes','07','nes','fceumm'),'ROMs/nes/Bravo.nes':'B','ROMs/megadrive/metadata.pegasus.txt':MD_HEAD,'ROMs/megadrive/Hog.md':'H','cabinet-kit/cores/picodrive_libretro_android.so':'c'};
const ARC_HELPERS=`const open=async f=>{$('order-'+f).click();await wait(50)},labels=()=>[...document.querySelectorAll('#orderPages .sys')].map(x=>x.textContent),meta=async f=>(await snapshot())['ROMs/'+f+'/metadata.pegasus.txt'],sum=()=>[...$('writeSummary').querySelectorAll('td')].map(t=>t.textContent).join(' | ');`;
// What Pegasus makes of the menu lists: a small copy of its rules (PegasusMetadata.cpp, PegasusFilter.cpp and SearchContext.cpp of the kit's version c3462e68).
function pegasus(files,order){
  const colls=new Map(),games=new Map(),filters=[];
  for(const path of order){
    const dir=path.slice(0,path.lastIndexOf('/')),all=[];let coll=null,game=null,key='';if(!files[path])continue;
    const set=(k,v,first)=>{
      if(k==='collection'){coll=colls.get(v)||{name:v,short:v.toLowerCase(),sort:v,launch:'',games:new Set()};colls.set(v,coll);all.push(coll);filters.push({coll,dir,exts:[],ignore:[]});game=null}
      else if(k==='game'){game={title:v,sort:v,launch:'',path:null};for(const c of all){c.games.add(game);game.launch||=c.launch}}
      else if(game){if(k==='file'&&!games.has(`${dir}/${v}`)&&files[`${dir}/${v}`]!=null){game.path=`${dir}/${v}`;games.set(game.path,game)}else if(k==='launch')game.launch=first?v:`${game.launch} ${v}`;else if(/^sort[-_]?by$/.test(k))game.sort=v}
      else if(k==='launch')coll.launch=first?v:`${coll.launch} ${v}`;else if(k==='shortname')coll.short=v;else if(/^sort[-_]?by$/.test(k))coll.sort=v;
      else if(/^extensions?$/.test(k))filters.at(-1).exts.push(...v.split(',').map(x=>x.trim()));else if(/^ignore-files?$/.test(k)&&v)filters.at(-1).ignore.push(`${dir}/${v}`);
    };
    for(const raw of files[path].split(/\r?\n/)){if(!raw.trim()||raw.startsWith('#'))continue;const m=/^([^\s:][^:]*):\s*(.*)$/.exec(raw);if(m){key=m[1].toLowerCase();if(m[2])set(key,m[2].trim(),true)}else if(/^\s/.test(raw))set(key,raw.trim(),false)}
  }
  for(const f of filters)for(const p of Object.keys(files))if(p.startsWith(`${f.dir}/`)&&!p.slice(f.dir.length+1).includes('/')&&f.exts.includes(p.split('.').pop())&&!f.ignore.includes(p)){
    let g=games.get(p);if(!g){g={title:p.split('/').pop().replace(/\.[^.]*$/,''),launch:f.coll.launch,path:p};g.sort=g.title;games.set(p,g)}f.coll.games.add(g)}
  const by=(a,b)=>a.sort.localeCompare(b.sort,'en')||0;
  return [...colls.values()].map(c=>({...c,games:[...c.games].filter(g=>g.path).sort(by)})).filter(c=>c.games.length).sort(by);
}
const lists=s=>Object.keys(s).filter(k=>/(^|\/)(.+\.)?metadata\.pegasus\.txt$/.test(k)),core=g=>/(\w+)_libretro/.exec(g.launch)?.[1]||g.launch;
test('arcade: the games of every arcade emulator are one Arcade menu with one order, and each starts in its own emulator',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${ARC_HELPERS}for(const [p,b] of Object.entries(${JSON.stringify(ARC_FILES)}))await mk(drive,p,b);await reread();
    const out={before:await snapshot(),tabs:otabs(),sys:sys(),off:$('writeBtn').disabled,sum:sum()};await open('arcade');out.slots=slots();out.labels=labels();
    drag('Joust','Alpha');out.moved=[slots(),otabs()[0],sum()];out.result=await write();out.after=await snapshot();await open('arcade');out.read=[slots(),$('writeBtn').disabled,$('orderDirty').classList.contains('hidden')];
    // Another place in the systems order goes to every arcade folder.
    {const l=$('order-arcade');l.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true}));out.focus=document.activeElement.dataset.folder}out.sys2=sys();out.result2=await write();out.after2=await snapshot();
    // A zip copied by hand is not on the cabinet until the next write.
    await mk(drive,'ROMs/fbneo/zookeeper.zip','z');out.hand=await snapshot();await reread();await open('arcade');out.found=[slots(),$('writeBtn').disabled,sum()];out.result3=await write();out.after3=await snapshot();
    // Without a second arcade emulator there is nothing to join, so nothing waits. A write for something else joins it all the same.
    for(const f of ['ROMs/fbneo/metadata.pegasus.txt'])await mk(drive,f,${JSON.stringify(ARC_FILES['ROMs/fbneo/metadata.pegasus.txt'])});const mame=await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('mame');await mame.removeEntry('joust.zip');await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('fbneo')).removeEntry('zookeeper.zip');await reread();
    out.one=[otabs(),$('writeBtn').disabled];await open('arcade');out.one.push(slots(),labels());await open('nes');slot('Bravo').querySelector('.slot-fav').click();out.result4=await write();out.after4=await snapshot();return out`);
  assert.deepEqual(r.tabs.map(t=>t.replace(/\d.*$/,'')),['Genesis','Arcade','NES']);assert.deepEqual(r.sys,['Sonic Arcade (built-in)','Genesis','Arcade','NES']);assert.equal(r.off,false,'joining the split menus waits for a write');assert.match(r.sum,/all arcade games in one Arcade menu/);
  assert.deepEqual(r.slots,['Alpha','Defender','Joust']);assert.deepEqual(r.labels,['FinalBurn Neo','FinalBurn Neo','MAME 2003-Plus']);assert.deepEqual(r.moved[0],['Joust','Alpha','Defender']);assert.equal(r.moved[1],'Genesis1');assert.match(r.moved[2],/Menu order: Arcade/);
  assert.equal(r.result[0],'Menu order saved');assert.match(r.result[1],/^Menu order saved for Arcade\./);
  const FB=r.after['ROMs/fbneo/metadata.pegasus.txt'],MA=r.after['ROMs/mame/metadata.pegasus.txt'];
  assert.ok(FB.startsWith(joinedHead(ARC_FB,'05')),FB);assert.ok(MA.startsWith(joinedHead(ARC_MAME)),MA);assert.match(MA,/file: joust\.zip\nsort-by: 0001/);assert.match(FB,/file: alpha\.zip\nsort-by: 0002/);assert.match(FB,/file: defender\.zip\nsort-by: 0003/);
  assert.deepEqual(changed(r.before,r.after),['ROMs/fbneo/metadata.pegasus.txt','ROMs/mame/metadata.pegasus.txt']);assert.deepEqual(r.read,[['Joust','Alpha','Defender'],true,true]);
  // Pegasus reads the folders in any order: the games and their emulators are the same.
  assert.deepEqual(pegasus(r.before,lists(r.before)).map(c=>c.name),['Sonic Arcade','Sega Mega Drive','Arcade (MAME 2003-Plus)','Arcade (FinalBurn Neo)','NES'],'before, the arcade games are two systems');
  for(const order of [lists(r.after),lists(r.after).reverse()]){const p=pegasus(r.after,order),a=p.find(c=>c.name==='Arcade');
    assert.deepEqual(p.map(c=>c.name),['Sonic Arcade','Sega Mega Drive','Arcade','NES']);assert.equal(a.short,'arcade');assert.deepEqual(a.games.map(g=>`${g.title} ${core(g)}`),['Joust mame2003_plus','Alpha fbneo','Defender fbneo'])}
  assert.deepEqual(r.sys2,['Sonic Arcade (built-in)','Genesis','NES','Arcade']);assert.equal(r.focus,'arcade');assert.match(r.result2[1],/Order of the systems saved: Sonic Arcade \(built-in\), Genesis, NES, Arcade\./);for(const f of ['fbneo','mame'])assert.match(r.after2[`ROMs/${f}/metadata.pegasus.txt`],/\nsort-by: 03\n/);
  assert.equal(pegasus(r.hand,lists(r.hand)).find(c=>c.name==='Arcade').games.length,3,'a zip without an entry could start in the wrong emulator');
  assert.deepEqual(r.found[0],['Joust','Alpha','Defender','zookeeper']);assert.equal(r.found[1],false);assert.match(r.found[2],/1 arcade game found on the USB/);
  for(const order of [lists(r.after3),lists(r.after3).reverse()])assert.deepEqual(pegasus(r.after3,order).find(c=>c.name==='Arcade').games.map(g=>`${g.title} ${core(g)}`),['Joust mame2003_plus','Alpha fbneo','Defender fbneo','zookeeper fbneo']);
  assert.ok(r.one[1],'one arcade emulator: nothing waits');assert.deepEqual(r.one.slice(2),[['Alpha','Defender'],[]]);assert.ok(r.after4['ROMs/fbneo/metadata.pegasus.txt'].startsWith('collection: Arcade\nshortname: arcade\n'));
});
test('own menus: made with a name and ticked games of any system, ordered, written, read back, renamed, emptied and deleted',async()=>{
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}${ARC_HELPERS}for(const [p,b] of Object.entries(${JSON.stringify(ARC_FILES)}))await mk(drive,p,b);await reread();
    const box=()=>[...$('menuGames').querySelectorAll('label')].map(l=>l.querySelector('span').childNodes[0].textContent+(l.querySelector('input').checked?' x':'')),shown=()=>!$('menuOverlay').classList.contains('hidden'),find=async v=>{type('menuFind',v);await wait(30)},tickOne=t=>[...$('menuGames').querySelectorAll('label')].find(l=>l.textContent.startsWith(t)).querySelector('input').click(),bad=()=>$('menuError').classList.contains('hidden')?'':$('menuError').textContent;
    const out={};btn('menuNewBtn');out.all=box();out.info=$('menuGames').querySelector('label small').textContent;btn('menuSaveBtn');out.noname=[shown(),bad()];
    out.taken=[];for(const n of ['Arcade','nes','GENESIS','Sega Mega Drive','favorites','Sonic Arcade']){type('menuName',n);btn('menuSaveBtn');out.taken.push(shown()&&!!bad())}
    type('menuName','  Williams   games ');await find('williams');out.found=box();btn('menuAllBtn');await find('hog');tickOne('Hog');await find('');out.count=$('menuCount').textContent;tick('menuTicked',true);out.ticked=box();btn('menuSaveBtn');
    out.made=[shown(),slots(),labels(),otabs(),sum(),$('writeBtn').disabled,sys()];drag('Hog','Defender');out.order=slots();
    btn('menuNewBtn');type('menuName','Empty one');btn('menuSaveBtn');out.emptyHelp=$('orderHelp').textContent;out.result=await write();out.after=await snapshot();out.keptEmpty=otabs();
    await open('menu-williams-games');out.read=slots();
    // An emulator change of a Genesis game goes to the menu's start command too.
    const s=document.querySelector('.genesis-row[data-file="Hog.md"] select');s.value='pico';s.dispatchEvent(new Event('change'));$('genesisSaveBtn').click();await until(()=>/Genesis choices saved/.test($('toast').textContent));await wait(200);out.pico=await snapshot();
    // Another name, one game less, first in the systems order.
    await open('menu-williams-games');btn('menuEditBtn');out.edit=[$('menuTitle').textContent,$('menuName').value];type('menuName','Classics');btn('menuSaveBtn');pick('Joust');out.takeBtn=[$('orderRemoveBtn').textContent,$('orderRemoveBtn').disabled];btn('orderRemoveBtn');out.less=slots();
    sysDrag('menu-williams-games',0);out.result2=await write();out.after2=await snapshot();
    // A game deleted from the USB leaves the menu. Then the menu goes, and its games stay.
    await open('arcade');pick('Defender');btn('orderRemoveBtn');await wait(100);let stop=answer([true]);out.result3=await write();stop();out.after3=await snapshot();
    await open('menu-williams-games');stop=answer([true]);btn('menuDropBtn');await wait(200);stop();out.drop=[titles.at(-1),otabs().some(t=>/Classics/.test(t)),sum()];out.result4=await write();out.after4=await snapshot();return out`);
  const FILE='ROMs/sonic/sra-menu-williams-games.metadata.pegasus.txt',menu=(s,n)=>pegasus(s,lists(s)).find(c=>c.name===n);
  assert.deepEqual(r.all,['Alpha','Bravo','Defender','Hog','Joust']);assert.equal(r.info,'Arcade · Capcom · 1982');assert.deepEqual(r.noname,[true,'Give the menu a name.']);assert.deepEqual(r.taken,Array(6).fill(true),'a name of another menu');
  assert.deepEqual(r.found,['Defender','Joust']);assert.equal(r.count,'3 games ticked');assert.deepEqual(r.ticked,['Defender x','Hog x','Joust x']);
  assert.equal(r.made[0],false);assert.deepEqual(r.made[1],['Defender','Hog','Joust']);assert.deepEqual(r.made[2],['Arcade','Genesis','Arcade']);assert.equal(r.made[3].at(-1),'Williams games3 · changed');assert.match(r.made[4],/Williams games/);assert.equal(r.made[5],false);assert.equal(r.made[6].at(-1),'Williams games');
  assert.deepEqual(r.order,['Hog','Defender','Joust']);assert.match(r.emptyHelp,/No games in this menu yet/);assert.match(r.result[1],/Williams games saved: 3 games\./);assert.ok(r.keptEmpty.some(t=>/^Empty one0/.test(t)),'the menu without games was forgotten');assert.ok(!Object.keys(r.after).some(k=>/empty-one/.test(k)));
  assert.deepEqual(menu(r.after,'Williams games').games.map(g=>`${g.title} ${core(g)}`),['Hog genesis_plus_gx','Defender fbneo','Joust mame2003_plus']);assert.deepEqual(pegasus(r.after,lists(r.after)).map(c=>c.name),['Sonic Arcade','Sega Mega Drive','Arcade','NES','Williams games']);
  // The start command leads from the stand-in to the game itself.
  for(const g of menu(r.after,'Williams games').games){const rel=/\{file\.dir\}\/([^ "]+)/.exec(g.launch)[1],at=g.path.split('/').slice(0,-1);for(const p of rel.split('/'))p==='..'?at.pop():at.push(p);assert.ok(at.join('/') in r.after,at.join('/'));assert.equal(g.path.split('/').at(-2),'sra-favorites','the menu look knows a stand-in by its folder')}
  assert.deepEqual(menu(r.after,'Arcade').games.length,3,'the games stay in their own menu');assert.deepEqual(r.read,['Hog','Defender','Joust']);assert.equal(core(menu(r.pico,'Williams games').games[0]),'picodrive');
  assert.deepEqual(r.edit,['Games in Williams games','Williams games']);assert.deepEqual(r.takeBtn,['Take out of menu',false]);assert.deepEqual(r.less,['Hog','Defender']);assert.match(r.result2[1],/Classics saved: 2 games\./);
  assert.deepEqual(pegasus(r.after2,lists(r.after2)).map(c=>c.name),['Classics','Sonic Arcade','Sega Mega Drive','Arcade','NES']);assert.deepEqual(Object.keys(r.after2).filter(k=>/sra-menu/.test(k)).sort(),[FILE,'ROMs/sonic/sra-menu-williams-games/','ROMs/sonic/sra-menu-williams-games/sra-favorites/','ROMs/sonic/sra-menu-williams-games/sra-favorites/fbneo - defender.zip.fav','ROMs/sonic/sra-menu-williams-games/sra-favorites/megadrive - Hog.md.fav']);
  assert.ok(!('ROMs/fbneo/defender.zip' in r.after3));assert.deepEqual(menu(r.after3,'Classics').games.map(g=>g.title),['Hog']);
  assert.equal(r.drop[0],'Delete the menu Classics?');assert.equal(r.drop[1],false);assert.match(r.drop[2],/Classics \(deleted\)/);assert.match(r.result4[1],/The Classics menu was removed\. The games are still in their own menus\./);
  assert.deepEqual(Object.keys(r.after4).filter(k=>/sra-menu/.test(k)),[]);assert.ok('ROMs/megadrive/Hog.md' in r.after4&&'ROMs/mame/joust.zip' in r.after4);
});
test('arcade emulators: under the Arcade tab each game on the USB can get another emulator that plays its zip; saved with Write to USB',async()=>{
  const L=structuredClone(LISTS);L.fbneo.games.both=game('Both Game',[crc('ROM 2')]);L.mame2003plus.games.both=game('Both Game',[crc('ROM 2')],{i:[2,2,'joy8way']});L.fbneo.games.kid=game('Kid',[crc('ROM 3')]);L.mame2003plus.games.kid=game('Kid',[crc('ROM 3'),'*'+crc('PARENT')],{c:'dad',o:'dad',i:[2,2,'joy8way']});L.mame2003plus.games.dad=game('Dad',[crc('PARENT')]);
  await usb();const r=await run(`${arcadeSetup(L)}${MK}${ARRANGE_HELPERS}${ARC_HELPERS}await serveKit(await make(${JSON.stringify({...BASEKIT,'cabinet-kit/cores/genesis_plus_gx_libretro_android.so':'c','cabinet-kit/cores/picodrive_libretro_android.so':'c'})}));let stop=answer([]);
    for(const [p,f] of Object.entries({'fbneo/both':{'2.bin':'ROM 2'},'fbneo/kid':{'3.bin':'ROM 3'},'fbneo/goodfb':${JSON.stringify(ROMS.goodfb)},'mame/robotron':${JSON.stringify(ROMS.robotron)}}))await mk(drive,'ROMs/'+p+'.zip',await make(f));await reread();
    const P=$('arcadeEmuPanel'),row=n=>document.querySelector('.arcade-emu-row[data-id$="/'+n+'.zip"]'),opts=n=>[...row(n).querySelector('select').options].map(o=>(o.disabled?'x ':'')+o.textContent),set=(n,v)=>{const s=row(n).querySelector('select');s.value=v;s.dispatchEvent(new Event('change'))},found=()=>$('arcadeEmuFound').textContent,ready=()=>until(()=>row('both')&&!/Checking/.test($('arcadeEmuInfo').textContent)),tag=t=>slot(t).querySelector('.sys')?.textContent,panel=async()=>{const d=await (await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle('fbneo')).getDirectoryHandle('media')).getDirectoryHandle('both');return new Uint8Array(await (await (await d.getFileHandle('panel.png')).getFile()).arrayBuffer()).join()};
    // The first write joins the menus and makes the control pictures.
    await write();await open('arcade');const out={emus:$('usbInfo').textContent,vis:P.checkVisibility(),closed:!P.open,line:found(),none:row('both')};slot('Both Game').querySelector('.slot-fav').click();await write();const pic1=await panel(),first=await snapshot();
    await open('arcade');P.open=true;await ready();out.both=opts('both');out.kid=opts('kid');out.good=opts('goodfb');out.robo=opts('robotron');
    set('both','mame2003plus');out.after=[found(),sum(),tag('Both Game'),tag('Good Game'),$('writeBtn').disabled,!$('orderDirty').classList.contains('hidden')];set('both','fbneo');out.undone=[/saved when/.test(found()),$('writeBtn').disabled];
    set('robotron','fbneo');out.note=row('robotron').querySelector('small').textContent;set('robotron','mame2003plus');
    // Writing stops: the choice stays. Then it is saved.
    set('both','mame2003plus');const real=FileSystemFileHandle.prototype.createWritable;FileSystemFileHandle.prototype.createWritable=function(...a){return this.name==='metadata.pegasus.txt'?Promise.reject(new DOMException('In use','NoModificationAllowedError')):real.call(this,...a)};out.stopped=await write();FileSystemFileHandle.prototype.createWritable=real;await open('arcade');out.kept=found();
    out.result=await write();out.s=await snapshot();out.pic=await panel()!==pic1;out.changed=Object.keys({...first,...out.s}).filter(k=>first[k]!==out.s[k]).sort();await open('arcade');await ready();out.read=[found(),row('both').querySelector('select').value,$('writeBtn').disabled];
    // The order can change and the emulator stays; the stick check uses the game's own emulator. Then back to the folder's.
    drag('Robotron','Both Game');await write();out.moved=await snapshot();$('checkBtn').click();await until(()=>!$('checkResult').classList.contains('hidden'));out.check=$('checkResult').textContent;
    await open('arcade');await ready();set('both','fbneo');out.result2=await write();out.back=await snapshot();
    // A game picked in step 3 is in the list too, with step 3's choice.
    await open('arcade');await ready();choose('neogame');await wait(100);out.picked=[row('neogame').querySelector('small').textContent,opts('neogame')];stop();return out`);
  assert.equal(r.emus,'FinalBurn Neo, MAME 2003-Plus, Genesis Plus GX, PicoDrive.');assert.ok(r.vis);assert.ok(r.closed);assert.equal(r.line,'3 on FinalBurn Neo · 1 on MAME 2003-Plus');assert.equal(r.none,null,'the zips are read only when the list is opened');
  assert.deepEqual(r.both,['FinalBurn Neo','MAME 2003-Plus','x MAME 2010 (not in the MAME 2010 list)']);assert.equal(r.kid[1],'x MAME 2003-Plus (needs dad.zip for MAME 2003-Plus)');assert.deepEqual(r.good,['FinalBurn Neo','x MAME 2003-Plus (not in the MAME 2003-Plus list)','x MAME 2010 (MAME 2010 is not on this USB)']);assert.deepEqual(r.robo.slice(0,2),['FinalBurn Neo','MAME 2003-Plus']);
  assert.deepEqual(r.after,['2 on FinalBurn Neo · 2 on MAME 2003-Plus · saved when you write','Emulator: 1 arcade game | only the menu lists and pictures change','MAME 2003-Plus','FinalBurn Neo',false,true]);assert.deepEqual(r.undone,[false,true]);assert.match(r.note,/Player 2's stick does not aim in FinalBurn Neo/);
  assert.equal(r.stopped[0],'Writing stopped partway');assert.match(r.kept,/2 on MAME 2003-Plus · saved when you write/);
  assert.equal(r.result[0],'Emulators saved',r.result[1]);assert.match(r.result[1],/Emulator saved for 1 arcade game\./);assert.ok(r.pic,'the control picture still names the old emulator');
  const all=s=>pegasus(s,lists(s)),of=(s,m)=>Object.fromEntries(all(s).find(c=>c.name===m).games.map(g=>[g.title,core(g)])),block=s=>s['ROMs/fbneo/metadata.pegasus.txt'].split('\n\n').find(b=>/file: both\.zip/.test(b));
  assert.deepEqual(of(r.s,'Arcade'),{'Both Game':'mame2003_plus','Good Game':'fbneo',Kid:'fbneo',Robotron:'mame2003_plus'});assert.deepEqual(of(r.s,'Favorites'),{'Both Game':'mame2003_plus'},'the favorite starts the same emulator');assert.deepEqual(all(r.s).find(c=>c.name==='Arcade').games.find(g=>g.title==='Both Game').path,'ROMs/fbneo/both.zip');
  assert.deepEqual(r.changed.filter(k=>!/sra-favorites/.test(k)),['ROMs/fbneo/media/both/panel.png','ROMs/fbneo/metadata.pegasus.txt'],'something else changed');assert.deepEqual(r.read,['2 on FinalBurn Neo · 2 on MAME 2003-Plus','mame2003plus',true]);
  assert.match(block(r.moved),/sort-by: \d+\n(.+\n)*launch: am start\n {2}-e LIBRETRO \S+mame2003_plus/);assert.equal(of(r.moved,'Arcade')['Both Game'],'mame2003_plus');assert.doesNotMatch(r.check,/do(es)? not match|misses a file/);
  assert.match(r.result2[1],/Emulator saved for 1 arcade game/);assert.doesNotMatch(block(r.back),/launch:/);assert.equal(of(r.back,'Arcade')['Both Game'],'fbneo');assert.equal(of(r.back,'Favorites')['Both Game'],'fbneo');
  assert.match(r.picked[0],/new, picked in step 3/);assert.equal(r.picked[1][0],'FinalBurn Neo');
});
// The page is short until there is something to do: a step that cannot be used yet is one line.
test('layout: steps 3 to 6 are one line until they can be used, and the arcade list details are folded',async()=>{
  await usb();const r=await run(`const w=()=>[3,4,5,6].map(n=>+$('step'+n).classList.contains('waiting')).join(''),seen=e=>e.checkVisibility(),note=n=>$('step'+n).querySelector('.wait-note'),out={};await wait(150);
    out.start=[w(),seen($('pickEmpty')),seen(note(3)),note(3).textContent,seen($('writeBtn')),note(5).textContent,note(6).textContent];
    out.offline=[$('listsBox').open,$('listsShort').textContent,seen($('listsStatus'))];
    ${arcadeSetup()}await wait(150);out.lists=[$('listsBox').open,$('listsShort').textContent,seen($('listsStatus')),seen($('readyCount')),$('readyCount').textContent];
    out.folder=[w(),seen($('pickArea')),seen(note(3))];
    out.head=[$('step2').querySelector('.step-head .right'),!!$('addFolderBtn').closest('.step-body'),getComputedStyle($('logoQuery')).borderRadius];
    await serveKit(await make(${JSON.stringify(BASEKIT)}));$('usbBtn').click();await until(()=>!$('step6').classList.contains('waiting')&&document.querySelector('.old-kit'));await wait(400);
    out.usb=[w(),note(5).textContent,seen(note(5)),seen($('writeBtn'))];
    const old=document.querySelector('.old-kit'),guide=$('setupGuide');guide.open=false;out.old=[old.tagName,old.textContent,guide.open];old.click();out.guide=[guide.open,seen($('setupSteps')),$('setupTitle').textContent];return out`);
  assert.deepEqual(r.start,['1111',false,true,'Add a folder or an online collection in step 2 to see your games here.',false,'Choose the USB stick in step 1 first.','Choose the USB stick in step 1 and pick games in step 3 first.']);
  assert.deepEqual(r.offline,[true,'need a look',true],'a list that could not be loaded opens the details');
  assert.deepEqual(r.lists,[false,'3 ready',false,true,'Cabinet Ready: 3 ARCADE Games!'],'the details close again when the lists are there');
  assert.deepEqual(r.folder,['0111',true,false]);assert.deepEqual(r.head,[null,true,'10px'],'the folder buttons are under the title, and the logo search box looks like the other boxes');
  assert.deepEqual(r.usb,['0110','This stick has no Pegasus menu whose look can be changed.',true,true]);
  assert.deepEqual(r.old,['BUTTON','Out of date: version 1.3 is out',false]);assert.deepEqual(r.guide,[true,true,'How to update Pegasus']);
});
test('menu look: game stats are chosen one by one, turn the side panel on, show in the preview, and start again at zero',async()=>{
  const page=readFileSync('app/index.html','utf8').replace(/\r\n/g,'\n'),{statText}=new Function(page.slice(page.indexOf('// Game stats: from here'),page.indexOf('// End of the game stats.'))+'return {statText}')();
  assert.deepEqual([0,59,60,3599,3600,12000,359999,360000].map(s=>statText('time',[1,s,1])),['< 1 m','< 1 m','1 m','59 m','1 h 0 m','3 h 20 m','99 h 59 m','100 h']);
  assert.equal(statText('plays',[12,0,1]),'12');
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas');for(let i=1;i<=3;i++)await mk(drive,'ROMs/nes/Game '+i+'.nes','rom '+i);
    await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await reread();$('lookBox').open=true;$('order-nes').click();
    const boxes=['statPlays','statTime'],on=()=>boxes.map(id=>$(id).checked),drawn=async f=>{const was=c.dataset.drawn;f();await until(()=>c.dataset.drawn!==was)},lines=async()=>(await snapshot())[at+'theme.qml'].split('\\n').filter(l=>/property (var gameStats|string statsFrom|bool lookSide):/.test(l)).map(l=>l.trim());
    // How much of the free place below the side panel differs from the picture without stats.
    const place=()=>c.getContext('2d').getImageData(36,822,384,62).data,differs=(a,b)=>{let n=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>30)n++;return n/(a.length/4)};
    out.off=[boxes.every(id=>$(id).disabled),$('statsZeroBtn').disabled];await drawn(()=>pack('Midnight'));await shown();out.start=[on(),$('lookSide').checked,$('statsZeroBtn').disabled];
    await drawn(()=>$('lookSide').click());const plain=place();await drawn(()=>$('lookSide').click());await drawn(()=>$('statTime').click());out.one=[on(),$('lookSide').checked,$('statsNote').textContent];const one=place();await drawn(()=>$('statPlays').click());const all=place();out.seen=[differs(plain,one),differs(one,all)];
    await write();out.saved=await lines();await reread();out.reread=on();
    // A look from before still has "last played": it goes.
    const was=(await snapshot())[at+'theme.qml'];await mk(drive,at+'theme.qml',was.replaceAll('"plays","time"]','"plays","time","last"]'));await reread();out.reread.push(...on());await drawn(()=>pack('Shadow'));out.pack=on();
    $('statsZeroBtn').click();out.zero=[$('statsZeroBtn').disabled,$('statsZeroBtn').textContent];await write();out.fresh=await lines();await reread();out.again=[$('statsZeroBtn').disabled,$('statsZeroBtn').textContent];
    await drawn(()=>$('lookSide').click());out.noSide=$('statsNote').textContent;for(const id of boxes)$(id).click();await write();out.gone=[await lines(),/"stats"|"from"/.test((await snapshot())[at+'theme.qml'])];return out`);
  assert.deepEqual(r.off,[true,true]);assert.deepEqual(r.start,[[false,false],false,true]);assert.deepEqual(r.one.slice(0,2),[[false,true],true],'the side panel does not come with the stats');assert.match(r.one[2],/example numbers/);
  assert.ok(r.seen[0]>.3&&r.seen[1]>.03,`the preview does not show them: ${r.seen}`);assert.deepEqual(r.saved,['property bool lookSide: true','property var gameStats: (["plays","time"])','property string statsFrom: ""']);assert.deepEqual([r.reread,r.fresh[1],r.pack],[[true,true,true,true],'property var gameStats: (["plays","time"])',[true,true]]);
  assert.deepEqual(r.zero,[true,'Starts at zero after Write to USB']);assert.match(r.fresh[2],/^property string statsFrom: "[a-z0-9]{6,12}"$/);assert.deepEqual(r.again,[false,'Start again at zero']);assert.match(r.noSide,/which is off/);assert.deepEqual(r.gone,[['property bool lookSide: false','property var gameStats: ([])','property string statsFrom: ""'],false]);
});
test('look: every choice is on one of the five tabs, and the arrow keys go from tab to tab',async()=>{
  const TABS={look:['spineArtBtn','coversBtn','coversClearBtn','coverGame','coverMoreBtn','coverOwnBtn','coverUndoBtn','coverFile','lookPacks','lookSonic','look-main','look-high','look-bar','lookBack','lookFile','lookOwnBtn','lookGlow','lookRandom','lookTiles','lookSide','sidePicsBtn','sideFolderBtn','sideUsbBtn','sideLbBtn','sideClearBtn'],
    band:['bandBtn','bandList','bandIcons','bandNext','bandFont','bandFontBtn','bandInk','bandTint','bandClear','bandPopColor','bandPopLogo','bandPopText','bandPopIcon','bandPopBack','bandPopReset','looksClearBtn','backFile','bandFile','bandFontFile'],
    motion:['lookMotion','motionFloat','motionBorder','motionDrift','motionBounce','motionDim','flowMotion','flowFx','flowTone','lookIntro','introBtn','lookAttract','attractBtn','lookAttractMove'],
    sound:['soundVol','soundMode','soundTune','soundList','soundFile','soundSystems','soundFx','soundEffects','soundOwn'],extras:['lookRecent','statPlays','statTime','statsZeroBtn','kioskBtn','lookStars','lookSettings']};
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;const T=${JSON.stringify(TABS)},out={},tabs=[...$('lookTabs').children],panel=()=>[...new Set([...document.querySelectorAll('.look-panel')].filter(p=>p.checkVisibility()).map(p=>p.dataset.part))],known=new Set(Object.values(T).flat());
    out.names=tabs.map(b=>b.textContent);out.wrong=Object.entries(T).flatMap(([k,ids])=>ids.filter(id=>$(id)?.closest('.look-panel')?.dataset.part!==k));out.loose=[...document.querySelectorAll('.look-panel :is(input,select,button)[id]')].map(x=>x.id).filter(id=>!known.has(id)&&id!=='bandPopDone');
    $('lookKit').click();tabs[2].click();out.kit=[...document.querySelectorAll('.look-first')].map(p=>p.checkVisibility());pack('Midnight');await shown2();out.pack=[...document.querySelectorAll('.look-first')].map(p=>p.checkVisibility());
    tabs[0].click();tabs[0].focus();const key=async k=>{document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}));return document.activeElement.dataset.part+' '+panel()};out.keys=[];for(const k of ['ArrowRight','ArrowRight','ArrowLeft','ArrowLeft','ArrowLeft'])out.keys.push(await key(k));
    tabs[1].click();const lines=()=>['bandList','bandNext','bandFont','looksClearBtn'].map(id=>$(id).checkVisibility());out.off=lines();$('bandBtn').click();await wait(300);out.on=lines();sysBack('nes','Rouge');await wait(300);out.own=lines();$('looksClearBtn').click();await wait(200);out.same=[...lines(),document.activeElement.className];return out`.replace('shown2()','wait(600)'));
  assert.deepEqual(r.names,['Theme','Systems','Animations','Sound','Extras']);assert.deepEqual(r.wrong,[]);assert.deepEqual(r.loose,[],'a choice that this test does not know: put it on a tab here');assert.deepEqual(r.kit,[true,false]);assert.deepEqual(r.pack,[false,false]);
  assert.deepEqual(r.keys,['band band','motion motion','band band','look look','extras extras']);assert.deepEqual(r.off,[true,false,false,false]);assert.deepEqual(r.on,[true,true,true,false]);assert.deepEqual(r.own,[true,true,true,true]);assert.deepEqual(r.same,[true,true,true,false,'band-face']);
});
test('look: the layout is chosen above the tabs; Cover flow is written and read back, grays out or hides what only the grid has, and gives it back; Wheel comes later',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),L=k=>document.querySelector('#lookLayouts [data-layout='+k+']'),on=()=>[...$('lookLayouts').children].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.layout).join(),drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(60)};
    const only=['lookTiles','lookSide','lookPacks','lookSonic','lookMotion','motionFloat','motionBorder','lookAttractMove','bandBtn','bandTint','bandPopBack','looksClearBtn'],both=['bandClear','bandFont','bandInk','bandIcons','bandPopLogo','look-main','look-bar','lookBack','lookGlow','lookRandom','statPlays','statsZeroBtn','lookIntro','lookAttract','attractBtn','lookRecent','lookStars','lookSettings','soundMode','soundFx','lookKit','lookUndo'],gray=ids=>ids.filter(i=>$(i).closest('[inert]')),pick=(x,y)=>{const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:b.left+x*b.width/1280,clientY:b.top+y*b.height/1024}))};
    for(let i=1;i<=12;i++)await mk(drive,'ROMs/nes/Game '+i+'.nes','rom '+i);await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);
    out.start=[on(),L('wheel').disabled,L('wheel').textContent,$('lookPreview').classList.contains('hidden')];out.above=$('lookLayouts').getBoundingClientRect().bottom<$('lookTabs').getBoundingClientRect().top;
    // The default look has no preview of the grid. The cover flow starts with the colors of the systems, and Grid gives the default back.
    await drawn(()=>L('flow').click());out.first=[on(),$('lookPreview').classList.contains('hidden'),$('lookGlow').checked,$('lookBack').value,$('writeBtn').disabled];L('grid').click();out.plain=[on(),state(),$('writeBtn').disabled];
    await drawn(()=>pack('Midnight'));await drawn(()=>$('lookSide').click());const look=[state(),$('writeSummary').textContent],grid=c.toDataURL();
    // The menu grid, theme packs, band and animations are not there at all; each tab still says something.
    const tabs=[...$('lookTabs').children],there=()=>{const o=[];for(const [i,ids] of [[0,['lookTiles','lookPacks','lookSonic','look-main','lookSide']],[1,['bandBtn','bandList','bandFont']],[2,['lookMotion','motionDim','lookIntro']]]){tabs[i].click();o.push(ids.filter(id=>$(id).checkVisibility()).join(),[...document.querySelectorAll('[data-flow-only]')].filter(p=>p.checkVisibility()).length)}tabs[0].click();return o};
    await drawn(()=>$('bandBtn').click());out.gridHas=there();await drawn(()=>L('flow').click());out.flowHas=there();await drawn(()=>L('grid').click());out.gridAgain=there();await drawn(()=>$('bandBtn').click());
    await drawn(()=>L('flow').click());out.flow=[on(),gray(only).length===only.length,gray(both)];out.note=$('lookLayoutNote').textContent;out.same=state()===look[0];out.other=c.toDataURL()!==grid;
    // The card at the right comes to the middle; a click on that one asks for its control picture, which it has none of. A long list goes round.
    c.scrollIntoView({block:'center'});await wait(100);await drawn(()=>pick(960,480));await wait(900);$('toast').textContent='';pick(640,400);await until(()=>$('toast').textContent);out.second=$('toast').textContent.split(' gets')[0];
    await drawn(()=>pick(320,480));await wait(900);await drawn(()=>pick(320,480));await wait(900);$('toast').textContent='';pick(640,400);await until(()=>$('toast').textContent);out.round=$('toast').textContent.split(' gets')[0];
    await drawn(()=>document.querySelector('[data-shape="4:3"]').click());out.flat=c.height;await drawn(()=>document.querySelector('[data-shape="5:4"]').click());await drawn(()=>{$('lookAttract').value='2';$('lookAttract').dispatchEvent(new Event('change',{bubbles:true}))});await drawn(()=>$('attractBtn').click());out.demo=c.dataset.demo;await drawn(()=>$('attractBtn').click());out.after=c.dataset.demo;
    await write();const names=()=>snapshot().then(s=>Object.keys(s).filter(k=>/sra-flow-/.test(k)).map(k=>k.split('/').pop()).sort().join()),lines=q=>q.split('\\n').filter(l=>/property (string (layout|floating|border)|bool (flowLights|flowGlow|lookSide|band|motion|drift)|int attractAfter):/.test(l)).map(l=>l.trim().replace(/property \\w+ /,''));
    let q=(await snapshot())[at+'theme.qml'];out.file=[q.includes('"side":true')&&q.includes('"layout":"flow"'),on(),$('writeBtn').disabled,await names()];out.lines=lines(q);out.colors=JSON.parse(/property var bandRows: \\((.*)\\)/.exec(q)[1]).nes.slice(0,2).join();await reread();out.stays=[on(),$('writeBtn').disabled];
    // Undo takes an unsaved change of the layout back. Grid, written, is the old menu again.
    await drawn(()=>L('grid').click());out.back=[on(),gray(only),$('lookSide').checked,state().split(' ')[0],$('writeBtn').disabled];await drawn(()=>$('lookUndo').click());out.undo=[on(),$('writeBtn').disabled];
    await drawn(()=>L('grid').click());await write();q=(await snapshot())[at+'theme.qml'];out.gone=[/"layout"/.test(q),lines(q).slice(-3).join(),q.includes('property bool lookSide: true'),await names()];await reread();out.grid=on();return out`);
  assert.deepEqual(r.start,['grid',true,'WheelSoon',true]);assert.ok(r.above);assert.deepEqual(r.first,['flow',false,true,'lights',false]);assert.deepEqual(r.plain,['grid','Default look',true]);assert.deepEqual(r.flow,['flow',true,[]]);assert.deepEqual(r.gridHas,['lookTiles,lookPacks,lookSonic,look-main,lookSide',0,'bandBtn,bandList,bandFont',0,'lookMotion,motionDim,lookIntro',0]);assert.deepEqual(r.flowHas,['look-main',1,'bandList,bandFont',1,'lookIntro',1]);assert.deepEqual(r.gridAgain,r.gridHas);assert.match(r.note,/^Beta: Write to USB puts this menu on the stick\. Choose Grid and write again to get the old one back\./);
  assert.ok(r.same,'the layout changed the theme');assert.ok(r.other);assert.deepEqual([r.second,r.round],['Bravo','Game 9']);assert.equal(r.flat,960);assert.deepEqual([r.demo,r.after],['1','']);assert.deepEqual(r.file,[true,'flow',true,'sra-flow-1.png,sra-flow-2.png,sra-flow-noise.png']);assert.deepEqual(r.stays,['flow',true]);
  assert.deepEqual(r.lines,['lookSide: false','motion: true','drift: false','border: ""','floating: ""','band: false','attractAfter: 120000','layout: "flow"','flowLights: false','flowGlow: false']);assert.equal(r.colors,'NES,#a3262f');
  assert.deepEqual(r.back,['grid',[],true,'Midnight',false]);assert.deepEqual(r.undo,['flow',true]);assert.deepEqual(r.gone,[false,'layout: "grid",flowLights: false,flowGlow: false',true,'']);assert.equal(r.grid,'grid');
});
test('cover flow: Find covers gets box fronts and flyers, a lying box turns flat in the middle, and covers are written as poster.jpg; own ones stay',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${PICS}const out={},c=$('lookCanvas');${PIC_START}for(const [f,e] of [['snes','sfc'],['fbneo','zip']])await mk(drive,'ROMs/'+f+'/metadata.pegasus.txt','collection: '+f+'\\nextensions: '+e+'\\n');
    for(const n of ['Lying','Second','Third'])await mk(drive,'ROMs/snes/'+n+'.sfc','rom '+n);await mk(drive,'ROMs/fbneo/flyer.zip','rom');await mk(drive,'ROMs/nes/media/Bravo/poster.jpg',await pic(300,400,'#ff00ff'));await reread();$('lookBox').open=true;$('order-snes').click();await wait(200);
    // Green at the left, blue at the right: on its end at the side (turned to the left) blue is at the top.
    const two=async()=>{const e=document.createElement('canvas');e.width=1400;e.height=1000;const x=e.getContext('2d');x.fillStyle='#00ff00';x.fillRect(0,0,700,1000);x.fillStyle='#0000ff';x.fillRect(700,0,700,1000);return new Promise(r=>e.toBlob(r))};
    have.boxes={Lying:await two(),Second:await two(),Alpha:await shape(350,500,'#ff0000'),Bravo:await shape(350,500,'#ff0000'),flyer:await shape(700,1000,'#ff0000')};listed.boxes=[...Object.keys(have.boxes),'Third'];
    const layout=k=>document.querySelector('#lookLayouts [data-layout='+k+']').click(),find=async()=>{$('coversBtn').click();await until(()=>$('coversBtn').textContent==='Find covers'&&!$('coversBtn').disabled);return $('coversStatus').textContent},drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(60)};
    out.grid=[$('coversBtn').checkVisibility(),$('lookSide').checkVisibility(),$('sideFolderBtn').closest('[inert]')===null];await drawn(()=>layout('flow'));out.flow=[$('coversBtn').checkVisibility(),$('lookSide').checkVisibility(),$('sideFolderBtn').checkVisibility(),$('sidePicsBtn').checkVisibility(),$('coversClearBtn').checkVisibility()];
    const color=(x,y)=>{const [R,G,B]=c.getContext('2d').getImageData(x,y,1,1).data;return G>140&&B<70&&R<70?'green':B>140&&G<70&&R<70?'blue':R>200&&B<90?'red':'other'};
    c.scrollIntoView({block:'center'});out.said=await find();await until(()=>color(440,520)==='green').catch(()=>0);await wait(100);out.asked=asked.filter(a=>/Bravo/.test(a)).length+asked.filter(a=>/^snaps/.test(a)).length;out.middle=[color(440,520),color(840,520),color(640,200)];out.side=[color(1035,360),color(1035,540)];out.summary=$('writeSummary').textContent;out.clear=$('coversClearBtn').checkVisibility();
    layout('grid');out.result=(await write())[1];const f=n=>file('ROMs/'+n+'/poster.jpg'),head=async b=>{const d=new Uint8Array(await b.arrayBuffer());return [d[0],d[1],new TextDecoder('latin1').decode(d.slice(0,120)).includes('SonicRetroARCH')]};
    out.lying=[...(await dots(await f('snes/media/Lying'),[100,200],[450,200])),await head(await f('snes/media/Lying'))];out.alpha=(await dots(await f('nes/media/Alpha')))[0];out.flyer=(await dots(await f('fbneo/media/flyer')))[0];out.mine=await pixel(await f('nes/media/Bravo'));out.third=await f('snes/media/Third').then(()=>1,()=>0);out.boxFront=await file('ROMs/snes/media/Lying/boxFront.png').then(()=>1,()=>0);
    await reread();await drawn(()=>layout('flow'));await wait(150);out.reread=[color(440,520),color(840,520)];asked.length=0;out.again=await find();out.askedAgain=asked.length;
    have.boxes.Third=()=>new Response('',{status:502});listed.boxes.push('Third');out.down=await find();have.boxes.Third=await shape(350,500,'#ff0000');out.last=await find();out.waits=$('writeSummary').textContent;$('coversClearBtn').click();out.cleared=[$('writeSummary').textContent.includes('cover'),$('coversClearBtn').checkVisibility()];
    let n=0;have.boxes.Third=o=>(n++,new Promise((_,no)=>o.signal.addEventListener('abort',()=>no(o.signal.reason))));$('coversBtn').click();await until(()=>n);out.running=$('coversBtn').textContent;$('coversBtn').click();await until(()=>$('coversBtn').textContent==='Find covers');out.stopped=$('coversStatus').textContent;return out`);
  assert.deepEqual(r.grid,[false,true,true]);assert.deepEqual(r.flow,[true,false,false,false,false]);assert.match(r.said,/^Found 4 covers\. Saved when you write to the USB\. 2 games have no cover online and show their logo: /);assert.match(r.said,/Third/);assert.equal(r.asked,0,'asked for a cover that is there, or a screenshot');
  assert.deepEqual(r.middle,['green','blue','other'],'the box in the middle does not lie flat');assert.deepEqual(r.side,['blue','green'],'the box at the side does not stand on its end');assert.match(r.summary,/^Menu order: the look, 4 covers/);assert.ok(r.clear);
  assert.match(r.result,/Covers for 4 games saved\./);assert.deepEqual(r.lying[0],[560,400]);assert.ok(r.lying[1][1]>200&&r.lying[2][2]>200,'the file was turned');assert.deepEqual(r.lying[3],[255,216,true]);assert.deepEqual(r.alpha,[350,500]);assert.deepEqual(r.flyer,[350,500]);assert.deepEqual(r.mine.slice(0,2),[300,400],'the user\'s own cover was changed');assert.deepEqual([r.third,r.boxFront],[0,0]);
  assert.deepEqual(r.reread,['green','blue']);assert.match(r.again,/^2 games have no cover online/);assert.equal(r.askedAgain,1,'only the one that the list has, but not the site');assert.match(r.down,/^1 game could not be looked up\./);assert.match(r.last,/^Found 1 cover\. /);assert.match(r.waits,/1 cover/);assert.deepEqual(r.cleared,[false,false]);assert.equal(r.running,'Stop');assert.match(r.stopped,/^Stopped\. No covers were found\./);
});
// Each file goes through a stand-in program of its own, so a busy computer gets longer here than the 15 seconds of until().
test('USB ADB Transfer: only with a cabinet on the cable; it reads the stick there and writes the look, covers and spines, nothing else',async()=>{
  const on=(p,b)=>{const f=join(CABLE,...p.split('/'));mkdirSync(dirname(f),{recursive:true});writeFileSync(f,b)},get=p=>readFileSync(join(CABLE,...p.split('/'))),tree=()=>Object.fromEntries(readdirSync(CABLE,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const f=join(e.parentPath??e.path,e.name);return [f.slice(CABLE.length+1).replaceAll('\\','/'),readFileSync(f).toString('base64')]}));
  rmSync(CABLE,{recursive:true,force:true});mkdirSync(CABLE,{recursive:true});on(THEME_AT+'theme.qml',PATCHED_THEME);on(THEME_AT+'theme.qml.original','ORIGINAL');on('ROMs/nes/metadata.pegasus.txt',NES_HEAD);for(const n of ['Alpha','Bravo'])on(`ROMs/nes/${n}.nes`,'rom '+n);on('SonicUpdate.state','1');
  on('cabinet-kit/kit.txt','202612191-x');for(const c of ["Genesis Plus GX","PicoDrive","Snes9x","FCEUmm","Gambatte","mGBA","FinalBurn Neo","MAME 2003-Plus","MAME 2010","Stella 2014","PCSX-ReARMed","Flycast"])on(`cabinet-kit/config/${c}/${c}.cfg`,`input_menu_toggle_gamepad_combo = "0"\ninput_enable_hotkey_btn = "108"\ninput_menu_toggle_btn = "99"\nquit_press_twice = "false"\nnotification_show_config_override_load = "false"\ninput_hotkey_block_delay = "30"\n${/^(FinalB|MAME)/.test(c)?'input_player1_select = "num8"\ninput_player1_select_btn = "200"\n':''}`);
  writeFileSync(join(CABINET,'state.txt'),'none');await usb();
  const no=await run(`const short=window.until;window.until=async f=>{for(let i=0;i<4;i++)try{return await short(f)}catch(e){if(i===3)throw e}};const out={};out.fold=[$('techBox').open,$('techBox').querySelector('summary').textContent,$('techBox').parentElement===$('creditsBox'),$('cableBtn').checkVisibility()];$('creditsBox').querySelector('summary').click();out.inside=[$('techBox').open,$('techBox').querySelector('summary').checkVisibility()];$('techBox').querySelector('summary').click();out.dragons=$('dragons').checkVisibility()&&$('dragons').textContent;await until(()=>/No cabinet/.test($('cableNote').textContent));out.off=$('cableBtn').disabled;return out`);
  assert.deepEqual(no.fold,[false,'Technical Details',true,false]);assert.equal(no.off,true,'on without a cabinet');assert.deepEqual(no.inside,[false,true]);assert.match(no.dragons,/^Here be dragons/);
  writeFileSync(join(CABINET,'state.txt'),'device');const before=tree();
  const r=await run(`${MK}${LOOK_HELPERS.replace(/await mk\(drive.*?\n/,'\n')}const out={};$('cableLookBtn').click();await until(()=>!$('cableBtn').disabled);out.found=$('cableNote').textContent;out.name=[$('cableBtn').textContent];$('cableBtn').click();await until(()=>/^Connected/.test($('cableNote').textContent));await wait(200);
    out.only=$('cableOnly').checkVisibility();out.name.push($('cableBtn').textContent);out.read=[$('cableBtn').disabled,$('usbCounts').textContent,$('writeWord').textContent,$('writeBtn').disabled,$('usbFree').textContent];
    $('lookBox').open=true;$('order-nes').click();await wait(200);document.querySelector('#lookLayouts [data-layout=flow]').click();await until(()=>!$('cableBtn').disabled);out.ready=$('cableNote').textContent;
    const posts=[],f=window.fetch;window.fetch=(u,o)=>{if(String(u).startsWith('/adb/'))posts.push(String(u).split('?')[0]);return f(u,o)};out.meter=[];const o=new MutationObserver(()=>out.meter.push($('cableStatus').textContent));o.observe($('cableStatus'),{childList:true});out.box=[$('cableBox').checkVisibility()];
    $('cableBtn').click();await until(()=>document.body.dataset.writing);out.box.push($('cableBox').checkVisibility());await until(()=>!$('writeResult').classList.contains('hidden')&&!document.body.dataset.writing);window.fetch=f;o.disconnect();out.writes=posts.filter(u=>u==='/adb/write').length;out.box.push($('cableBox').checkVisibility());out.result=[$('writeTitle').textContent,$('writeText').textContent];await until(()=>!/Looking/.test($('cableNote').textContent));out.after=[$('cableBtn').disabled,$('writeBtn').disabled,$('cableNote').textContent];return out`);
  const after=tree(),changed=Object.keys(after).filter(k=>after[k]!==before[k]),gone=Object.keys(before).filter(k=>!(k in after));
  assert.equal(r.found,'Cabinet found.');assert.equal(r.read[0],true);assert.match(r.read[1],/2/);assert.equal(r.read[2],'Write to cabinet');assert.equal(r.read[3],true);assert.match(r.read[4],/ of /);assert.match(r.ready,/Click to write/);assert.equal(r.only,true);assert.deepEqual(r.name,['Connect','USB ADB Transfer']);
  assert.equal(r.result[0],'Written to the cabinet',r.result[1]);assert.match(r.result[1],/menu starts again/);assert.doesNotMatch(r.result[1],/Eject/);assert.deepEqual(r.after,[true,true,'Written.']);
  // The meter below the button only goes up, and the files go in a few groups (the menu file twice: its button hint comes last).
  const pct=r.meter.map(t=>+/^(\d+)% · /.exec(t)[1]),sent=+/ (\d+) files sent, [\d.]+ MB$/.exec(r.meter.at(-1))[1];assert.deepEqual(r.box,[false,true,false]);assert.deepEqual(pct,[...pct].sort((a,b)=>a-b));assert.deepEqual([pct[0],pct.at(-1)],[0,100]);assert.ok(r.meter.length>8&&sent===changed.length+1&&r.writes<=3,`${r.meter.length} ${sent} ${changed.length} ${r.writes}`);
  assert.match(get(THEME_AT+'theme.qml').toString(),/flow/);assert.ok(changed.includes(THEME_AT+'theme.qml'));assert.ok(changed.some(k=>k.endsWith('/boxSpine.jpg')),'no spines: '+changed);assert.deepEqual(gone,[]);
  assert.deepEqual(changed.filter(k=>!k.startsWith(THEME_AT)&&!/^ROMs\/nes\/media\/[^/]+\/boxSpine\.jpg$/.test(k)),[],'something else was written');assert.deepEqual(Object.keys(after).filter(k=>k.includes('.sra-part')),[]);
  assert.match(readFileSync(join(CABINET,'log.txt'),'utf8'),/force-stop/);
  // The menu names the buttons as they are set on that stick, not the kit's.
  assert.match(get(THEME_AT+'theme.qml').toString(),/IN A GAME: HOLD 1P \+ 2P TO EXIT/);assert.doesNotMatch(get(THEME_AT+'theme.qml').toString(),/HOLD 1P FOR THE MENU/);
  // Kiosk mode goes over the cable too.
  const kid=await run(`$('kioskBtn').click();await until(()=>!$('writeBtn').disabled);$('writeBtn').click();await until(()=>document.body.dataset.writing);await until(()=>!document.body.dataset.writing);return [$('writeTitle').textContent,$('writeText').textContent,$('kioskNote').textContent]`),locked=tree();
  assert.equal(kid[0],'Written to the cabinet',kid[1]);assert.match(kid[1],/Kiosk mode is on/);assert.equal(kid[2],'On.');assert.match(get(THEME_AT+'theme.qml').toString(),/property bool kiosk: true/);assert.match(get('cabinet-kit/config/Snes9x/Snes9x.cfg').toString(),/input_menu_toggle_btn = "201"/);
  assert.deepEqual(Object.keys(locked).filter(k=>locked[k]!==after[k]&&!k.startsWith(THEME_AT)&&!/^cabinet-kit\/config\/.*\.cfg$/.test(k)),[]);for(const k in after)delete after[k];Object.assign(after,locked);
  // A second write with nothing new for the spines leaves them alone and does not read them.
  const again=await run(`const reads=[],f=window.fetch;window.fetch=(u,o)=>{if(u==='/adb/read')reads.push(JSON.parse(o.body).path);return f(u,o)};const go=async c=>{document.querySelector('.look-pack[data-pack="'+c+'"]').click();await until(()=>!$('writeBtn').disabled);$('writeBtn').click();await until(()=>document.body.dataset.writing);await until(()=>!document.body.dataset.writing);return $('writeTitle').textContent};
    const out={};out.first=await go('Sunset');out.reads=reads.filter(p=>/boxSpine/.test(p));return out`);
  assert.deepEqual(again,{first:'Written to the cabinet',reads:[]});const two=tree();assert.deepEqual(Object.keys(two).filter(k=>/boxSpine/.test(k)&&two[k]!==after[k]),[]);for(const k in after)delete after[k];Object.assign(after,two);
  // A group that does not arrive whole: the cabinet keeps everything it had, and the change can be written again.
  const again2=()=>run(`document.querySelector('.look-pack[data-pack="Midnight"]').click();await until(()=>!$('writeBtn').disabled);$('writeBtn').click();await until(()=>document.body.dataset.writing);await until(()=>!document.body.dataset.writing);return [$('writeTitle').textContent,$('writeText').textContent,$('writeBtn').disabled]`);
  writeFileSync(join(CABINET,'cut.txt'),'0');const cut=await again2();assert.equal(cut[0],'The cabinet could not be written');assert.match(cut[1],/did not arrive whole, so the old files? stays?/);assert.equal(cut[2],false);assert.deepEqual(tree(),after);rmSync(join(CABINET,'cut.txt'));
  const whole=await again2();assert.equal(whole[0],'Written to the cabinet',whole[1]);assert.notEqual(tree()[THEME_AT+'theme.qml'],after[THEME_AT+'theme.qml']);{const now=tree();for(const k in after)delete after[k];Object.assign(after,now)}
  // The cable comes out before the next write: nothing is written, and the change stays on the page.
  writeFileSync(join(CABINET,'state.txt'),'none');
  const lost=await run(`document.querySelector('#lookLayouts [data-layout=grid]').click();await until(()=>!$('writeBtn').disabled);$('writeBtn').click();await until(()=>/could not/.test($('writeTitle').textContent)&&!document.body.dataset.writing);return [$('writeText').textContent,$('writeBtn').disabled]`);
  assert.match(lost[0],/Nothing was written/);assert.equal(lost[1],false);assert.deepEqual(tree(),after);
});
// The same games written to a stick in this computer and over the cable: both sticks must be the same after it.
test('games over the cable: the same write as to a stick in this computer, file for file; a lost group leaves no half game; nothing is deleted',async()=>{
  const cfg=Object.fromEntries(["Genesis Plus GX","PicoDrive","Snes9x","FCEUmm","Gambatte","mGBA","FinalBurn Neo","MAME 2003-Plus","MAME 2010","Stella 2014","PCSX-ReARMed","Flycast"].map(c=>[`cabinet-kit/config/${c}/${c}.cfg`,`input_menu_toggle_gamepad_combo = "0"\ninput_enable_hotkey_btn = "108"\ninput_menu_toggle_btn = "99"\nquit_press_twice = "false"\nnotification_show_config_override_load = "false"\ninput_hotkey_block_delay = "30"\n${/^(FinalB|MAME)/.test(c)?'savestate_auto_load = "false"\ninput_player1_select = "num8"\ninput_player1_select_btn = "200"\n':''}`]));
  const FILES={...BASEKIT,...cfg,'cabinet-kit/config/MAME 2003-Plus/MAME 2003-Plus.opt':'mame2003-plus_input_interface = "retropad"\n','cabinet-kit/config/FinalBurn Neo/FinalBurn Neo.opt':'fbneo-diagnostic-input = "None"\n','cabinet-kit/kit.txt':'202612191-x',[THEME_AT+'theme.qml']:PATCHED_THEME,[THEME_AT+'theme.qml.original']:'ORIGINAL','ROMs/nes/metadata.pegasus.txt':NES_HEAD,'ROMs/nes/Old.nes':'old game','ROMs/nes/media/Old/logo.png':'the user\'s own'};
  const fill=()=>{rmSync(CABLE,{recursive:true,force:true});for(const [p,b] of Object.entries(FILES)){const f=join(CABLE,...p.split('/'));mkdirSync(dirname(f),{recursive:true});writeFileSync(f,b)}},tree=()=>Object.fromEntries(readdirSync(CABLE,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const f=join(e.parentPath??e.path,e.name);return [f.slice(CABLE.length+1).replaceAll('\\','/'),readFileSync(f).toString('base64')]}));
  const PICK=`const g=await fresh('CABLEGAMES');await mk(g,'nes/Mario Test.nes','MARIO');await mk(g,"nes/It's a (USA) & b.nes",'AND');await mk(g,'nes/Big.nes',new Blob(Array.from({length:10},(_,i)=>new Uint8Array(1<<20).fill(i+1))));await addFolder(g);await tab('nes');$('selectAllBtn').click();await tab('arcade');for(const n of ['goodfb','neogame','robotron'])choose(n);`;
  writeFileSync(join(CABINET,'state.txt'),'device');fill();await usb('');
  const a=await run(`${arcadeSetup()}${mkfiles.replace('const json=x=>()=>new Response(JSON.stringify(x));','')}for(const [p,b] of Object.entries(${JSON.stringify(FILES)}))await mk(drive,p,b);await drive.removeEntry('SonicCab',{recursive:true}).catch(()=>{});web['/drives']=()=>new Response('[{"root":"E:","label":"USB","free":5000000000,"total":8000000000,"fs":"FAT32"}]');web['/usb/match']=()=>new Response(JSON.stringify({ok:true,root:'E:',buttons:'ours19',kiosk:false,arcadeFresh:true,arcadeKeys:true,free:5e9,total:8e9,fs:'FAT32'}));
    const stop=answer([true,true]);$('usbBtn').click();await until(()=>/GB/.test($('usbFree').textContent));${PICK}const out={};out.result=await write();stop();out.coins=window.coins;const b64=b=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]||'');f.readAsDataURL(b)});out.files={};const walk=async(d,p)=>{for await(const [n,h] of d.entries())if(h.kind==='directory')await walk(h,p+n+'/');else out.files[p+n]=await b64(await h.getFile())};await walk(drive,'');return out`);
  fill();await usb();const CONNECT=`$('creditsBox').open=true;$('techBox').open=true;$('cableLookBtn').click();await until(()=>!$('cableBtn').disabled);$('cableBtn').click();await until(()=>/^Connected/.test($('cableNote').textContent));await wait(200);`;
  const b=await run(`${arcadeSetup()}${mkfiles.replace('const json=x=>()=>new Response(JSON.stringify(x));','')}const short=window.until;window.until=async f=>{for(let i=0;i<4;i++)try{return await short(f)}catch(e){if(i===3)throw e}};const stop=answer([true,true]),out={};${CONNECT}out.none=$('writeBtn').disabled;${PICK}
    out.sum=$('writeSummary').innerText;out.ready=[$('writeBtn').disabled,$('cableBtn').disabled,$('cableNote').textContent];out.buttons=[...document.querySelectorAll('input[name=buttons]')].map(i=>i.disabled+(i.checked?' '+i.value:''));
    out.meter=[];const ob=new MutationObserver(()=>out.meter.push($('cableStatus').textContent));ob.observe($('cableStatus'),{childList:true});$('cableBtn').click();await until(()=>document.body.dataset.writing);await until(()=>$('cableBox').checkVisibility());out.during=true;await until(()=>!document.body.dataset.writing);ob.disconnect();stop();out.result=[$('writeTitle').textContent,$('writeText').innerText];out.hidden=!$('cableBox').checkVisibility();out.zips={};for(const n of ['goodfb','neogame','neogeo','robotron'])out.zips[n]=await new Promise(async r=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(await (await roms.getFileHandle(n+'.zip')).getFile())});
    $('order-nes').click();await wait(200);const s=[...document.querySelectorAll('#orderPages .slot[data-key]')];out.menu=s.map(x=>x.querySelector('.slot-name').textContent).sort();s.find(x=>x.querySelector('.slot-name').textContent==='Old').click();out.remove=[$('orderRemoveBtn').disabled,$('orderRemoveBtn').title];return out`);
  const one=a.files,two=tree(),mine=k=>!/^cabinet-kit\/config\//.test(k),names=t=>Object.keys(t).filter(mine).sort();
  assert.equal(a.result[0],'Games added',a.result[1]);assert.equal(b.result[0],'Games added',b.result[1]);assert.deepEqual(names(two),names(one));
  // The zips are made new for each run, with the time in them: each must be its source.
  assert.deepEqual(names(two).filter(k=>!k.endsWith('.zip')&&one[k]!==two[k]),[],'not the same over the cable');for(const [n,z] of Object.entries(b.zips))assert.ok(two[`ROMs/${n==='robotron'?'mame':'fbneo'}/${n}.zip`]===z,`${n}.zip is not as it was`);for(const k of ['ROMs/nes/Mario Test.nes',"ROMs/nes/It's a (USA) & b.nes",'ROMs/fbneo/goodfb.zip','ROMs/fbneo/neogeo.zip','ROMs/mame/robotron.zip','ROMs/fbneo/media/goodfb/panel.png'])assert.ok(two[k],k);
  assert.equal(Buffer.from(two['ROMs/nes/Big.nes'],'base64').length,10<<20);assert.equal(Buffer.from(two['ROMs/nes/media/Old/logo.png'],'base64').toString(),'the user\'s own');
  assert.equal(b.none,true);assert.match(b.sum,/Arcade: 3 games/);assert.match(b.sum,/NES: 3 games/);assert.deepEqual(b.ready.slice(0,2),[false,false]);assert.match(b.ready[2],/step 6 lists it/);assert.deepEqual(b.buttons,['true ours','true']);
  assert.match(b.result[1],/menu starts again/);assert.doesNotMatch(b.result[1],/Eject/);assert.deepEqual(a.coins.length,1);const pct=b.meter.map(t=>+/^(\d+)% · /.exec(t)[1]);assert.deepEqual(pct,[...pct].sort((x,y)=>x-y));assert.equal(pct.at(-1),100);assert.deepEqual([b.during,b.hidden],[true,true]);
  assert.deepEqual(b.menu,['Big',"It's a (USA) & b",'Mario Test','Old']);assert.deepEqual(b.remove,[true,'Deleting a game needs the stick in this computer']);
  // A second time nothing is copied again. Then a group gets lost: no half game and no list that names one; the next try goes through.
  const c=await run(`const out={};const g=await fresh('CABLEMORE');await mk(g,'nes/Later.nes','LATER');await addFolder(g);await tab('nes');for(const r of document.querySelectorAll('.console-row input[type=checkbox]'))if(!r.checked&&/Later/.test(r.closest('.console-row').dataset.file))r.click();window.go=async()=>{await until(()=>!$('writeBtn').disabled);$('writeBtn').click();await until(()=>document.body.dataset.writing);await until(()=>!document.body.dataset.writing);return [$('writeTitle').textContent,$('writeText').innerText,$('writeBtn').disabled]};return out`);void c;
  writeFileSync(join(CABINET,'cut.txt'),'0');const lost=await run('return go()');rmSync(join(CABINET,'cut.txt'));assert.match(lost[0],/could not be written|stopped partway/);assert.match(lost[1],/did not arrive whole/);assert.equal(lost[2],false);assert.deepEqual(tree(),two);
  const then=await run('return go()');assert.equal(then[0],'Games added',then[1]);const three=tree();assert.equal(Buffer.from(three['ROMs/nes/Later.nes'],'base64').toString(),'LATER');assert.match(Buffer.from(three['ROMs/nes/metadata.pegasus.txt'],'base64').toString(),/file: Later\.nes/);assert.deepEqual(Object.keys(two).filter(k=>!(k in three)),[]);
});
test('cover flow: games stand with their spines; real ones are found online, the rest get a drawn one when it is written, own ones stay',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${PICS}const out={},c=$('lookCanvas');${PIC_START}await mk(drive,'ROMs/snes/metadata.pegasus.txt','collection: snes\\nextensions: sfc\\n');await mk(drive,'ROMs/snes/Lying.sfc','rom');
    await mk(drive,'ROMs/nes/media/Bravo/boxSpine.jpg',await pic(50,300,'#ff00ff'));await mk(drive,'ROMs/nes/media/Alpha/poster.jpg',await pic(375,500,'#00ff00'));await mk(drive,'ROMs/snes/media/Lying/poster.jpg',await pic(560,400,'#ffff00'));
    let posts=[];const files={};web['/launchbox/find']=(u,o)=>{const g=JSON.parse(o.body).games;posts.push(...g);return new Response(JSON.stringify({ready:true,games:Object.fromEntries(g.filter(x=>x.spines).map(x=>[x.id,{n:'x',s:{Alpha:['aaaaaaaa-1.jpg'],Lying:['bbbbbbbb-1.jpg','bbbbbbbb-2.jpg']}[x.titles[0]]}]))}))};
    web['/launchbox/logo/']=u=>{const b=files[u.split('/').pop()];return b?new Response(b):new Response('',{status:b===0?502:404})};
    // A lying spine: red at its left end, blue at its right one. The first picture of Lying is a whole box, no spine.
    const flat=async()=>{const e=document.createElement('canvas');e.width=900;e.height=120;const x=e.getContext('2d');x.fillStyle='#ff0000';x.fillRect(0,0,450,120);x.fillStyle='#0000ff';x.fillRect(450,0,450,120);return new Promise(r=>e.toBlob(r))};
    files['bbbbbbbb-1.jpg']=await shape(600,500,'#00ff00');files['bbbbbbbb-2.jpg']=await flat();files['aaaaaaaa-1.jpg']=0;
    await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);const drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(60)},side=k=>document.querySelector('[data-sides='+k+']').click(),sides=()=>$('flowSides').querySelector('[aria-pressed=true]').dataset.sides;
    const find=async()=>{$('coversBtn').click();await until(()=>$('coversBtn').textContent==='Find covers'&&!$('coversBtn').disabled);return $('spinesStatus').textContent},f=n=>file('ROMs/'+n+'/boxSpine.jpg'),has=n=>f(n).then(()=>1,()=>0),mark=async n=>new TextDecoder('latin1').decode((await (await f(n)).arrayBuffer()).slice(0,120)).includes('(drawn spine)'),line=async k=>new RegExp('property \\\\w+ '+k+': (.*)').exec((await snapshot())[at+'theme.qml'])[1];
    await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());out.first=[sides(),$('spineArtBtn').checkVisibility()];await drawn(()=>side('covers'));out.covers=[$('spineArtBtn').checkVisibility(),$('coversClearBtn').checkVisibility()];await write();out.none=[await has('nes/media/Alpha'),await line('flowSides')];
    const shot=()=>c.toDataURL();const flatRow=shot();await drawn(()=>side('spines'));const spines=shot();await drawn(()=>side('turned'));out.differ=new Set([flatRow,spines,shot()]).size;
    posts=[];out.said=await find();out.posts=posts.filter(p=>p.spines).map(p=>p.titles[0]).sort().join();out.sum=$('writeSummary').textContent;out.result=(await write())[1];out.sides=await line('flowSides');
    out.lying=await dots(await f('snes/media/Lying'),[40,100],[40,500]);out.real=await mark('snes/media/Lying');out.alpha=[await mark('nes/media/Alpha'),(await dots(await f('nes/media/Alpha'),[36,160]))];out.charlie=await mark('nes/media/Charlie');out.mine=await pixel(await f('nes/media/Bravo'));
    // A real one takes the place of a drawn one; the one that is there is not asked for again.
    posts=[];files['aaaaaaaa-1.jpg']=await shape(100,700,'#0000ff');out.again=await find();out.asked=posts.filter(p=>p.spines).map(p=>p.titles[0]).sort().join();out.waits=$('writeSummary').textContent;$('coversClearBtn').click();out.cleared=$('writeBtn').disabled;await find();out.second=(await write())[1];out.blue=[await mark('nes/media/Alpha'),(await dots(await f('nes/media/Alpha'),[40,300]))[1]];
    await reread();out.stays=[sides(),$('writeBtn').disabled];
    // Spine art off: every spine is text, and the real ones, the user's own too, wait beside it. On again: they are back.
    const size=async n=>(await f(n)).size,art=n=>file('ROMs/'+n+'/spineArt.jpg').then(()=>1,()=>0),all=async()=>{const o=[];for(const n of ['nes/media/Alpha','nes/media/Bravo','snes/media/Lying','nes/media/Charlie'])o.push(await mark(n)?'text':'art',await art(n));return o.join()},sizes=async()=>[await size('nes/media/Alpha'),await size('nes/media/Bravo'),await size('snes/media/Lying')].join();
    out.before=[await all(),await sizes()];out.label=$('spineArtBtn').textContent;await drawn(()=>$('spineArtBtn').click());out.label2=$('spineArtBtn').textContent;out.textSaid=(await write())[1];out.text=await all();posts=[];await find();out.textAsked=posts.filter(p=>p.spines).map(p=>p.titles[0]).sort().join();await reread();out.textStays=$('spineArtBtn').textContent;
    await drawn(()=>$('spineArtBtn').click());out.artSaid=(await write())[1];out.after=[await all(),await sizes()];return out`);
  assert.deepEqual([r.label,r.label2,r.textStays],['Disable spine art','Enable spine art','Enable spine art']);assert.equal(r.before[0],'art,0,art,0,art,0,text,0');assert.equal(r.text,'text,1,text,1,text,1,text,0');assert.match(r.textSaid,/Text spines for 3 games saved/);assert.equal(r.textAsked,'Charlie','asked for spines that are kept');
  assert.match(r.artSaid,/Real spines for 3 games saved/);assert.deepEqual(r.after,r.before,'a real spine did not come back as it was');
  assert.deepEqual(r.first,['turned',true]);assert.deepEqual(r.covers,[false,false]);assert.deepEqual(r.none,[0,'"covers"'],'spines were made that nobody sees');assert.equal(r.differ,3);
  assert.match(r.said,/^1 game could not be looked up\. Click again to try once more\. Found 1 real spine\. Saved when you write to the USB\. \d+ games? (has|have) no spine online and shows? text\.$/);assert.ok(!/Bravo/.test(r.posts),'asked for a spine the user has');assert.match(r.posts,/Alpha.*Lying/);assert.match(r.sum,/the look, 1 spine/);
  assert.match(r.result,/Real spines for 1 game saved\. Text spines for \d+ games? saved\./);assert.equal(r.sides,'"turned"');assert.deepEqual(r.lying[0],[80,600]);assert.ok(r.lying[1][0]>200&&r.lying[2][2]>200,'the left end of a lying spine is not at the top');assert.deepEqual([r.real,r.charlie],[false,true]);
  assert.equal(r.alpha[0],true);assert.ok(r.alpha[1][1][1]>r.alpha[1][1][0]+60,`not the color of the cover: ${r.alpha[1][1]}`);assert.deepEqual(r.mine.slice(0,2),[50,300]);
  assert.match(r.again,/^Found 1 real spine\. /);assert.ok(!/Lying|Bravo/.test(r.asked));assert.match(r.waits,/: 1 spine/);assert.equal(r.cleared,true);assert.match(r.second,/Real spines for 1 game saved\.$|Real spines for 1 game saved\. /);assert.ok(!/Text/.test(r.second));assert.equal(r.blue[0],false);assert.ok(r.blue[1][2]>200);assert.deepEqual(r.stays,['turned',true]);
});
test('cover flow: its own animations: the three skies, their color, the effects of the grid, and Off; the grid keeps its own',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),L=k=>document.querySelector('#lookLayouts [data-layout='+k+']').click();await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);
    const drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(80)},set=(id,v)=>drawn(()=>{$(id).value=v;$(id).dispatchEvent(new Event('change',{bubbles:true}))}),lines=async()=>{const q=(await snapshot())[at+'theme.qml'];return ['motion','floating','flowTone','flowSides'].map(k=>new RegExp('property \\\\w+ '+k+': (.*)').exec(q)[1]).concat(/property string skyCode: (.{2})/.exec(q)[1].length,/"origami"/.test(/property var effects: (.*)/.exec(q)[1]))};
    const at2=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data.slice(0,3)];
    await drawn(()=>pack('Midnight'));await set('lookMotion','on');await set('motionFloat','snow');await drawn(()=>L('flow'));$('lookTabs').children[2].click();out.there=[$('flowFx').checkVisibility(),$('lookMotion').checkVisibility()||$('lookAttractMove').checkVisibility(),$('flowFx').value,$('flowTone').disabled];out.options=[...$('flowFx').options].slice(0,4).map(o=>o.value).join();
    const looks=[];for(const k of ['none','aurora','north','smoke']){await set('flowFx',k);looks.push(at2(100,300).join()+at2(1180,250).join())}out.looks=new Set(looks).size;out.tone=$('flowTone').disabled;
    await set('flowFx','aurora');await write();out.aurora=await lines();await set('flowTone','1');await write();out.own=await lines();await set('flowMotion','off');out.note=$('flowFxNote').textContent;await write();out.off=await lines();await reread();out.reread=[$('flowMotion').value,$('flowFx').value,$('flowTone').value];
    await set('flowFx','embers');out.on=$('flowMotion').value;await write();out.embers=await lines();await drawn(()=>L('grid'));out.grid=[$('motionFloat').value,$('lookMotion').checkVisibility()];await write();out.gridLines=await lines();return out`);
  assert.deepEqual(r.there,[true,false,'none',true]);assert.equal(r.options,'none,aurora,north,smoke');assert.equal(r.looks,4,'two backgrounds look the same');assert.equal(r.tone,false);
  assert.deepEqual(r.aurora.slice(0,5),['true','"aurora"','false','"turned"',2]);assert.deepEqual(r.own.slice(0,3),['true','"aurora"','true']);assert.deepEqual(r.off.slice(0,3),['false','"aurora"','true'],'the sky stands still, it does not go away');assert.match(r.note,/Nothing moves/);assert.deepEqual(r.reread,['off','aurora','1']);
  assert.equal(r.on,'on');assert.deepEqual(r.embers.slice(0,2),['true','"embers"']);assert.deepEqual(r.grid,['snow',true]);assert.deepEqual(r.gridLines.slice(0,4),['true','"snow"','false','"covers"']);
});
test('cover flow: a favorite has a gold star in the corner of its cover, flat or turned, when stars are on; the grid keeps its own',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(80)};await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);
    await drawn(()=>pack('Midnight'));await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());const sides=k=>drawn(()=>document.querySelector('#flowSides [data-sides='+k+']').click());await sides('covers');
    // The gold points above the texts, without the pale ones in the mirror image: how many, and the middle of them.
    const gold=()=>{const d=c.getContext('2d').getImageData(0,110,1280,640).data;let n=0,x=0,y=0;for(let i=0;i<d.length;i+=4)if(Math.abs(d[i]-255)+Math.abs(d[i+1]-207)+Math.abs(d[i+2]-51)<12){n++;x+=i/4%1280;y+=Math.floor(i/5120)}return n?[n,Math.round(x/n),Math.round(y/n)+110]:[0,0,0]};
    const star=()=>document.querySelector('#orderPages .slot-fav').click();out.none=gold();await drawn(()=>$('lookStars').click());out.on=gold();const mirror=()=>[...c.getContext('2d').getImageData(500,704,1,1).data];out.mirror=[mirror()];await drawn(star);out.flat=gold();out.mirror.push(mirror());await sides('turned');out.turned=gold();
    await drawn(()=>$('kioskBtn').click());out.kiosk=gold();await drawn(()=>$('kioskBtn').click());await drawn(()=>$('lookStars').click());out.off=gold();await drawn(()=>$('lookStars').click());await drawn(star);out.gone=gold();return out`);
  assert.deepEqual([r.none[0],r.on[0],r.off[0],r.gone[0]],[0,0,0,0],'a star that should not be there');assert.ok(r.flat[0]>700&&Math.abs(r.flat[1]-500)<6&&Math.abs(r.flat[2]-607)<8,`the star is not in the corner: ${r.flat}`);
  assert.ok(r.turned[0]>600&&r.turned[1]>455&&r.turned[1]<560&&r.turned[2]>585&&r.turned[2]<640,`the star is not on the turned box: ${r.turned}`);assert.ok(r.mirror[1][0]>r.mirror[0][0]+20,`no star in the mirror image: ${r.mirror.join(' / ')}`);assert.deepEqual(r.kiosk,r.turned,'kiosk mode keeps the stars that are there');
});
test('cover flow: the game stats are a quiet line above the game in the middle, without turning the side panel on',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(60)};await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);
    await drawn(()=>pack('Midnight'));await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());
    // Bright points just above the card in the middle, which starts at 154, and in the place below the names of the systems at the sides.
    const bright=(x,y,w,h)=>{const d=c.getContext('2d').getImageData(x,y,w,h).data;let n=0;for(let i=0;i<d.length;i+=4)if(Math.min(d[i],d[i+1],d[i+2])>190)n++;return n},there=()=>bright(450,122,380,26);out.without=there();
    for(const id of ['statPlays','statTime'])await drawn(()=>$(id).click());out.with=there();out.edge=[bright(300,122,120,26),bright(860,122,120,26)];out.note=$('statsNote').textContent;out.side=$('lookSide').checked;await write();out.file=(await snapshot())[at+'theme.qml'].split('\\n').filter(l=>/property (var gameStats|bool lookSide):/.test(l)).map(l=>l.trim());
    document.querySelector('#lookLayouts [data-layout=grid]').click();out.grid=$('statsNote').textContent;return out`);
  assert.ok(r.with>r.without+250,`no stats to see: ${r.without} ${r.with}`);assert.ok(Math.max(...r.edge)<60,`wider than the card: ${r.edge}`);assert.match(r.note,/^A small line above the game in the middle\. The preview shows example numbers\./);assert.equal(r.side,false);assert.deepEqual(r.file,['property bool lookSide: false','property var gameStats: (["plays","time"])']);assert.match(r.grid,/below the side panel, which is off/);
});
test('cover flow: Main, Highlight, Bottom bar and Background color it, or the system does; the choice without a picture is only for it',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(60)},set=(id,v)=>drawn(()=>{$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}));$(id).dispatchEvent(new Event('change',{bubbles:true}))});
    // The mean color of a place: the floor at the left, the bar at its left end, the line above the title.
    const mean=(x,y,w,h)=>{const d=c.getContext('2d').getImageData(x,y,w,h).data,s=[0,0,0];for(let i=0;i<d.length;i+=4)for(let k=0;k<3;k++)s[k]+=d[i+k];return s.map(v=>Math.round(v/(d.length/4)))},floor=()=>mean(10,700,60,40),bar=()=>mean(10,970,40,30),line=()=>mean(10,757,60,2),sky=()=>mean(0,130,330,400),backs=()=>[...$('lookBack').options].map(o=>o.value).includes('lights');
    await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());out.none=[$('look-main').disabled,$('lookGlow').checked];
    await drawn(()=>document.querySelector('#lookLayouts [data-layout=grid]').click()).catch(()=>0);await drawn(()=>pack('Midnight'));out.gridBacks=backs();await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());if($('lookGlow').checked)await drawn(()=>$('lookGlow').click());out.flowBacks=backs();
    await set('lookBack','lights');await set('look-main','#008000');await set('look-high','#ff0000');await set('look-bar','#0000ff');out.own=[floor(),bar(),line()];out.value=$('lookBack').value;const plain=sky();
    await drawn(()=>$('lookGlow').click());out.system=[floor(),bar(),line()];out.glowNote=$('glowNote').textContent;await drawn(()=>$('lookGlow').click());
    await set('lookBack','lava');out.picture=[sky(),plain];out.pictureValue=$('lookBack').value;await set('lookBack','lights');await write();const q=(await snapshot())[at+'theme.qml'];out.file=['#008000','#ff0000','#0000ff'].map(v=>q.includes('"'+v+'"'));out.lights=[/"lights":true/.test(q),q.includes('property bool flowLights: true')];
    await drawn(()=>document.querySelector('#lookLayouts [data-layout=grid]').click());out.back=[$('lookBack').value,backs()];return out`);
  assert.deepEqual(r.none,[false,true]);assert.deepEqual([r.gridBacks,r.flowBacks],[false,true]);const [f,b,l]=r.own;assert.ok(f[1]>f[0]+30&&f[1]>f[2]+30,`floor ${f}`);assert.deepEqual(b,[0,0,255]);assert.deepEqual(l,[255,0,0]);assert.equal(r.value,'lights');
  const [sf,sb,sl]=r.system;assert.ok(!(sf[1]>sf[0]+30&&sf[1]>sf[2]+30),`floor ${sf} did not take the color of the system`);assert.deepEqual(sb,[0,0,255]);assert.notDeepEqual(sl,[255,0,0]);assert.match(r.glowNote,/change from system to system/);
  assert.ok(r.picture[0].some((v,i)=>Math.abs(v-r.picture[1][i])>8),`no picture: ${r.picture}`);assert.equal(r.pictureValue,'lava');assert.deepEqual(r.file,[true,true,true]);assert.deepEqual(r.lights,[true,true]);assert.deepEqual(r.back,['lava',false]);
});
test('cover flow: text, logo, icon and color of a system are chosen in the Systems tab without the band, shown at the top, written and read back',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}${BAND_HELPERS}const out={},P=$('bandPop'),to=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(80)},L=k=>document.querySelector('#lookLayouts [data-layout='+k+']').click();
    // Bright points in the middle of the top, and those of the picture the test gives as a logo.
    const top=()=>c.getContext('2d').getImageData(330,16,620,68).data,bright=()=>{const d=top();let n=0;for(let i=0;i<d.length;i+=4)if(Math.min(d[i],d[i+1],d[i+2])>200)n++;return n},green=()=>{const d=top();let n=0;for(let i=0;i<d.length;i+=4)if(d[i+1]>200&&d[i]<60&&d[i+2]<60)n++;return n};
    await theme(${JSON.stringify(PATCHED_THEME)});await mk(drive,'ROMs/snes/metadata.pegasus.txt',${JSON.stringify(SNES_HEAD)});await mk(drive,'ROMs/snes/Delta.sfc','rom');await reread();$('lookBox').open=true;$('order-nes').click();pack('Lava');await shown();await to(()=>L('flow'));document.querySelector('#lookTabs [data-part="band"]').click();
    out.there=[$('bandBtn').checkVisibility(),$('bandTint').checkVisibility(),$('bandFont').value,$('bandFont').querySelector('[value=slant]').hidden,[...document.querySelectorAll('.band-face')].map(e=>e.dataset.folder).sort().join()];if(!$('lookGlow').checked)await to(()=>$('lookGlow').click());
    out.logo=bright();row('nes');out.pop=[P.matches(':popover-open'),$('bandPopBack').checkVisibility(),$('bandPopReset').disabled];await to(()=>choice('nes','name'));out.name=bright();await to(()=>icon('nes','none'));out.bare=bright();await to(()=>set($('bandPopText'),'I'));out.short=bright();
    row('nes').querySelector('[data-pick=logo]').click();await to(async()=>give('bandFile',await pic(300,100,'#00ff00'),'green.png'));out.green=green();await to(()=>color('nes','#fb1827'));closePop();function closePop(){if(P.matches(':popover-open'))$('bandPopDone').click()}
    const one=await toStick();out.rows=rowsIn(one.q);out.band=lines(one.q,/property (bool band|string bandFont):/);out.look=look(one.q).band;const all=Object.keys(await snapshot());out.lost=[...Object.values(out.rows).flatMap(v=>[v[3],v[5]]),...Object.values(JSON.parse(/property var glowBacks: \\((.*)\\)$/m.exec(one.q)[1]))].filter(f=>f&&!all.includes(at+f));out.glows=Object.keys(JSON.parse(/property var glowBacks: \\((.*)\\)$/m.exec(one.q)[1])).sort();
    await reread();await wait(300);out.reread=[green()>0,$('writeBtn').disabled];row('nes');await to(()=>$('bandPopReset').click());out.reset=[$('bandPopText').value,$('bandPopReset').disabled];closePop();await to(()=>$('lookUndo').click());
    // Grid without the band has nothing of it; the picture of the user's stays for later.
    await to(()=>L('grid'));out.grid=[bandIs(),$('bandTools').classList.contains('hidden')];const two=await toStick();out.files=await bandFiles();out.gridRows=rowsIn(two.q);return out`);
  assert.deepEqual(r.there,[false,false,'plain',true,'nes,snes']);assert.ok(r.logo>800,`no logo: ${r.logo}`);assert.deepEqual(r.pop,[true,false,true]);assert.notEqual(r.name,r.logo,'the name does not take the place of the logo');assert.ok(r.bare<r.name,'the icon stays');assert.ok(r.short<r.bare/2&&r.short>50,`the text did not change: ${r.bare} ${r.short}`);
  assert.ok(r.green>5000,`the user's logo is not shown: ${r.green}`);assert.deepEqual(r.rows.nes.slice(0,2),['I','#fb1827']);assert.match(r.rows.nes[3],/^assets\/sra-system-own-[0-9a-f]{8}\.png$/);assert.equal(r.rows.nes[5],'');assert.match(r.rows.snes[3],/snes-ffffff/);assert.deepEqual(r.band,['property bool band: false','property string bandFont: "plain"']);assert.equal(r.look.on,false);
  assert.deepEqual(r.lost,[],'the menu asks for pictures that are not on the stick');assert.deepEqual(r.glows,['nes','snes']);assert.deepEqual(r.reread,[true,true]);assert.deepEqual(r.reset,['',true]);assert.deepEqual(r.grid,[false,false]);assert.match(r.files.join(),/^sra-system-own-[0-9a-f]{8}\.png$/);assert.deepEqual(r.gridRows,{});
});
test('look: a cover flow made on a new stick gets the band when it turns into a grid, and a band that was disabled stays off',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out=[],c=$('lookCanvas'),to=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(60)},L=k=>to(()=>document.querySelector('#lookLayouts [data-layout='+k+']').click());
    await theme(${JSON.stringify(PATCHED_THEME)});await reread();$('lookBox').open=true;await L('flow');await to(()=>{$('look-main').value='#203040';$('look-main').dispatchEvent(new Event('input',{bubbles:true}));$('look-main').dispatchEvent(new Event('change',{bubbles:true}))});
    out.push(c.dataset.band);await L('grid');out.push(bandIs(),$('lookSide').checked);await to(()=>$('bandBtn').click());await L('flow');await L('grid');out.push(bandIs());await L('flow');await write();await reread();await L('grid');out.push(bandIs());
    // A look on the stick that says nothing about the band was made without it: it stays so.
    await write();const q=(await snapshot())[at+'theme.qml'];out.push(q.includes('"band":{"on":false}'));await theme(q.replace(/,?"band":\\{"on":false\\}/,''));await reread();out.push(bandIs(),$('writeBtn').disabled);packOn('Lava');out.push(bandIs());return out`);
  assert.deepEqual(r,['',true,true,false,false,true,false,true,false]);
});
test('cover flow: a click on the name of a system at the top goes there, and so does its arrow',async()=>{
  await usb();const r=await run(`$('arcadePanels').checked=false;${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(60)},pick=(x,y)=>{const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:b.left+x*b.width/1280,clientY:b.top+y*b.height/1024}))},tab=()=>document.querySelector('#orderTabs [aria-selected=true]')?.dataset.folder;
    for(const f of ['snes','gba'])await mk(drive,'ROMs/'+f+'/metadata.pegasus.txt','collection: '+f+'\\nextensions: '+(f==='snes'?'sfc':'gba')+'\\n');await mk(drive,'ROMs/snes/One.sfc','rom 1');await mk(drive,'ROMs/gba/Two.gba','rom 2');
    await theme(${JSON.stringify(KIT_THEME)});await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());out.start=tab();c.scrollIntoView({block:'center'});await wait(100);const top=scrollY;
    const right=[1069,50],left=[211,50];out.right=[];for(let i=0;i<8;i++){await drawn(()=>pick(...right));out.right.push(tab());if(tab()==='nes')break}out.left=[];for(let i=0;i<8;i++){await drawn(()=>pick(...left));out.left.push(tab());if(tab()==='nes')break}
    // The arrows: white at the outer side of the names. The name in the middle does nothing, nor does the place below the names.
    const light=(x,w)=>{const d=c.getContext('2d').getImageData(x,36,w,26).data;let n=0;for(let i=0;i<d.length;i+=4)if(Math.min(d[i],d[i+1],d[i+2])>215)n++;return n};out.arrows=[light(20,210),light(1050,210)];
    await drawn(()=>pick(640,50));out.middle=tab();await drawn(()=>pick(60,130));out.below=tab();out.moved=Math.abs(scrollY-top);return out`);
  assert.equal(r.start,'nes');assert.ok(r.right.length>=3,String(r.right));for(const f of ['snes','gba','nes'])assert.ok(r.right.includes(f),`${f} missing: ${r.right}`);assert.equal(r.right.at(-1),'nes');
  assert.deepEqual(r.left,[...r.right.slice(0,-1).reverse(),'nes'],'not the same way back');assert.ok(Math.min(...r.arrows)>20,`no arrows: ${r.arrows}`);assert.deepEqual([r.middle,r.below],['nes','nes']);assert.ok(r.moved<5,`the page jumped: ${r.moved}`);
});
test('cover flow: other covers from libretro and LaunchBox stand beside the default; one is chosen, undone and written',async()=>{
  await usb('SonicUpdate.state',null,{});const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${PICS}const out={},c=$('lookCanvas');${PIC_START}await mk(drive,'ROMs/nes/Game (USA).nes','rom g');
    const redBox=await shape(350,500,'#ff0000'),blueBox=await shape(350,500,'#0000ff'),greenBox=await shape(700,1000,'#00ff00');have.boxes={'Game (USA)':redBox,'Game (Japan)':blueBox,'Game (Europe)':redBox,'Game (Korea)':()=>new Response('',{status:404}),Alpha:redBox};
    const lbAsked=[];web['/launchbox/find']=(u,o)=>{const g=JSON.parse(o.body).games,w=g.filter(x=>x.covers);lbAsked.push(...w.map(x=>[x.system,...x.titles]));return new Response(JSON.stringify({ready:true,games:Object.fromEntries(w.map(x=>[x.id,{n:'x',c:x.titles.some(t=>/^Game/.test(t))?[['b','Japan','blue.jpg'],['a','Europe','green.jpg'],['f','','gone.jpg']]:[]}]))}))};
    web['/launchbox/logo/']=u=>{const b=u.endsWith('blue.jpg')?blueBox:u.endsWith('green.jpg')?greenBox:null;return b?new Response(b,{headers:{'content-type':'image/png'}}):new Response('',{status:404})};
    await reread();$('lookBox').open=true;$('order-nes').click();await wait(200);const drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(80)},mid=()=>{const [R,G,B]=c.getContext('2d').getImageData(640,300,1,1).data;return R>200&&B<90&&G<90?'red':G>200&&B<90?'green':B>200&&R<90?'blue':'card'};
    const tiles=()=>[...$('coverTiles').children].map(b=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':'')),done=async()=>{await until(()=>COVERTEXT()!=='Looking for other covers…'&&$('coverTiles').children.length);await wait(50)},COVERTEXT=()=>$('coverOwnStatus').textContent,go=async v=>drawn(()=>{$('coverGame').value=v;$('coverGame').dispatchEvent(new Event('change',{bubbles:true}))});
    await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());await go('nes/game (usa).nes');out.closed=[$('coverTiles').checkVisibility(),lbAsked.length];
    // Before a search the default is the card with the logo.
    $('coverMoreBtn').click();await done();out.first=tiles();out.asked=lbAsked;
    $('coversBtn').click();await until(()=>$('coversBtn').textContent==='Find covers'&&!$('coversBtn').disabled);await wait(200);out.found=[tiles(),mid()];
    const tile=n=>[...$('coverTiles').children].find(b=>b.textContent.includes(n));await drawn(()=>tile('flyer').click());out.taken=[tiles(),mid(),COVERTEXT(),$('coverUndoBtn').checkVisibility()];await drawn(()=>tile('Default').click());out.back=[tiles(),mid(),COVERTEXT()];
    await drawn(()=>tile('Japan').click());out.blue=mid();
    // Another game: its own covers. Then back: nothing is asked for again.
    await go('nes/charlie.nes');await done();out.none=[tiles(),COVERTEXT()];const n=lbAsked.length;await go('nes/game (usa).nes');await wait(600);out.again=[tiles(),lbAsked.length-n];
    await write();const f=await file('ROMs/nes/media/Game (USA)/poster.jpg');out.file=[await pixel(f),(await f.slice(0,200).text()).includes('SonicRetroARCH')];await reread();await go('nes/game (usa).nes');await until(()=>/on the USB/.test(tiles()[0]));await done();out.stick=tiles();$('coverMoreBtn').click();out.shut=$('coverTiles').checkVisibility();return out`);
  assert.deepEqual(r.closed,[false,0]);assert.equal(r.first[0],'LogoDefaultlogo card*');assert.deepEqual(r.first.slice(1).sort(),['LaunchBoxEurope, flyer','libretroJapan','libretroUSA'],'the same picture twice, or one that is not there');assert.ok(r.first[1]==='libretroUSA','not the nearest first');assert.deepEqual(r.asked[0].slice(0,2),['nes','Game (USA)']);
  assert.deepEqual(r.found,[['Defaultlibretro*','libretroJapan','LaunchBoxEurope, flyer'],'red']);assert.deepEqual(r.taken,[['Defaultlibretro','libretroJapan','LaunchBoxEurope, flyer*'],'green','The cover from LaunchBox for Game (USA) is in the preview. Saved when you write to the USB.',true]);assert.deepEqual(r.back,[['Defaultlibretro*','libretroJapan','LaunchBoxEurope, flyer'],'red','']);assert.equal(r.blue,'blue');
  assert.deepEqual(r.none,[['LogoDefaultlogo card*'],'No other covers were found for this game.']);assert.deepEqual(r.again,[['Defaultlibretro','libretroJapan*','LaunchBoxEurope, flyer'],0]);assert.deepEqual(r.file[0].slice(0,2),[350,500]);assert.ok(r.file[0][4]>240);assert.equal(r.file[1],false);assert.equal(r.stick[0],'Defaulton the USB*');assert.equal(r.stick.length,4);assert.equal(r.shut,false);
});
test('cover flow: an own cover for a game, also one of another system that none was found for: shown, undone, written, and never replaced',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${PICS}const out={},c=$('lookCanvas');${PIC_START}await mk(drive,'ROMs/snes/metadata.pegasus.txt','collection: snes\\nextensions: sfc\\n');await mk(drive,'ROMs/fbneo/metadata.pegasus.txt','collection: fbneo\\nextensions: zip\\n');
    for(const n of ['One','Two'])await mk(drive,'ROMs/snes/'+n+'.sfc','rom '+n);await mk(drive,'ROMs/fbneo/coin.zip','rom');await reread();$('lookBox').open=true;$('order-snes').click();await wait(200);have.boxes={One:await shape(700,500,'#00ff00'),Alpha:await shape(350,500,'#00ff00'),Bravo:await shape(350,500,'#00ff00')};
    const drawn=async f=>{const was=c.dataset.drawn;await f();await until(()=>c.dataset.drawn!==was);await wait(80)},mid=()=>{const [R,G,B]=c.getContext('2d').getImageData(640,300,1,1).data;return R>200&&B<90?'red':G>200&&B<90?'green':B>200?'blue':'card'},note=()=>$('coverOwnStatus').textContent,groups=()=>[...$('coverGame').querySelectorAll('optgroup')].map(g=>[g.label,...[...g.children].map(o=>o.textContent)].join());
    const mine=async(w,h,color)=>{const t=new DataTransfer();t.items.add(new File([typeof w==='string'?w:await shape(w,h,color)],'mine.png',{type:'image/png'}));$('coverOwnBtn').click();$('coverFile').files=t.files;const was=c.dataset.drawn;$('coverFile').dispatchEvent(new Event('change'));await until(()=>c.dataset.drawn!==was);await wait(80)},go=async v=>drawn(()=>{$('coverGame').value=v;$('coverGame').dispatchEvent(new Event('change',{bubbles:true}))});
    $('coverFile').click=()=>{};await drawn(()=>document.querySelector('#lookLayouts [data-layout=flow]').click());out.size=/375 × 500.*560 × 400/.test($('coverFile').closest('.lk').textContent);out.before=groups();
    $('coversBtn').click();await until(()=>$('coversBtn').textContent==='Find covers'&&!$('coversBtn').disabled);await wait(150);out.groups=groups();
    // The found one is green. An own one takes its place, and Undo brings the found one back.
    await go('snes/one.sfc');out.found=mid();await mine(1400,1000,'#ff0000');out.own=[mid(),note(),$('coverUndoBtn').checkVisibility()];await mine(1400,1000,'#0000ff');out.second=mid();await drawn(()=>$('coverUndoBtn').click());out.undone=[mid(),note(),$('coverUndoBtn').checkVisibility()];await mine(1400,1000,'#ff0000');
    await mine('no picture');out.bad=[note(),mid()];
    // One of another system: its menu opens. It is small.
    await go('!fbneo/coin.zip');out.arcade=[$('coverGame').value,mid()];await mine(120,160,'#ff0000');out.small=[note(),mid()];out.left=groups()[0];
    out.result=(await write())[1];const f=n=>file('ROMs/'+n+'/poster.jpg'),marked=async b=>(await b.slice(0,200).text()).includes('SonicRetroARCH');out.one=[await pixel(await f('snes/media/One')),await marked(await f('snes/media/One')),await marked(await f('nes/media/Alpha'))];out.coin=(await pixel(await f('fbneo/media/coin'))).slice(0,2);
    await reread();$('order-snes').click();await wait(200);await go('snes/one.sfc');out.reread=mid();await mine(375,500,'#0000ff');out.over=mid();await write();out.final=(await pixel(await f('snes/media/One'))).slice(0,2);return out`);
  assert.ok(r.size);assert.equal(r.before.length,1);assert.equal(r.groups.length,2);assert.match(r.groups[0],/^No cover found,/);for(const n of ['Two','Charlie'])assert.ok(r.groups[0].includes(n),r.groups[0]);assert.equal(r.found,'green');
  assert.deepEqual(r.own,['red','Your cover for One is in the preview. Saved when you write to the USB.',true]);assert.equal(r.second,'blue');assert.deepEqual(r.undone,['green','',false]);assert.deepEqual(r.bad,['That file could not be read as a picture. Try a PNG or JPG.','red']);
  assert.deepEqual(r.arcade,['fbneo/coin.zip','card']);assert.match(r.small[0],/It is small \(120 × 160 pixels\), so it can look blurry/);assert.equal(r.small[1],'red');assert.doesNotMatch(r.left,/coin/i);
  assert.match(r.result,/Covers for 4 games saved\./);assert.deepEqual(r.one[0].slice(0,2),[560,400]);assert.ok(r.one[0][2]>240&&r.one[0][3]<20);assert.deepEqual(r.one.slice(1),[false,true],'an own cover has our mark, or a found one has not');assert.deepEqual(r.coin,[120,160]);
  assert.deepEqual([r.reread,r.over],['red','blue']);assert.deepEqual(r.final,[375,500]);
});
test('look: its parts open one at a time beside the preview, and step 6 names the look',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},seen=id=>+$(id).checkVisibility(),part=n=>$('lookTabs').querySelector('[data-part='+n+']'),open=()=>['lookPacks','look-main','lookSide','lookAttract','soundVol','lookCanvas','lookKit'].map(seen).join(''),lines=()=>[...$('writeSummary').rows].map(r=>r.cells[0].textContent);
    await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await theme(${JSON.stringify(KIT_THEME)});await reread();out.fold=[$('step5').classList.contains('waiting'),seen('lookBox')];
    $('lookBox').open=true;pack('Midnight');await shown();await wait(100);out.look=open();part('motion').click();out.motion=open();part('extras').click();out.extras=open();part('sound').click();out.sound=open();part('look').click();
    out.back=[open(),part('look').getAttribute('aria-selected'),part('sound').getAttribute('aria-selected'),getComputedStyle(document.querySelector('.look-stay')).position];
    out.alone=lines();choose('goodfb');await wait(150);out.both=lines();
    out.under=$('look-main').getBoundingClientRect().top>$('lookCanvas').getBoundingClientRect().bottom&&$('lookPreview').parentNode.contains($('lookRandom'));const val=()=>['look-main','look-high','look-bar','lookBack'].map(i=>$(i).value),light=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4).reduce((t,v,i)=>t+v*[.2126,.7152,.0722][i],0),con=(a,b)=>{const [x,y]=[light(a),light(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)};
    tick('lookSide',true);out.random=[];for(let i=0;i<40;i++){btn('lookRandom');out.random.push(val());const b=$('lookRandom').getBoundingClientRect(),c=$('lookCanvas').getBoundingClientRect();out.places=[...new Set([...(out.places||[]),[b.left-c.left,b.top-c.top].map(Math.round).join()])]}out.name=state();out.side=$('lookSide').checked;out.contrast=Math.min(...out.random.flatMap(([m,h,b])=>[con('#ffffff',m),con('#ffffff',b),con(h,m),con(h,b)]));
    $('lookKit').click();btn('lookRandom');out.fromKit=state();pack('Midnight');
    out.options=[getComputedStyle($('layoutOpt')).display,$('arcadePanels').closest('label').children.length,$('arcadePanels').closest('label').textContent.trim()];return out`);
  assert.deepEqual(r.fold,[false,1]);assert.deepEqual([r.look,r.motion,r.extras,r.sound],['1110011','0001011','0000011','0000111'],'packs, colors and side panel | attract mode | extras | music; the preview and the buttons below stay');
  assert.deepEqual(r.back,['1110011','true','false','sticky']);
  assert.deepEqual(r.alone,['Menu look: Midnight']);assert.deepEqual(r.both.slice(0,2),['Arcade: 1 game','Menu look: Midnight'],'not "Menu order: the look"');
  assert.ok(r.under,'colors and background are not under the preview');assert.equal(new Set(r.random.map(x=>x.slice(0,3).join())).size,40);assert.ok(r.random.every((x,i)=>!i||x[3]!==r.random[i-1][3]),'the same background twice in a row');assert.ok(r.random.every(x=>x[3]&&!['own','kit'].includes(x[3])));
  assert.equal(r.places.length,1,`the button moved: ${r.places.join(' | ')}`);
  assert.ok(r.contrast>=4.49,`text or highlight is hard to see: ${r.contrast}`);assert.equal(r.name,'My own look · changed');assert.ok(r.side,'the side panel went off');assert.equal(r.fromKit,'My own look · changed');
  assert.deepEqual(r.options,['grid',2,'Make a control picture for each arcade, NES and Genesis game, and each other console game with known controls (shown in the menu)']);
});
test('steps 4, 5 and 6 turn green when the write went well, and step 6 goes back when the next write starts',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},green=()=>[1,2,3,4,5,6].map(n=>+$('step'+n).classList.contains('done')).join('');
    await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await theme(${JSON.stringify(KIT_THEME)});await reread();choose('goodfb');await wait(150);out.before=green();
    let stop=answer([true,true,true]);await write();stop();await wait(300);out.after=[green(),$('writeTitle').textContent];
    let during='';const eye=new MutationObserver(()=>{if(document.body.dataset.writing&&!during)during=green()});eye.observe($('step6'),{attributes:true});
    $('order-arcade').click();await wait(100);$('orderNameBtn').click();await wait(100);stop=answer([true,true,true]);await write();stop();eye.disconnect();await wait(300);out.again=[during[5],green()];return out`);
  assert.equal(r.before,'111000');assert.deepEqual(r.after,['111111','Games added']);assert.deepEqual(r.again,['0','111111']);
});
test('credits: folded until opened, Team Encoder is first, and the picture beside them shows only when its file is there',async()=>{
  await usb();const r=await run(`const i=$('creditsPic'),seen=()=>i.checkVisibility(),box=$('creditsBox'),out={fold:[box.open,box.querySelector('summary').textContent,document.querySelector('#credits dl').checkVisibility()],src:i.getAttribute('src'),first:[document.querySelector('#credits dt').textContent,document.querySelector('#credits dd').textContent,[...document.querySelectorAll('#credits dd')[0].querySelectorAll('a')].map(a=>a.href)]};box.querySelector('summary').click();await wait(50);out.open=[box.open,document.querySelector('#credits dl').checkVisibility()];i.src='templates/none.png';await wait(500);out.missing=seen();
    i.src=URL.createObjectURL(red);await wait(500);out.there=[seen(),i.closest('footer').id,i.getBoundingClientRect().width<=280];return out`);
  assert.deepEqual([r.fold,r.open],[[false,'Credits',false],[true,true]],'closed at first, a click opens it');assert.equal(r.src,'templates/credits.png');assert.deepEqual(r.first,['Cabinet mod','Mystery Meets Sonic by Team Encoder: the original Sonic cabinet mod that everything here starts from.',['https://team-encoder.com/sonic','https://team-encoder.com/']],'Team Encoder is first in the credits');assert.equal(r.missing,false);assert.deepEqual(r.there,[true,'credits',true]);
});
test('Technical Details: the pictures of the cabinet load, fit, keep their shape, and a click opens the large one',async()=>{
  await usb();const r=await run(`$('creditsBox').open=true;$('techBox').open=true;const all=[...document.querySelectorAll('#cabPics img')];all.forEach(i=>i.loading='eager');await until(()=>all.every(i=>i.complete));const box=$('techBox').getBoundingClientRect();
    return all.map(i=>{const b=i.getBoundingClientRect();return {loaded:i.naturalWidth>0,size:i.naturalWidth===+i.getAttribute('width')&&i.naturalHeight===+i.getAttribute('height'),fits:b.width>0&&b.left>=box.left&&b.right<=box.right+1,shape:getComputedStyle(i).objectFit==='contain'||Math.abs(b.width/b.height-i.naturalWidth/i.naturalHeight)<.05,link:i.closest('a').getAttribute('href')===i.getAttribute('src')&&i.closest('a').target==='_blank',words:!!i.alt&&!!i.closest('figure').querySelector('figcaption').textContent}})`);
  assert.equal(r.length,2);for(const i of r)assert.deepEqual(i,{loaded:true,size:true,fits:true,shape:true,link:true,words:true});
});
// The games are the real ones in app/homebrew: the test reads their list from the test server.
test('homebrew: the small button in step 2 adds the manager\'s own Genesis games with menu text, logo, side picture and control picture; a newer build replaces an old one',async()=>{
  await usb();const r=await run(`${mkfiles}
    for(const [p,t] of Object.entries({'cabinet-kit/kit.txt':'202612191','ROMs/megadrive/metadata.pegasus.txt':${JSON.stringify(MD_LF)}}))await mk(drive,p,t);
    web['/drives']=()=>new Response(JSON.stringify([{root:'X:\\\\',label:'USB',free:5*2**30,total:8*2**30}]));
    const list=await (await realFetch('/homebrew/index.json')).json(),slop=list.games.find(g=>g.file==='Slop Storm.bin');
    // An older build of the same size is on the stick, and the user's own logo for the other game.
    await mk(drive,'ROMs/megadrive/Slop Storm.bin',new Blob([new Uint8Array(slop.size).fill(55)]));await mk(drive,'ROMs/megadrive/media/Star Trawler/logo.png','MY OWN LOGO');await mk(drive,'ROMs/megadrive/Other.md','rom');
    const texts=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){texts.push(String(t));return fill.call(this,t,...a)};
    const out={names:list.games.map(g=>g.file)};$('usbBtn').click();await until(()=>/GB/.test($('usbFree').textContent));
    out.button=[$('addHomebrewBtn').textContent,$('addHomebrewBtn').getAttribute('aria-checked'),!!$('addHomebrewBtn').querySelector('svg.mug')];$('addHomebrewBtn').click();await until(()=>$('addHomebrewBtn').getAttribute('aria-checked')==='true');
    out.first=document.querySelectorAll('#orderPages .slot[data-key] img[src^="blob:"]').length;out.toast=$('toast').textContent;out.tab=document.querySelector('#tabs .tab[aria-selected=true]')?.id;out.chips=$('scanSummary').textContent;
    out.rows=[...document.querySelectorAll('.console-row')].map(r=>r.dataset.file+' | '+(r.querySelector('input').checked?'x':'-'));
    // Their own pictures are loaded with them: step 4 shows each game's logo before anything is written.
    [...document.querySelectorAll('#orderTabs .tab')].find(t=>/Genesis/.test(t.textContent))?.click();await wait(400);
    out.logos=[...document.querySelectorAll('#orderPages .slot[data-key]')].filter(x=>x.querySelector('img[src^="blob:"]')).map(x=>x.querySelector('.slot-name').textContent).sort();
    out.summary=$('writeSummary').textContent;
    tick('arcadePanels',true);$('writeBtn').click();await wait(50);await until(written);out.result=result()[1];const s=await snapshot();
    out.rom=[s['ROMs/megadrive/Slop Storm.bin'].length>1000,/SEGA (MEGA DRIVE|GENESIS)/.test(s['ROMs/megadrive/Slop Storm.bin']),/SEGA (MEGA DRIVE|GENESIS)/.test(s['ROMs/megadrive/Star Trawler.bin']||'')];
    out.meta=s['ROMs/megadrive/metadata.pegasus.txt'];out.media=Object.keys(s).filter(k=>k.startsWith('ROMs/megadrive/media/')&&!k.endsWith('/')).sort();out.own=s['ROMs/megadrive/media/Star Trawler/logo.png'];
    out.png=['Slop Storm/logo.png','Slop Storm/boxFront.png','Slop Storm/panel.png','Star Trawler/boxFront.png','Star Trawler/panel.png'].map(k=>s['ROMs/megadrive/media/'+k].slice(1,4));
    out.texts=['AIM AND FIRE','DELETE KEY (BOMB)','FIRE','THROW NET','SEND CREW','LIGHTS THE D-PAD','LIGHTS A'].filter(t=>texts.includes(t));
    $('writeBtn').click();await wait(50);await until(written);out.again=result()[1];
    // The mug in place of the score, in both lists; a game with a score keeps it, and one without either shows nothing.
    out.mugs=[[...document.querySelectorAll('.console-row')].map(r=>!!r.querySelector('.brew svg.mug')&&!r.querySelector('.rating')),[...document.querySelectorAll('#orderPages .slot[data-key]')].map(s=>s.querySelector('.slot-name').textContent+' '+!!s.querySelector('.slot-meta .brew svg.mug')).sort()];
    // Off takes them out of the lists, not off the stick; on brings them back.
    const count=()=>document.querySelectorAll('.console-row').length;$('addHomebrewBtn').click();await wait(100);out.off=[$('addHomebrewBtn').getAttribute('aria-checked'),count(),$('writeBtn').disabled,'ROMs/megadrive/Slop Storm.bin' in await snapshot()];
    $('addHomebrewBtn').click();await until(()=>$('addHomebrewBtn').getAttribute('aria-checked')==='true');out.on=[count(),document.querySelectorAll('.console-row input:checked').length];return out`);
  assert.deepEqual(r.mugs,[[true,true,true],['Other false','Pad Tester true','Slop Storm true','Star Trawler true']]);assert.deepEqual(r.off,['false',0,true,true]);assert.deepEqual(r.on,[3,3]);
  assert.deepEqual(r.names,['Slop Storm.bin','Star Trawler.bin','Pad Tester.bin']);assert.deepEqual(r.button,['Homebrew games','false',true]);
  assert.equal(r.toast,'3 homebrew Genesis games added: Slop Storm, Star Trawler, Pad Tester.');assert.equal(r.tab,'tab-megadrive');assert.match(r.chips,/Genesis\s*3/);
  assert.deepEqual(r.rows,['Homebrew/Pad Tester.bin | x','Homebrew/Slop Storm.bin | x','Homebrew/Star Trawler.bin | x']);
  assert.deepEqual(r.logos,['Pad Tester','Slop Storm','Star Trawler'],'the logos were not loaded with the games: '+r.summary);assert.doesNotMatch(r.result,/you chose/);
  assert.match(r.result,/3 games copied\. 3 games named in the menu by this manager\./);assert.equal(r.first,3,'step 4 was drawn without the logos at first');assert.match(r.result,/8 homebrew pictures written\./);assert.match(r.result,/4 control pictures made for console games\./);
  assert.deepEqual(r.rom,[true,true,true],'the old build was not replaced');
  assert.match(r.meta,/game: Slop Storm\nfile: Slop Storm\.bin\n(sort-by: \d+\n)?developer: Homebrew\nrelease: 2026\ngenre: Shooter\nplayers: 1\ndescription: Homebrew twin-stick shooter/);
  assert.match(r.meta,/game: Star Trawler\nfile: Star Trawler\.bin\n(sort-by: \d+\n)?developer: Homebrew\nrelease: 2026\ngenre: Shooter\nplayers: 2\ndescription: Homebrew shooter for the Genesis\./);
  assert.match(r.meta,/game: Pad Tester\nfile: Pad Tester\.bin\n(sort-by: \d+\n)?developer: Homebrew\nrelease: 2026\ngenre: Utility\nplayers: 2\ndescription: Homebrew controller tester for the Genesis\./);
  assert.deepEqual(r.media,['ROMs/megadrive/media/Other/panel.png','ROMs/megadrive/media/Pad Tester/boxFront.png','ROMs/megadrive/media/Pad Tester/logo.png','ROMs/megadrive/media/Pad Tester/panel.png','ROMs/megadrive/media/Pad Tester/poster.jpg','ROMs/megadrive/media/Slop Storm/boxFront.png','ROMs/megadrive/media/Slop Storm/logo.png','ROMs/megadrive/media/Slop Storm/panel.png','ROMs/megadrive/media/Slop Storm/poster.jpg','ROMs/megadrive/media/Star Trawler/boxFront.png','ROMs/megadrive/media/Star Trawler/logo.png','ROMs/megadrive/media/Star Trawler/panel.png','ROMs/megadrive/media/Star Trawler/poster.jpg']);
  assert.equal(r.own,'MY OWN LOGO','the user\'s own logo was replaced');assert.deepEqual(r.png,['PNG','PNG','PNG','PNG','PNG']);
  assert.deepEqual(r.texts,['AIM AND FIRE','DELETE KEY (BOMB)','FIRE','THROW NET','SEND CREW','LIGHTS THE D-PAD','LIGHTS A']);
  assert.match(r.again,/0 games copied, 3 already there\./);assert.doesNotMatch(r.again,/homebrew picture|control picture/,'pictures that are there were made again');
});
// The same three games from a folder of the user's, or on the stick already: known by their file name.
test('homebrew: a game from a folder or on the stick brings its logo, side picture and cover by itself; what the stick has stays',async()=>{
  await usb();const r=await run(`${mkfiles}
    await mk(drive,'cabinet-kit/kit.txt','202612191');await mk(drive,'ROMs/megadrive/metadata.pegasus.txt',${JSON.stringify(MD_LF)});await mk(drive,'${THEME_AT}theme.qml',${JSON.stringify(KIT_THEME)});
    web['/drives']=()=>new Response(JSON.stringify([{root:'X:\\\\',label:'USB',free:5*2**30,total:8*2**30}]));
    const rom=async n=>(await realFetch('/homebrew/'+encodeURIComponent(n))).blob(),M='ROMs/megadrive/media/';
    // On the stick: Slop Storm without pictures, and Star Trawler with the user's own logo and cover.
    await mk(drive,'ROMs/megadrive/Slop Storm.bin',await rom('Slop Storm.bin'));await mk(drive,'ROMs/megadrive/Star Trawler.bin',await rom('Star Trawler.bin'));await mk(drive,M+'Star Trawler/logo.png','MY OWN LOGO');await mk(drive,M+'Star Trawler/poster.jpg','MY OWN COVER');
    const out={},slots=()=>[...document.querySelectorAll('#orderPages .slot[data-key]')].map(s=>s.querySelector('.slot-name').textContent+' '+!!s.querySelector('img[src^="blob:"]')).sort(),sum=()=>$('writeSummary').textContent;
    $('usbBtn').click();await until(()=>/GB/.test($('usbFree').textContent));await until(()=>/1 cover/.test(sum()));
    out.usb=sum();out.slots=slots();out.ready=!$('writeBtn').disabled;out.leave=window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
    // From a folder, not with the switch.
    const o=await navigator.storage.getDirectory();try{await o.removeEntry('Own games',{recursive:true})}catch{}const roms=await o.getDirectoryHandle('Own games',{create:true});await put(roms,'Pad Tester.bin',await rom('Pad Tester.bin'));
    window.showDirectoryPicker=async()=>roms;$('addFolderBtn').click();await until(()=>document.querySelector('.console-row'));await wait(300);document.querySelector('.console-row input').click();await until(()=>/2 covers/.test(sum()));
    out.both=sum();out.slots2=slots();out.switch=$('addHomebrewBtn').getAttribute('aria-checked');
    // Unticked, its pictures go again; the ones of the games on the stick stay.
    document.querySelector('.console-row input').click();await wait(200);out.off=sum();document.querySelector('.console-row input').click();await wait(200);
    $('writeBtn').click();await wait(50);await until(written);out.result=result()[1];const s=await snapshot();
    out.media=Object.keys(s).filter(k=>k.startsWith(M)&&/(logo|boxFront)\\.png$|poster\\.jpg$/.test(k)).map(k=>k.slice(M.length)).sort();out.own=[s[M+'Star Trawler/logo.png'],s[M+'Star Trawler/poster.jpg']];out.meta=s['ROMs/megadrive/metadata.pegasus.txt'];
    await wait(400);out.after=sum();if(document.querySelector('.console-row input')?.checked)document.querySelector('.console-row input').click();await wait(200);out.end=sum();out.done=$('writeBtn').disabled;return out`);
  assert.match(r.usb,/1 logo, 1 cover, pictures for 2 homebrew games/);assert.deepEqual(r.slots,['Slop Storm true','Star Trawler true']);assert.ok(r.ready,'nothing to write');assert.ok(r.leave,'the page asks before it closes though the user chose nothing');
  assert.match(r.both,/2 logos, 2 covers, pictures for 2 homebrew games/);assert.deepEqual(r.slots2,['Pad Tester true','Slop Storm true','Star Trawler true']);assert.equal(r.switch,'false');assert.equal(r.off,r.usb);
  assert.match(r.result,/1 game copied\. 1 game named in the menu by this manager\./);assert.match(r.result,/7 homebrew pictures written\./);
  assert.deepEqual(r.media,['Pad Tester','Slop Storm','Star Trawler'].flatMap(n=>['boxFront.png','logo.png','poster.jpg'].map(f=>`${n}/${f}`)));assert.deepEqual(r.own,['MY OWN LOGO','MY OWN COVER'],'the user\'s own pictures were replaced');assert.match(r.meta,/game: Pad Tester\nfile: Pad Tester\.bin\n(sort-by: \d+\n)?developer: Homebrew/);
  assert.doesNotMatch(r.after+r.end,/logo|cover|pictures/,'written pictures wait again');assert.ok(r.done,'there is still something to write');
});
// Nothing gets lost: what an interrupted copy leaves, files that fail, a stick that is full or gone, and choices that are not written.
// mkfiles without the lists, to go with arcadeSetup, which has them.
const MKMORE=mkfiles.split('\n').filter(l=>!/const json|web\[|refreshListsBtn/.test(l)).join('\n');
const SAFE=`const fileAt=async p=>{let d=drive;const s=p.split('/'),n=s.pop();for(const x of s)d=await d.getDirectoryHandle(x);return (await d.getFileHandle(n)).getFile()},text=async p=>(await fileAt(p)).text(),leaving=()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
  const writable=FileSystemFileHandle.prototype.createWritable,failOn=(names,e)=>{FileSystemFileHandle.prototype.createWritable=function(...a){return names.includes(this.name)?Promise.reject(e):writable.apply(this,a)}},heal=()=>{FileSystemFileHandle.prototype.createWritable=writable;delete drive.keys};`;
test('safe copy: an empty game or picture that an interrupted copy left is replaced, for arcade, console and online games',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MKMORE}${SAFE}const out={};await serveKit(await make({...${JSON.stringify(BASEKIT)}}));
    for(const [p,b] of Object.entries({'ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)},'ROMs/fbneo/goodfb.zip':'','ROMs/fbneo/media/goodfb/panel.png':'','ROMs/nes/Mine.nes':'','ROMs/nes/Net One.nes':'','ROMs/nes/Net Two.nes':''}))await mk(drive,p,b);
    web['archive.org/metadata/mynes']=()=>new Response(JSON.stringify({metadata:{title:'x'},files:[{name:'Net One.nes',size:'7'},{name:'Net Two.zip',size:'0'}]}));
    const zipped=await make({'Net Two.nes':'NET TWO'});web['cors.archive.org/cors/mynes/']=u=>new Response(u.includes('Two')?zipped:'NET ONE');
    const g=await fresh('NESROMS');await mk(g,'Mine.nes','MY GAME');await addFolder(g);$('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden'));await wait(300);
    $('addArchiveBtn').click();$('archiveSys').value='nes';$('archiveSys').dispatchEvent(new Event('change'));$('archiveIdInput').value='mynes';$('archiveLoadBtn').click();await until(()=>$('archiveOverlay').classList.contains('hidden'));
    await tab('arcade');choose('goodfb');await tab('nes');tick('fitsOnly',false);await wait(100);for(const i of document.querySelectorAll('.console-row input'))if(!i.checked)i.click();out.picked=document.querySelectorAll('.console-row input:checked').length;const stop=answer([true,true]);out.result=await write();stop();
    out.files=[(await fileAt('ROMs/fbneo/goodfb.zip')).size>0,await text('ROMs/nes/Mine.nes'),await text('ROMs/nes/Net One.nes'),await text('ROMs/nes/Net Two.nes')];out.panel=(await fileAt('ROMs/fbneo/media/goodfb/panel.png')).size;return out`);
  assert.equal(r.picked,3);assert.deepEqual(r.files,[true,'MY GAME','NET ONE','NET TWO'],r.result.join(' '));assert.ok(r.panel>1000,'the empty control picture stayed');assert.equal(r.result[0],'Games added',r.result[1]);assert.match(r.result[1],/1 zip copied.*3 games copied \(2 online\)/);
  console.log(`      (a control picture is ${r.panel} bytes)`);
});
test('safe copy: a file of another size stays, is named, and is replaced only when it is ticked; a replacement that fails leaves it',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MKMORE}${SAFE}const out={};await serveKit(await make({...${JSON.stringify(BASEKIT)}}));for(const [p,b] of Object.entries({'ROMs/nes/metadata.pegasus.txt':${JSON.stringify(NES_HEAD)},'ROMs/fbneo/goodfb.zip':'my own zip','ROMs/nes/Mine.nes':'my own version'}))await mk(drive,p,b);
    const g=await fresh('NESROMS');await mk(g,'Mine.nes','MY GAME');await addFolder(g);$('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden'));await wait(300);
    choose('goodfb');await tab('nes');$('selectAllBtn').click();const stop=answer([]);out.first=await write();const box=$('writeKept'),names=()=>[...box.querySelectorAll('input')].map(i=>i.value);out.box=[box.classList.contains('hidden'),names(),$('replaceBtn').disabled,box.textContent];out.kept=[await text('ROMs/fbneo/goodfb.zip'),await text('ROMs/nes/Mine.nes')];
    const again=async(...ticks)=>{for(const i of box.querySelectorAll('input'))if(ticks.includes(i.value))i.click();$('replaceBtn').click();await wait(50);await until(written);return result()};
    failOn(['Mine.nes'],new Error('bad spot'));out.fail=await again('ROMs/nes/Mine.nes');heal();out.still=await text('ROMs/nes/Mine.nes');await write();
    out.one=await again('ROMs/nes/Mine.nes');out.after=[await text('ROMs/fbneo/goodfb.zip'),await text('ROMs/nes/Mine.nes'),names()];
    out.two=await again('ROMs/fbneo/goodfb.zip');out.last=[(await fileAt('ROMs/fbneo/goodfb.zip')).size>50,box.classList.contains('hidden')];stop();out.asked=titles;return out`);
  assert.equal(r.first[0],'Games added, with problems');assert.deepEqual(r.box.slice(0,3),[false,['ROMs/fbneo/goodfb.zip','ROMs/nes/Mine.nes'],true]);assert.match(r.box[3],/on the USB: 14 B, yours: 7 B/);assert.deepEqual(r.kept,['my own zip','my own version']);
  assert.match(r.fail[1],/Not copied: Mine\.nes \(bad spot\)\./);assert.equal(r.still,'my own version','a failed replacement took the old file');
  assert.deepEqual(r.after,['my own zip','MY GAME',['ROMs/fbneo/goodfb.zip']]);assert.equal(r.two[0],'Games added',r.two[1]);assert.deepEqual(r.last,[true,true]);assert.deepEqual(r.asked,[]);
});
test('safe copy: a file that fails does not stop the others; a full stick or one that is pulled out does, and the page says what was finished',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MKMORE}${ARRANGE_HELPERS}${SAFE}const out={},full=new DOMException('no space','QuotaExceededError');await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});
    const g=await fresh('NESROMS');for(const n of ['Ann','Bob','Cat'])await mk(g,n+'.nes','GAME '+n);await addFolder(g);for(const n of ['goodfb','neogame','robotron'])choose(n);await reread();await tab('nes');$('selectAllBtn').click();await wait(100);
    const list=async()=>Object.keys(await snapshot()).filter(k=>/^ROMs\\/\\w+\\/[^/]+\\.(zip|nes)$/.test(k)).map(k=>k.slice(5)).sort(),meta=()=>text('ROMs/fbneo/metadata.pegasus.txt'),stop=answer([]);
    // One arcade zip, one BIOS zip and one console game fail. A favorite whose copy failed stays a favorite.
    $('order-nes').click();slot('Bob').querySelector('.slot-fav').click();out.star=true;failOn(['goodfb.zip','neogeo.zip','Bob.nes'],new Error('bad spot'));out.some=await write();out.files=await list();out.meta=await meta();out.leave=leaving();out.fav=$('order-favorites').textContent;
    heal();out.again=await write();out.all=await list();out.meta2=await meta();out.leave2=leaving();
    for(const p of ['fbneo/goodfb.zip','fbneo/neogame.zip','mame/robotron.zip','nes/Ann.nes','nes/Bob.nes','nes/Cat.nes']){const [d,n]=p.split('/');await (await (await drive.getDirectoryHandle('ROMs')).getDirectoryHandle(d)).removeEntry(n)}
    failOn(['neogame.zip'],full);out.full=await write();out.fullFiles=await list();heal();
    // Pulled out while the console games are copied: the arcade part is told as finished, and the order the user made stays.
    await reread();await tab('nes');$('order-nes').click();await wait(50);drag('Cat','Ann');out.order=slots();
    failOn(['Cat.nes'],new Error('gone'));drive.keys=()=>{throw new DOMException('gone','NotFoundError')};out.gone=await write();out.orderKept=slots();out.leave3=leaving();heal();out.last=await write();out.orderLast=slots();out.every=await list();stop();return out`);
  assert.ok(r.star);assert.equal(r.some[0],'Games added, with problems');assert.match(r.some[1],/Not copied: goodfb\.zip \(bad spot\), neogeo\.zip \(bad spot\)\./);assert.match(r.some[1],/Will not start, because a file it needs was not copied: Neo Game\./);assert.match(r.some[1],/Not copied: Bob\.nes \(bad spot\)\./);
  assert.deepEqual(r.files,['fbneo/neogame.zip','mame/robotron.zip','nes/Ann.nes','nes/Cat.nes']);assert.doesNotMatch(r.meta,/goodfb\.zip/);assert.match(r.meta,/file: neogame\.zip/);assert.equal(r.leave,true,'games that were not copied can be lost');assert.match(r.fav,/1/);
  assert.equal(r.again[0],'Games added',r.again[1]);assert.deepEqual(r.all,['fbneo/goodfb.zip','fbneo/neogame.zip','fbneo/neogeo.zip','mame/robotron.zip','nes/Ann.nes','nes/Bob.nes','nes/Cat.nes']);assert.match(r.meta2,/file: goodfb\.zip/);assert.equal(r.leave2,false,'asked although everything is written');
  assert.match(r.full[1],/The stick is full, so these files were not copied: neogame\.zip/);assert.deepEqual(r.fullFiles,['fbneo/goodfb.zip','fbneo/neogeo.zip'],r.full[1]);
  assert.equal(r.gone[0],'Writing stopped partway');assert.match(r.gone[1],/^The USB stick cannot be read any more\. Plug it in again.*This was finished:.*3 games added to the Pegasus menu/);assert.equal(r.order[0],'Cat *');assert.deepEqual(r.orderKept,r.order,'the order was lost');assert.equal(r.leave3,true);
  assert.equal(r.last[0],'Games added',r.last[1]);assert.deepEqual(r.orderLast.map(x=>x.replace(' *','')),r.order.map(x=>x.replace(' *','')));assert.deepEqual(r.every,r.all);
});
test('safe copy: a stick that gets full while pictures are saved is named, and Favorites are still written; the next write adds the pictures',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MKMORE}${ARRANGE_HELPERS}${SAFE}const out={},full=new DOMException('no space','QuotaExceededError');await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});await mk(drive,'ROMs/megadrive/metadata.pegasus.txt',${JSON.stringify(MD_LF)});await mk(drive,'ROMs/nes/Old.nes','x');
    await reread();const stop=answer([]);$('addHomebrewBtn').click();await until(()=>$('addHomebrewBtn').getAttribute('aria-checked')==='true');await wait(200);$('order-nes').click();await wait(200);slot('Old').querySelector('.slot-fav').click();await wait(100);
    const logos=async()=>Object.keys(await snapshot()).filter(k=>/logo\\.png$/.test(k)).length,favs=async()=>Object.entries(await snapshot()).filter(([,v])=>/x-favorite: nes\\/Old\\.nes/.test(v)).length;
    failOn(['logo.png'],full);out.first=await write();out.logos=await logos();out.favs=await favs();heal();out.again=await write();out.logos2=await logos();stop();return out`);
  assert.equal(r.first[0],'Games added, with problems',r.first[1]);assert.match(r.first[1],/The stick is full, so the pictures could not all be saved for: Slop Storm, Star Trawler, Pad Tester\. Make space/);assert.doesNotMatch(r.first[1],/no space/);assert.match(r.first[1],/Favorites saved: 1 game/);
  assert.equal(r.logos,0,'an empty logo stayed behind');assert.equal(r.favs,1);assert.equal(r.again[0],'Games added',r.again[1]);assert.equal(r.logos2,3);
});
test('leaving the page: asked only for picks and choices that are not on the stick, and during a write',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${SAFE}const out=[];await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await theme(${JSON.stringify(KIT_THEME)});out.push(leaving());await reread();out.push(leaving());
    choose('goodfb');out.push(leaving());choose('goodfb');out.push(leaving());pack('Midnight');out.push(leaving());$('lookUndo').click();out.push(leaving());$('order-nes').click();drag('Charlie','Alpha');out.push(leaving());choose('goodfb');
    let during=null;const eye=new MutationObserver(()=>{if(document.body.dataset.writing&&during===null)during=leaving()});eye.observe($('writeStatus'),{childList:true,characterData:true,subtree:true});const stop=answer([]);await write();stop();eye.disconnect();out.push(during,leaving());choose('neogame');out.push(leaving());return out`);
  assert.deepEqual(r,[false,false,true,false,true,false,true,true,false,true]);
});
test('arcade lists: a refresh that fails or comes back empty keeps the lists the page has',async()=>{
  await usb();const r=await run(`${arcadeSetup()}const out={},again=async f=>{web['/arcade/refresh']=f;$('refreshListsBtn').click();await until(()=>!$('refreshListsBtn').disabled);await wait(100);return [$('listsStatus').textContent,rows().length,$('listsShort').textContent]};out.before=rows().length;
    out.down=await again(()=>new Response('',{status:500}));out.empty=await again(()=>new Response(JSON.stringify({fbneo:{games:{},error:'The FinalBurn Neo list could not be updated.'},mame2003plus:{games:{}}})));return out`);
  assert.match(r.down[0],/could not be updated, so the ones from before are used\. The manager answered HTTP 500/);assert.equal(r.down[2],'not updated');assert.ok(r.before>3);assert.equal(r.down[1],r.before);
  assert.equal(r.empty[1],r.before);assert.match(r.empty[0],/FinalBurn Neo: 10 sets.*The FinalBurn Neo list could not be updated\./);
});
test('arrange: Undo sort brings back the order made by hand, also after two sorts, and goes when a game is dragged',async()=>{
  await usb();const r=await run(`${arcadeSetup()}${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${SAFE}await serveKit(await make({...${JSON.stringify(BASEKIT)}}));await mk(drive,'ROMs/fbneo/goodfb.zip','a');await mk(drive,'ROMs/fbneo/neogame.zip','b');await reread();const u=$('orderUndoBtn'),out={},seen=()=>!u.classList.contains('hidden');$('order-nes').click();
    out.none=seen();btn('orderNameBtn');u.click();out.clean=[slots(),leaving(),seen()];drag('Charlie','Alpha');out.mine=slots();btn('orderNameBtn');btn('orderRatingBtn');out.sorted=slots();out.on=seen();$('order-arcade').click();out.other=seen();const arc=slots();drag(arc[1],arc[0]);const turned=slots();btn('orderNameBtn');u.click();out.arcade=[turned,slots()];
    $('order-nes').click();u.click();out.back=slots();btn('orderNameBtn');drag('Bravo','Alpha');out.dragged=seen();return out`);
  assert.equal(r.none,false);assert.deepEqual(r.clean,[['Alpha','Bravo','Charlie'],false,false]);assert.deepEqual(r.mine,['Charlie','Alpha','Bravo']);assert.deepEqual(r.sorted,['Alpha','Bravo','Charlie']);assert.deepEqual([r.on,r.other],[true,false]);assert.equal(r.arcade[0].length,2);assert.deepEqual(r.arcade[1],r.arcade[0]);assert.deepEqual(r.back,r.mine);assert.equal(r.dragged,false);
});
test('online: a download that does not match the catalog\'s checksum is written, with a warning',async()=>{
  await usb();const r=await run(`${mkfiles}${SAFE}await mk(drive,'ROMs/nes/metadata.pegasus.txt',${JSON.stringify(NES_HEAD)});$('usbBtn').click();await until(()=>!$('usbCard').classList.contains('hidden'));await wait(200);
    web['archive.org/metadata/mynes']=()=>new Response(JSON.stringify({metadata:{title:'x'},files:[{name:'Good.nes',size:'4',crc32:'${crc('GOOD').toUpperCase()}'},{name:'Odd.nes',size:'4',crc32:'00000001'}]}));web['cors.archive.org/cors/mynes/']=()=>new Response('GOOD');
    $('addArchiveBtn').click();$('archiveSys').value='nes';$('archiveSys').dispatchEvent(new Event('change'));$('archiveIdInput').value='mynes';$('archiveLoadBtn').click();await until(()=>$('archiveOverlay').classList.contains('hidden'));for(const i of document.querySelectorAll('.console-row input'))i.click();
    window.answer=()=>()=>{};$('writeBtn').click();await wait(50);await until(written);return [...result(),await text('ROMs/nes/Odd.nes')]`);
  assert.equal(r[0],'Games added, with problems');assert.match(r[1],/2 games copied \(2 online\).*Odd\.nes does not match the checksum in its online catalog/);assert.doesNotMatch(r[1],/Good\.nes/);assert.equal(r[2],'GOOD');
});
test('menu look: a stick with an older menu file gets the new one with the same look, without being asked about it',async()=>{
  await usb();const r=await run(`${MK}${ARRANGE_HELPERS}${LOOK_HELPERS}${SAFE}const out={},save=async()=>{$('writeBtn').click();await wait(50);await until(written);return result()};await theme(${JSON.stringify(KIT_THEME)});await reread();pack('Emerald');await save();const now=await text(at+'theme.qml');out.fresh=[state(),$('writeBtn').disabled];
    await theme(now.replace(/\\/\\/ version: \\d+\\n/,''));await reread();out.old=[state(),$('writeBtn').disabled,$('writeSummary').textContent,leaving()];out.result=await save();out.same=await text(at+'theme.qml')===now;out.after=[state(),$('writeBtn').disabled];return out`);
  assert.deepEqual(r.fresh,['Emerald',true]);assert.deepEqual(r.old,['Emerald · update ready',false,'Menu look: Emeralda small update for the cabinet, the look stays',false]);assert.equal(r.result[0],'Menu look saved');assert.ok(r.same);assert.deepEqual(r.after,r.fresh);
});
test('step 2: folders and single games can be dragged onto the button; other files and folders that are there are not added',async()=>{
  await usb();const r=await run(`${mkfiles}const out={},a=await fresh('DRAGA'),b=await fresh('DRAGB');await mk(a,'Ann.nes','A');await mk(b,'Bob.nes','B');
    const send=(type,to,...h)=>{const e=new Event(type,{bubbles:true,cancelable:true});e.dataTransfer={types:['Files'],dropEffect:'',items:h.map(x=>({kind:'file',getAsFileSystemHandle:async()=>x}))};to.dispatchEvent(e);return [e.defaultPrevented,e.dataTransfer.dropEffect]},btn=$('addFolderBtn'),lit=()=>btn.classList.contains('dropping'),names=()=>[...$('folderList').children].map(l=>l.dataset.name);
    out.over=[send('dragover',btn),lit()];send('dragleave',btn);out.left=lit();send('dragover',btn);send('drop',btn,a,b);out.dropped=lit();await until(()=>names().length===2&&!btn.disabled&&$('scanBox').classList.contains('hidden'));out.names=names();out.games=$('scanSummary').textContent;
    const ready=()=>until(()=>!btn.disabled&&$('scanBox').classList.contains('hidden')),row=()=>$('folderList').lastElementChild.querySelector('span').textContent;
    const c=await fresh('DRAGC');await mk(c,'Cat.nes','C');await mk(c,'Dan.nes','D');await mk(c,'notes.txt','t');await mk(c,'Eve.zip',await make({'Eve.nes':'E'}));const one=n=>c.getFileHandle(n);
    $('toast').textContent='';send('drop',btn,await one('notes.txt'));await until(()=>$('toast').textContent);out.file=[$('toast').textContent,names().length];
    send('drop',btn,await one('Cat.nes'));await until(()=>names().length===3);await ready();out.one=[row(),$('scanSummary').textContent];
    $('toast').textContent='';send('drop',btn,await one('Cat.nes'),await one('Dan.nes'),await one('Eve.zip'),await one('notes.txt'));await until(()=>/^📄 3/.test(row()));await ready();out.more=[row(),names().length,$('scanSummary').textContent,$('toast').textContent];
    out.listed=[...document.querySelectorAll('.console-row')].map(r=>r.dataset.file).sort();$('rescanBtn').click();await wait(50);await ready();out.again=$('scanSummary').textContent;
    $('folderList').lastElementChild.querySelector('button').click();await until(()=>names().length===2);await ready();out.removed=$('scanSummary').textContent;$('toast').textContent='';send('drop',btn,a);await until(()=>$('toast').textContent);out.twice=[$('toast').textContent,names().length];out.elsewhere=send('drop',$('step4'),a);await wait(100);out.end=names().length;return out`);
  assert.deepEqual(r.over,[[true,'copy'],true]);assert.deepEqual([r.left,r.dropped],[false,false]);assert.deepEqual(r.names,['DRAGA','DRAGB']);assert.match(r.games,/2/);assert.deepEqual(r.file,['Not added, because it is not a game file: notes.txt.',2]);assert.equal(r.one[0],'📄 1 single file');assert.match(r.one[1],/3/);assert.deepEqual(r.more.slice(0,2),['📄 3 single files',3]);assert.match(r.more[2],/5/);assert.match(r.more[3],/notes\.txt/);assert.deepEqual(r.listed,['Ann.nes','Bob.nes','Cat.nes','Dan.nes','Eve.zip']);assert.match(r.again,/5/);assert.match(r.removed,/2/);assert.deepEqual(r.twice,['DRAGA is already in the list.',2]);assert.deepEqual(r.elsewhere,[true,'none']);assert.equal(r.end,2);
});
test('menu look: the default menu is shown in the preview, with the stick\'s own pictures, before and beside a look of ours',async()=>{
  const FIRST=KIT_THEME.replace('    Text { text: "stand-in" }','    Image { source: "assets/local_sonic_bg.png" }\n    Image { source: "assets/local_icon_select_border.png" }\n    Text { text: "stand-in" }');assert.notEqual(FIRST,KIT_THEME);
  await usb();const r=await run(`${mkfiles}${ARRANGE_HELPERS}${LOOK_HELPERS}const out={},c=$('lookCanvas'),hidden=()=>[$('lookPreview').classList.contains('hidden'),$('lookNone').classList.contains('hidden')],at2=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data.slice(0,3)].join(),drawn=async f=>{await until(()=>c.dataset.first===f);await wait(150)};
    const save=async()=>{$('writeBtn').click();await wait(50);await until(written)};
    await theme(${JSON.stringify(FIRST)});await reread();out.noPictures=hidden();await mk(drive,at+'assets/local_sonic_bg.png',await pic(1280,960,'#123456'));await mk(drive,at+'assets/local_icon_select_border.png',await pic(428,428,'#00ff00'));await reread();$('lookBox').open=true;await drawn('1');$('order-nes').click();await wait(200);
    out.shown=hidden();out.state=state();out.size=[c.width,c.height];out.back=at2(100,300);out.bar=at2(20,1000);out.ring=at2(480,75+60);out.quiet=[$('writeBtn').disabled,$('lookMotion').disabled];const one=c.toDataURL();
    // A click on the second game: the ring goes there. The other shape of the screen.
    const r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*.67,clientY:r.top+r.height*.2}));await wait(200);out.moved=c.toDataURL()!==one&&at2(480,75+60)!==out.ring;document.querySelector('#lookShapes [data-shape="4:3"]').click();await wait(200);out.flat=[c.height,at2(20,940)];document.querySelector('#lookShapes [data-shape="5:4"]').click();
    pack('Emerald');await drawn('');out.pack=hidden();$('lookKit').click();await drawn('1');out.again=hidden();pack('Emerald');await save();await reread();await drawn('');$('lookKit').click();await drawn('1');out.beside=[hidden(),at2(100,300)];
    await theme(${JSON.stringify(KIT_THEME)});await reread();out.other=hidden();return out`);
  assert.deepEqual(r.noPictures,[true,false]);assert.deepEqual(r.shown,[false,true]);assert.equal(r.state,'Default look');assert.deepEqual(r.size,[1280,1024]);assert.equal(r.back,'18,52,86');assert.equal(r.bar,'251,176,35');assert.equal(r.ring,'0,255,0');assert.deepEqual(r.quiet,[true,true]);
  assert.ok(r.moved);assert.deepEqual(r.flat,[960,'251,176,35']);assert.deepEqual([r.pack,r.again],[[false,true],[false,true]]);assert.deepEqual(r.beside,[[false,true],'18,52,86']);assert.deepEqual(r.other,[true,false],'a menu file that is not known was drawn');
});
test('Shut down stops the server',async()=>{
  await usb();assert.deepEqual(await run(`$('shutdownBtn').click();const asked=$('confirmTitle').textContent;$('confirmCancel').click();await wait(200);const still=(await fetch('/')).ok;
    $('shutdownBtn').click();$('confirmOk').click();await until(done);await wait(1200);const gone=await fetch('/').then(()=>false,()=>true);return [asked,still,$('progressTitle').textContent,$('completeActions').classList.contains('hidden'),gone]`),['Shut down the manager',true,'The manager has stopped',true,true]);
});

let failed=0,ran=0;
for(const [name,fn] of tests.filter(([n],i)=>i%PARTS===PART-1&&(!process.argv[2]||n.includes(process.argv[2])))){
  problems.length=0;ran++;
  try{await fn();assert.deepEqual(problems,[],'errors on the page');console.log(`ok    ${name}`)}catch(e){failed++;console.log(`FAIL  ${name}\n      ${[e.message,...problems].join("\n").replace(/\n/g,"\n      ")}`)}
}
console.log(failed?`${failed} of ${ran} failed`:`All ${ran} passed`);
await Promise.race([send('Browser.close'),wait(2000)]);server.kill();browser.kill();await wait(800);try{rmSync(work,{recursive:true,force:true})}catch{}
process.exit(failed?1:0);
