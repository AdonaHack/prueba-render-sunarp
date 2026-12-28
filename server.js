'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {timingSafeEqual}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const password=process.env.APP_PASSWORD||'';
if(password.length<12)throw Error('Configura APP_PASSWORD de 12 caracteres como mínimo.');
const expected=Buffer.from('Basic '+Buffer.from('consulta:'+password).toString('base64'));
const db=new DatabaseSync(path.join(__dirname,'registros.sqlite'),{readOnly:true});
const summary=JSON.parse(db.prepare("SELECT valor FROM meta WHERE clave='resumen'").get().valor);
const html=fs.readFileSync(path.join(__dirname,'public','index.html'));
const query=db.prepare("SELECT r.razon_social,r.partida,r.oficina,r.zona,r.libro,r.acto,r.fecha,r.periodo,r.fuente,r.fecha_consulta FROM buscador JOIN registros r ON r.id=buscador.rowid WHERE buscador MATCH ? ORDER BY rank LIMIT 101");
function normalize(s){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();}
function send(res,code,data,type='application/json; charset=utf-8'){
 res.writeHead(code,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'"});res.end(type.startsWith('application/json')?JSON.stringify(data):data);
}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const method=req.method;
 if(method==='GET'&&url.pathname==='/health')return send(res,200,'OK','text/plain; charset=utf-8');
 const auth=Buffer.from(req.headers.authorization||'');
 if(auth.length!==expected.length||!timingSafeEqual(auth,expected)){res.setHeader('WWW-Authenticate','Basic realm="Partida Finder privado"');return send(res,401,'Acceso privado','text/plain; charset=utf-8');}
 if(method==='GET'&&url.pathname==='/')return send(res,200,html,'text/html; charset=utf-8');
 if(method==='GET'&&url.pathname==='/api/config')return send(res,200,summary);
 if(method==='POST'&&url.pathname==='/api/buscar'){
  if(req.headers.origin){try{if(new URL(req.headers.origin).host!==req.headers.host)return send(res,403,{error:'Origen no permitido'});}catch{return send(res,403,{error:'Origen no permitido'});}}
  let chunks=[],bytes=0,tooBig=false;
  req.on('data',b=>{bytes+=b.length;if(bytes>8192){tooBig=true;return;}chunks.push(b);});
  req.on('end',()=>{
   if(tooBig)return send(res,413,{error:'Solicitud demasiado grande'});
   try{
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const name=typeof data.nombre==='string'?data.nombre.trim():'';
    const n=normalize(name);
    if(name.length>160||n.length<3)return send(res,400,{error:'Escribe al menos 3 caracteres de la razón social o partida.'});
    const terms=n.split(' ').filter(Boolean);
    if(terms.length>20)return send(res,400,{error:'Consulta demasiado larga.'});
    // FTS5 solo recibe tokens alfanuméricos y operadores construidos por el servidor.
    const pattern=terms.map(t=>'"'+t+'"*').join(' AND ');
    const found=query.all(pattern);
    return send(res,200,{resultados:found.slice(0,100),limitado:found.length>100});
   }catch(e){console.error('Consulta fallida:',e.message);return send(res,400,{error:'No se pudo procesar la consulta.'});}
  });
  return;
 }
 return send(res,404,{error:'Ruta no encontrada'});
});
const port=Number(process.env.PORT)||10000;
server.listen(port,'0.0.0.0',()=>console.log('Buscador listo en puerto '+port+'. Partidas únicas: '+summary.partidasUnicas));
process.on('SIGTERM',()=>server.close(()=>{db.close();process.exit(0)}));
