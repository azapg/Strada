import {createServer} from 'node:http'
import {writeFileSync,renameSync,createReadStream,existsSync,mkdirSync,readFileSync,statSync} from 'node:fs'
import {extname,resolve,sep} from 'node:path'

const root=resolve('dist')
const prefix=root+sep
const dataDir=resolve(process.env.DATA_DIR||'data')
const flagFile=resolve(dataDir,'flags.jsonl')
const port=Number(process.env.PORT)||3000
const MAX_FLAGS=200
const MAX_BODY=128*1024
const readToken=process.env.FLAGS_READ_TOKEN

mkdirSync(dataDir,{recursive:true})
const flags=[]
if(existsSync(flagFile)){
  try{
    for(const line of readFileSync(flagFile,'utf8').split('\n')){
      if(line.trim())flags.push(JSON.parse(line))
    }
    if(flags.length>MAX_FLAGS)flags.splice(0,flags.length-MAX_FLAGS)
  }catch{}
}

const types={
  '.html':'text/html;charset=utf-8',
  '.js':'text/javascript;charset=utf-8',
  '.css':'text/css;charset=utf-8',
  '.svg':'image/svg+xml',
  '.png':'image/png',
  '.webp':'image/webp',
  '.mp3':'audio/mpeg',
  '.car':'application/octet-stream',
  '.bin':'application/octet-stream',
  '.json':'application/json;charset=utf-8',
  '.txt':'text/plain;charset=utf-8'
}

function sendJson(res,status,obj){
  const body=Buffer.from(JSON.stringify(obj,null,2))
  res.writeHead(status,{
    'Content-Type':'application/json;charset=utf-8',
    'Content-Length':body.length,
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff'
  })
  res.end(body)
}

function readJson(req){
  return new Promise((ok,fail)=>{
    const chunks=[]
    let total=0
    req.on('data',chunk=>{
      total+=chunk.length
      if(total>MAX_BODY){req.destroy();fail(Error('Too large'));return}
      chunks.push(chunk)
    })
    req.on('end',()=>{
      try{ok(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch(e){fail(e)}
    })
    req.on('error',fail)
  })
}

function summarize(f){
  return {
    id:f.id,
    createdAt:f.createdAt,
    note:f.note,
    tags:f.tags,
    location:f.location,
    setup:f.setup,
    current:f.current,
    impacts:f.recentImpacts?.length||0,
    traceFrames:f.trace?.length||0
  }
}

createServer(async(req,res)=>{
  let url
  try{url=new URL(req.url,'http://localhost')}catch{
    res.writeHead(400);res.end();return
  }
  let pathname
  try{pathname=decodeURIComponent(url.pathname)}catch{
    res.writeHead(400);res.end();return
  }

  if(pathname==='/api/flags'){
    if(req.method==='POST'){
      try{
        if(req.headers['content-type']?.split(';')[0]!=='application/json'){
          sendJson(res,415,{error:'Expected JSON'});return
        }
        const flag=await readJson(req)
        if(typeof flag?.id!=='string'||!/^f_[a-z0-9]+_[a-z0-9]{1,4}$/.test(flag.id)||
           typeof flag.note!=='string'||flag.note.length>1000||
           !Array.isArray(flag.trace)||flag.trace.length>150){
          sendJson(res,400,{error:'Invalid flag'});return
        }
        // Keep the file bounded as well as the in-memory list.
        const next=[...flags,flag].slice(-MAX_FLAGS)
        try{
          writeFileSync(flagFile+'.tmp',next.map(f=>JSON.stringify(f)).join('\n')+'\n')
          renameSync(flagFile+'.tmp',flagFile)
        }catch{
          sendJson(res,503,{error:'Could not store flag'});return
        }
        flags.splice(0,flags.length,...next)
        sendJson(res,201,{ok:true,id:flag.id,count:flags.length})
      }catch(e){
        sendJson(res,400,{error:'Bad request'})
      }
      return
    }
    if(req.method==='GET'){
      if(!readToken||req.headers.authorization!=='Bearer '+readToken){
        sendJson(res,401,{error:'Unauthorized'});return
      }
      const id=url.searchParams.get('id')
      if(id){
        const found=flags.find(f=>f.id===id)
        if(!found){sendJson(res,404,{error:'Not found'});return}
        sendJson(res,200,found)
        return
      }
      const summary=url.searchParams.get('summary')==='1'
      const list=flags.slice().reverse()
      sendJson(res,200,{count:list.length,flags:summary?list.map(summarize):list})
      return
    }
    res.writeHead(405);res.end();return
  }

  if(req.method!=='GET'&&req.method!=='HEAD'){
    res.writeHead(405);res.end();return
  }
  const rel=(pathname==='/'?'index.html':pathname.replace(/^\/+/,''))
  const file=resolve(root,rel)
  if(!file.startsWith(prefix)){res.writeHead(403);res.end();return}
  let stat
  try{stat=statSync(file)}catch{res.writeHead(404);res.end();return}
  if(!stat.isFile()){res.writeHead(404);res.end();return}
  const ext=extname(file).toLowerCase()
  const immutable=ext!=='.html'
  const baseHeaders={
    'Content-Type':types[ext]||'application/octet-stream',
    'Accept-Ranges':'bytes',
    'Cache-Control':immutable?'public, max-age=31536000, immutable':'no-cache',
    'X-Content-Type-Options':'nosniff'
  }
  const range=req.headers.range
  if(range&&range.startsWith('bytes=')){
    const [a,b]=range.slice(6).split('-')
    const start=a?Number(a):0
    const end=b?Math.min(Number(b),stat.size-1):stat.size-1
    if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&end<stat.size){
      res.writeHead(206,{...baseHeaders,'Content-Range':`bytes ${start}-${end}/${stat.size}`,'Content-Length':end-start+1})
      if(req.method==='HEAD'){res.end();return}
      createReadStream(file,{start,end}).pipe(res)
      return
    }
  }
  res.writeHead(200,{...baseHeaders,'Content-Length':stat.size})
  if(req.method==='HEAD'){res.end();return}
  createReadStream(file).pipe(res)
}).listen(port,'0.0.0.0',()=>{
  console.log('Strada listening on http://0.0.0.0:'+port+' (flags loaded: '+flags.length+')')
})
