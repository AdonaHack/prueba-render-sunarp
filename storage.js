const fs = require('node:fs');
const path = require('node:path');
const clean = s => String(s ?? '').replace(/\s+/g,' ').trim();
function normalize(s){return clean(s).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/(?:^|\s)(?:S\.?A\.?C\.?|S\.?R\.?L\.?|E\.?I\.?R\.?L\.?|S\.?A\.?)(?=\s|$)/g,' ').replace(/[^A-Z0-9]+/g,' ').trim();}
function record(x){return {razon_social:clean(x.razon_social||x.razonSocial||x.nombre),partida:clean(x.partida),oficina:clean(x.oficina),siglas:clean(x.siglas)};}
const seed = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname,'cache.json'),'utf8'))).map(([q,v])=>[normalize(q),{consultadoEl:v.consultadoEl,resultados:v.resultados.map(record),source:'cache'}]));
const temp = new Map();
const cf={account:process.env.CF_ACCOUNT_ID,db:process.env.CF_D1_DATABASE_ID,token:process.env.CF_D1_API_TOKEN};
const configured=Object.values(cf).every(Boolean);
const key=r=>[r.razon_social,r.partida,r.oficina].join('|');
function dedupe(rows){return [...new Map(rows.filter(x=>x.razon_social&&x.partida).map(x=>[key(x),x])).values()];}
function match(rows,q){const tokens=normalize(q).split(' ').filter(Boolean);if(!tokens.length)return [];return dedupe(rows).filter(x=>tokens.every(t=>normalize(x.razon_social+' '+x.siglas+' '+x.partida).includes(t))).slice(0,100);}
async function query(payload){const url=`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cf.account)}/d1/database/${encodeURIComponent(cf.db)}/query`;
 const res=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${cf.token}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
 const data=await res.json(); if(!res.ok||!data.success||!Array.isArray(data.result)||data.result.some(x=>x.success===false))throw Error('D1 no disponible'); return data.result;}
let ready;
function init(){if(!configured)return Promise.resolve();if(!ready)ready=query({batch:[
 {sql:'CREATE TABLE IF NOT EXISTS consultas (consulta TEXT PRIMARY KEY, fecha TEXT NOT NULL, resultados TEXT NOT NULL)'},
 {sql:'CREATE TABLE IF NOT EXISTS registros (partida TEXT NOT NULL, oficina TEXT NOT NULL, razon_social TEXT NOT NULL, siglas TEXT NOT NULL, busqueda TEXT NOT NULL, fecha TEXT NOT NULL, PRIMARY KEY(partida,oficina,razon_social))'}
]}).catch(e=>{ready=undefined;throw e;});return ready;}
async function lookup(q){let warning=''; const k=normalize(q);if(!k)return {resultados:[],source:'none',warning};let d1Rows=[];
 if(configured){try{await init();const [a]=await query({sql:'SELECT fecha,resultados FROM consultas WHERE consulta=?',params:[k]});if(a.results?.length){const row=a.results[0];return {resultados:JSON.parse(row.resultados).map(record),consultadoEl:row.fecha,source:'d1',warning};}const tokens=k.split(' ').slice(0,15);const [b]=await query({sql:'SELECT razon_social,partida,oficina,siglas FROM registros WHERE '+tokens.map(()=> 'busqueda LIKE ?').join(' AND ')+' LIMIT 100',params:tokens.map(t=>'%'+t+'%')});d1Rows=(b.results||[]).map(record);}catch{warning='No se pudo consultar la base permanente; se muestran los datos disponibles localmente.';}}
 const exact=temp.get(k)||seed.get(k);if(exact)return {...exact,warning};
 const tmatch=match([...seed.values(),...temp.values()].flatMap(v=>v.resultados),q);const resultados=dedupe([...d1Rows,...tmatch]).slice(0,100);
 return {resultados,source:resultados.length?'partial':'none',warning};}
async function save(q,rows){const k=normalize(q),resultados=dedupe(rows.map(record));const consultadoEl=new Date().toISOString();const entry={resultados,consultadoEl,source:'temporary'};temp.set(k,entry);
 if(!configured)return {...entry,warning:'La consulta se guardó temporalmente. Configura D1 para conservarla al reiniciarse el servidor.'};
 try{await init();const batch=[{sql:'INSERT INTO consultas (consulta,fecha,resultados) VALUES (?,?,?) ON CONFLICT(consulta) DO UPDATE SET fecha=excluded.fecha,resultados=excluded.resultados',params:[k,consultadoEl,JSON.stringify(resultados)]}];
 for(const x of resultados)batch.push({sql:'INSERT INTO registros (partida,oficina,razon_social,siglas,busqueda,fecha) VALUES (?,?,?,?,?,?) ON CONFLICT(partida,oficina,razon_social) DO UPDATE SET siglas=excluded.siglas,busqueda=excluded.busqueda,fecha=excluded.fecha',params:[x.partida,x.oficina,x.razon_social,x.siglas,normalize(x.razon_social+' '+x.siglas+' '+x.partida),consultadoEl]});
 await query({batch}); entry.source='d1';return entry;}catch{return {...entry,warning:'SUNARP devolvió resultados, pero no se confirmó el guardado permanente. Por ahora se conservarán en memoria.'};}}
module.exports={normalize,record,lookup,save,configured};
