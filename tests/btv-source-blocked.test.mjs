import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  BtvSourceUnavailableError,
  getWinterSchedule,
  VERIFIED_GROUPS,
} from '../scripts/btv-winter-schedule.mjs';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

for(const status of [403,429]){
  test('BTV HTTP '+status+' blocks the winter import before any further fetch',async()=>{
    const original=globalThis.fetch;
    const requested=[];
    globalThis.fetch=async(url)=>{
      requested.push(String(url));
      return {ok:false,status};
    };
    try{
      await assert.rejects(getWinterSchedule(),(error)=>{
        assert.ok(error instanceof BtvSourceUnavailableError);
        assert.equal(error.status,status);
        assert.equal(error.group,VERIFIED_GROUPS[0].group);
        assert.match(error.message,/no retry or fixture changes/);
        return true;
      });
      assert.equal(requested.length,1,'Must not retry or seek alternative BTV URLs');
      assert.match(requested[0],/group=2257673/);
    }finally{
      globalThis.fetch=original;
    }
  });
}

test('unexpected BTV errors remain failures rather than being silently ignored',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>({ok:false,status:500});
  try{
    await assert.rejects(getWinterSchedule(),/Winter group HTTP 500/);
  }finally{globalThis.fetch=original;}
});

test('blocked attempts use the existing server-side import log without fixture writes',()=>{
  const sync=read('scripts/sync-btv.mjs');
  const begin=sync.indexOf('try {\n  schedule =');
  const end=sync.indexOf('const counts =',begin);
  assert.ok(begin>=0 && end>begin);
  const section=sync.slice(begin,end);
  assert.match(section,/BtvSourceUnavailableError/);
  assert.match(section,/if\(apply\)/);
  assert.match(section,/db\.from\('btv_import_runs'\)\.insert/);
  assert.match(section,/status:'blocked'/);
  assert.match(section,/process\.exit\(75\)/);
  assert.doesNotMatch(section,/\.from\('matches'\)/);
  assert.doesNotMatch(section,/\.from\('btv_fixture_snapshots'\)/);
  assert.doesNotMatch(section,/\.from\('news'\)/);
});

test('known HTTP 403/429 is a yellow warning; unexpected errors still fail CI',()=>{
  const workflow=read('.github/workflows/btv-club-sync.yml');
  assert.match(workflow,/if \[ "\$code" -eq 75 \]; then/g);
  assert.match(workflow,/::warning title=BTV source blocked/);
  assert.match(workflow,/::warning title=BTV source unavailable/);
  assert.match(workflow,/exit "\$code"/g);
  assert.match(workflow,/github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow,/vars\.BTV_IMPORT_ENABLED == 'true'/);
});

test('admin shows last verified winter refresh separately from latest blocked attempt',()=>{
  const admin=read('src/scripts/admin.ts');
  const summary=read('src/scripts/phase8.ts');
  assert.match(admin,/lastVerified\.data\?\.\[0\]/);
  assert.match(admin,/Letzter erfolgreicher BTV-Abgleich/);
  assert.match(admin,/Letzter Abrufversuch/);
  assert.match(admin,/latest\?\.status === 'blocked'/);
  assert.match(summary,/\.eq\('season_code','winter-2026-2027'\)\.eq\('status','success'\)/);
  assert.match(summary,/Vorhandene Begegnungen und Ergebnisse wurden nicht verändert/);
});
