import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DocumentSessionCache, documentCacheKey } from '../lib/document-session-cache';

test('back/reopen reuses downloaded bytes', async () => {
 const cache=new DocumentSessionCache(()=> 'alice:firm-a');let calls=0;
 const load=async()=>{calls++;return new Blob(['PDF']);};
 assert.equal(await cache.load('doc:v1',load),await cache.load('doc:v1',load));assert.equal(calls,1);
});
test('concurrent previews share one download and receive progress', async () => {
 const cache=new DocumentSessionCache(()=> 'alice');let release!:()=>void,calls=0;
 const gate=new Promise<void>(resolve=>{release=resolve});const seen:number[]=[];
 const first=cache.load('doc',async(_signal,progress)=>{calls++;await gate;progress({loaded:3,total:3});return new Blob(['pdf']);},p=>seen.push(p.loaded));
 const second=cache.load('doc',async()=>{throw Error('Duplicate download');},p=>seen.push(p.loaded));
 release();assert.equal(await first,await second);assert.equal(calls,1);assert.deepEqual(seen,[3,3]);
});
test('logout cancels in-flight work and cannot repopulate private bytes', async () => {
 const cache=new DocumentSessionCache(()=> 'alice');let release!:()=>void;let signal!:AbortSignal;
 const gate=new Promise<void>(resolve=>{release=resolve});
 const pending=cache.load('doc',async s=>{signal=s;await gate;return new Blob(['private']);});
 await Promise.resolve();cache.clear();assert.equal(signal.aborted,true);release();await assert.rejects(pending,{name:'AbortError'});assert.equal(cache.peek('doc'),undefined);
});
test('login or firm changes discard old session content', async () => {
 let scope='alice:firm-a';let clears=0;const cache=new DocumentSessionCache(()=>scope,100,()=>{clears++;});
 await cache.load('doc',async()=>new Blob(['alice']));scope='bob:firm-a';assert.equal(cache.peek('doc'),undefined);
 await cache.load('doc',async()=>new Blob(['bob']));scope='bob:firm-b';assert.equal(cache.peek('doc'),undefined);assert.ok(clears>=3);
});
test('revisions and case boundaries stay distinct; signed URL rotation does not redownload', () => {
 const a='https://storage.invalid/media/file.pdf?X-Amz-Signature=old&X-Amz-Date=old';const b=a.replaceAll('old','new');
 assert.equal(documentCacheKey(a,'v1','case-a'),documentCacheKey(b,'v1','case-a'));
 assert.notEqual(documentCacheKey(a,'v1','case-a'),documentCacheKey(b,'v2','case-a'));
 assert.notEqual(documentCacheKey(a,'v1','case-a'),documentCacheKey(b,'v1','case-b'));
 assert.notEqual(documentCacheKey(a),documentCacheKey(b));
 assert.notEqual(documentCacheKey(a+'&revision=1','v1'),documentCacheKey(a+'&revision=2','v1'));
});
test('failed downloads are retried and never cached', async () => {
 const cache=new DocumentSessionCache(()=> 'alice');await assert.rejects(cache.load('doc',async()=>{throw Error('Forbidden');}));
 assert.equal(await (await cache.load('doc',async()=>new Blob(['valid']))).text(),'valid');
});
test('memory limit evicts old PDFs and skips oversized files', async () => {
 const cache=new DocumentSessionCache(()=> 'alice',5);await cache.load('a',async()=>new Blob(['123']));await cache.load('b',async()=>new Blob(['456']));
 assert.equal(cache.peek('a'),undefined);assert.equal(await cache.peek('b')?.text(),'456');
 await cache.load('large',async()=>new Blob(['123456']));assert.equal(cache.peek('large'),undefined);
});
test('unauthenticated previews do not retain documents', async () => {
 const cache=new DocumentSessionCache(()=>null);let calls=0;const load=async()=>{calls++;return new Blob(['pdf']);};await cache.load('doc',load);await cache.load('doc',load);assert.equal(calls,2);
});
