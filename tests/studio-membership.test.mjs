import {test,expect} from 'bun:test';
import {checkMembership} from '../app/api/studio/membership';
import {readSnapshot} from '../app/studio/source';

const member=async()=>Response.json({networks:[{network_id:'one'}]});
const http=status=>async()=>new Response(null,{status});
const failure=async()=>{throw new DOMException('timeout','TimeoutError')};
const check=(token,request,at=0,network='one',hub='a',stream=false)=>
  checkMembership(hub,token,network,stream,request,()=>at);

test('每次先核验，5xx、超时和连接重置仅可复用至原始 30 秒边界',async()=>{
  expect(await check('ttl',http(502))).toEqual({status:503,grace:false});
  expect(await check('ttl',member)).toEqual({status:200,grace:false});
  expect((await check('ttl',http(500),1000)).grace).toBe(true);
  expect((await check('ttl',async()=>{throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}})},2000)).grace).toBe(true);
  expect((await check('ttl',failure,29999)).grace).toBe(true);
  expect((await check('ttl',http(503),30000)).status).toBe(503);
});

test('Hub、令牌、网络隔离，缓存不能开启新 SSE',async()=>{
  await check('scope',member);
  for(const args of [['other',failure],['scope',failure,1,'two'],['scope',failure,1,'one','b'],['scope',failure,1,'one','a',true]])
    expect((await check(...args)).status).toBe(503);
  expect((await check('scope',failure,2)).grace).toBe(true);
});

test('明确拒绝、移出网络、重定向、异常资料一律清除；并发旧请求不能回填',async()=>{
  for (const [reject,status] of [[http(401),401],[http(403),403],[http(302),403],[async()=>Response.json({networks:[]}),403],
    [async()=>new Response('{'),403],[async()=>{throw new TypeError('invalid config')},403]]) {
    await check('deny',member);
    let release;
    const pending=check('deny',()=>new Promise(resolve=>{release=resolve}));
    expect((await check('deny',reject)).status).toBe(status);
    release(await member());
    expect((await pending).status).toBe(403);
    expect((await check('deny',failure)).status).toBe(503);
  }
});

test('最多 512 条，淘汰后故障不放行',async()=>{
  for(let i=0;i<=512;i++) await check(`cap${i}`,member);
  expect((await check('cap512',failure)).grace).toBe(true);
  expect((await check('cap0',failure)).status).toBe(503);
});

test('客户端识别恢复标志，拒绝或授权过期时主动替换旧快照',async()=>{
  const original=globalThis.fetch;
  const snapshot={hub_ok:true,nodes:[],groups:[]};
  try {
    globalThis.fetch=async()=>Response.json(snapshot,{headers:{'X-Studio-Auth':'grace'}});
    expect(await readSnapshot('local')).toEqual({snapshot,recovering:true});
    for(const status of [401,403,503]) {
      globalThis.fetch=http(status);
      expect(await readSnapshot('local')).toEqual({snapshot:null,recovering:status===503});
    }
    globalThis.fetch=http(502);
    await expect(readSnapshot('local')).rejects.toThrow();
  } finally {globalThis.fetch=original}
});
