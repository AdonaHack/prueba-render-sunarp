require('dotenv').config();
const express=require('express');
const path=require('node:path');
const {randomBytes,timingSafeEqual}=require('node:crypto');
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const storage=require('./storage');
const app=express();const PASSWORD=process.env.APP_PASSWORD;
if(!PASSWORD||PASSWORD.length<12)throw Error('Configura APP_PASSWORD con un mínimo de 12 caracteres.');
const URL_SUNARP='https://bus-personas-juridicas.sunarp.gob.pe/bus-personas-juridicas/';
const ORIGIN=new URL(URL_SUNARP).origin;
const VIEW={width:1000,height:820};
let current=null, launching=false;const completed=new Map();
app.disable('x-powered-by');app.set('trust proxy',1);app.use(express.json({limit:'8kb'}));
app.get('/health',(req,res)=>res.send('OK'));
const expected=Buffer.from('Basic '+Buffer.from('consulta:'+PASSWORD).toString('base64'));
app.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');res.set('Referrer-Policy','no-referrer');const actual=Buffer.from(req.get('authorization')||'');if(actual.length===expected.length&&timingSafeEqual(actual,expected))return next();res.set('WWW-Authenticate','Basic realm="Partida Finder privado"');return res.status(401).send('Acceso privado');});
app.use((req,res,next)=>{if(req.method==='POST'){const o=req.get('origin');if(o&&o!==`${req.protocol}://${req.get('host')}`)return res.sendStatus(403);} next();});
app.use(express.static(path.join(__dirname,'public')));
const allowed=page=>{try{return new URL(page.url()).origin===ORIGIN;}catch{return false;}};
const getName=req=>typeof req.body?.nombre==='string'?req.body.nombre.trim():'';
const validName=name=>name.length>=3&&name.length<=160&&storage.normalize(name).length>=3;
function session(req){const s=current;return s&&req.get('X-Session-Id')===s.id?s:null;}
function createDisplay(){
 return new Promise((resolve,reject)=>{
  const child=spawn('Xvfb',['-displayfd','3','-screen','0',`${VIEW.width}x${VIEW.height}x24`,'-nolisten','tcp','-ac'],{stdio:['ignore','ignore','pipe','pipe']});
  let stderr='',out='',done=false;
  child.stderr.on('data',b=>{stderr=(stderr+String(b)).slice(-1000);});
  const fail=e=>{if(done)return;done=true;clearTimeout(timeout);try{child.kill();}catch{}reject(e);};
  const timeout=setTimeout(()=>fail(Error('Xvfb no inició a tiempo. '+stderr)),15000);
  child.once('error',fail);
  child.once('exit',code=>fail(Error('Xvfb terminó: '+code+' '+stderr)));
  child.stdio[3].on('data',buffer=>{out+=String(buffer);const m=out.match(/^(\d+)\s*\n/);if(m&&!done){done=true;clearTimeout(timeout);resolve({child,display:':'+m[1]});}});
 });
}
async function stopDisplay(d){if(!d?.child||d.child.exitCode!==null)return;const p=d.child;await new Promise(resolve=>{const timer=setTimeout(resolve,1500);p.once('exit',()=>{clearTimeout(timer);resolve();});try{p.kill('SIGTERM');}catch{clearTimeout(timer);resolve();}});}
async function close(s){if(!s)return;if(s.closing)return s.closing;clearTimeout(s.timer);s.closing=(async()=>{await s.browser?.close().catch(()=>{});await stopDisplay(s.display);if(current===s)current=null;})();return s.closing;}
function remember(id,data){completed.set(id,data);const timer=setTimeout(()=>completed.delete(id),120000);timer.unref();}
app.post('/api/buscar',async(req,res)=>{const nombre=getName(req);if(!validName(nombre))return res.status(400).json({error:'Ingresa al menos 3 caracteres de la razón social.'});try{res.json(await storage.lookup(nombre));}catch(e){res.status(500).json({error:'No se pudo consultar los registros guardados.'});}});
app.get('/api/config',(req,res)=>res.json({permanente:storage.configured}));
app.post('/api/consulta/iniciar',async(req,res)=>{
 const nombre=getName(req);if(!validName(nombre))return res.status(400).json({error:'Razón social no válida.'});if(launching||current)return res.status(409).json({error:'Hay otra consulta SUNARP en curso. Espera a que finalice.'});
 launching=true;let browser,display;
 try{display=await createDisplay();browser=await chromium.launch({headless:false,env:{...process.env,DISPLAY:display.display},args:['--disable-dev-shm-usage'],timeout:25000});const page=await browser.newPage({viewport:VIEW,locale:'es-PE'});page.setDefaultTimeout(35000);
 console.log('Chromium iniciado; abriendo SUNARP.');
 page.on('requestfailed',request=>{if(request.isNavigationRequest()&&request.frame()===page.mainFrame())console.log('SUNARP navegación fallida:',request.failure()?.errorText||'sin detalle');});
 page.on('response',response=>{if(response.request().isNavigationRequest()&&response.request().frame()===page.mainFrame())console.log('SUNARP respuesta HTTP:',response.status());});
 const response=await page.goto(URL_SUNARP,{waitUntil:'commit',timeout:55000});
 console.log('SUNARP navegación confirmada; HTTP',response?.status()||'sin respuesta');
 if(!allowed(page))throw Error('Destino fuera del portal SUNARP');
 if(response&&response.status()>=400)throw Error('SUNARP devolvió HTTP '+response.status());
 const input=page.locator('input[type="text"]').first();await input.waitFor({state:'visible',timeout:35000});await input.fill(nombre.toUpperCase());console.log('Formulario oficial visible.');
 const s={id:randomBytes(24).toString('hex'),nombre,browser,page,display,requested:false,saving:null,lastAction:0,timer:null};current=s;s.timer=setTimeout(()=>close(s),180000);res.json({id:s.id,width:VIEW.width,height:VIEW.height});
 }catch(e){await browser?.close().catch(()=>{});await stopDisplay(display);console.error('No se abrió el formulario SUNARP:',String(e.message).split('\n')[0]);res.status(502).json({error:'El formulario oficial no llegó a estar disponible. Revisa los logs de Render para ver si hubo un timeout o una respuesta HTTP de SUNARP. No se ha guardado ningún resultado.'});}finally{launching=false;}
});
app.get('/api/consulta/vista',async(req,res)=>{const s=session(req);if(!s||!allowed(s.page))return res.sendStatus(410);try{res.type('jpeg').send(await s.page.screenshot({type:'jpeg',quality:72,timeout:8000}));}catch{res.sendStatus(502);}});
app.post('/api/consulta/click',async(req,res)=>{const s=session(req);if(!s||!allowed(s.page))return res.sendStatus(410);const x=Number(req.body?.x),y=Number(req.body?.y);if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=VIEW.width||y>=VIEW.height)return res.sendStatus(400);if(Date.now()-s.lastAction<250)return res.sendStatus(429);s.lastAction=Date.now();try{await s.page.mouse.click(x,y);res.json({ok:true});}catch{res.sendStatus(502);}});
app.post('/api/consulta/consultar',async(req,res)=>{const s=session(req);if(!s||!allowed(s.page))return res.sendStatus(410);try{const button=s.page.getByRole('button',{name:/^consultar$/i}).first();await button.click({timeout:6000});s.requested=true;res.json({ok:true});}catch{res.status(409).json({error:'SUNARP no permitió pulsar Consultar. Completa la verificación en la vista y vuelve a intentarlo.'});}});
async function readResults(page){return page.evaluate(()=>{const headerKey=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');const found=[];for(const table of document.querySelectorAll('table')){const h=[...table.querySelectorAll('thead th')].map(x=>headerKey(x.innerText));const find=pattern=>h.findIndex(x=>pattern.test(x));const p=find(/partida/),r=find(/razon|denominacion|nombre/),o=find(/oficina|sede/),sg=find(/sigla/);for(const tr of table.querySelectorAll('tbody tr')){if(!tr.getClientRects().length)continue;const c=[...tr.querySelectorAll('td')].map(x=>x.innerText.replace(/\s+/g,' ').trim());const partida=p>=0?c[p]:c.length===5?c[1]:'';const razon=r>=0?c[r]:c.length===5?c[2]:'';const oficina=o>=0?c[o]:c.length===5?c[4]:'';const siglas=sg>=0?c[sg]:c.length===5?c[3]:'';if(partida&&/^[0-9]{1,20}$/.test(partida)&&razon&&oficina)found.push({partida,razon_social:razon,oficina,siglas:siglas||''});}}const body=headerKey(document.body.innerText);return {rows:found.slice(0,100),noResults:/no se encontraron (registros|resultados|coincidencias)|no existen registros/.test(body)};});}
app.get('/api/consulta/estado',async(req,res)=>{const id=req.get('X-Session-Id');if(completed.has(id))return res.json(completed.get(id));const s=session(req);if(!s||!allowed(s.page))return res.status(410).json({error:'La sesión de consulta terminó.'});
 try{if(s.saving)return res.json({estado:'procesando'});const {rows,noResults}=await readResults(s.page);if(rows.length){s.saving=storage.save(s.nombre,rows);const result=await s.saving;const done={estado:'completo',...result};remember(s.id,done);await close(s);return res.json(done);}if(s.requested&&noResults){const done={estado:'sin_resultados',resultados:[]};remember(s.id,done);await close(s);return res.json(done);}return res.json({estado:'verificacion'});}catch{if(s.saving)return res.json({estado:'procesando'});return res.json({estado:'verificacion'});}});
app.post('/api/consulta/cerrar',async(req,res)=>{const s=session(req);if(s)await close(s);res.json({ok:true});});
process.on('SIGTERM',()=>close(current).finally(()=>process.exit(0)));
const PORT=Number(process.env.PORT)||10000;
app.listen(PORT,'0.0.0.0',()=>console.log(`Buscador listo en puerto ${PORT}. D1 configurado: ${storage.configured}`));
