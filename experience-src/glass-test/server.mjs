import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const MIME = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.glb':'model/gltf-binary','.mp4':'video/mp4','.png':'image/png','.jpg':'image/jpeg','.hdr':'application/octet-stream','.css':'text/css'};
http.createServer((req,res)=>{
  if(req.method==='POST' && req.url.startsWith('/save/')){
    const name = path.basename(req.url.slice(6));
    const chunks=[];
    req.on('data',c=>chunks.push(c));
    req.on('end',()=>{
      const b64 = Buffer.concat(chunks).toString('utf8').replace(/^data:image\/png;base64,/,'');
      fs.mkdirSync(path.join(root,'shots'),{recursive:true});
      fs.writeFileSync(path.join(root,'shots',name), Buffer.from(b64,'base64'));
      res.writeHead(200,{'Access-Control-Allow-Origin':'*'});res.end('ok');
    });
    return;
  }
  let p = decodeURIComponent(req.url.split('?')[0]);
  if(p==='/') p='/index.html';
  const f = path.join(root,p);
  if(!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){res.writeHead(404);return res.end('404 '+p);}
  res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
  fs.createReadStream(f).pipe(res);
}).listen(5177,()=>console.log('http://localhost:5177'));
