import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  BtvSourceUnavailableError, getWinterSchedule, VERIFIED_GROUPS,
} from '../scripts/btv-winter-schedule.mjs';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

for(const status of [403,429]){
  test('BTV HTTP '+status+' stops before subsequent requests without modifying fixtures',async()=>{
    const original=globalThis.fetch;
    const requested=[];
    globalThis.fetch=async(url)=>{requested.push(String(url));return {ok:false,status};};
    try {
      await assert.rejects(getWinterSchedule(),error=>{
        assert.ok(error instanceof BtvSourceUnavailableError);
        assert.equal(error.status,status);
        assert.equal(error.group,VERIFIED_GROUPS[0].group);
        return true;
      });
      assert.equal(requested.length,1,'Must not retry or use another source');
      assert.match(requested[0],/group=2257673/);
    } finally {globalThis.fetch=original;}
  });
}

test('unexpected BTV HTTP error is still a failure',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>({ok:false,status:500});
  try {await assert.rejects(getWinterSchedule(),/Winter group HTTP 500/);}
  finally {globalThis.fetch=original;}
});

test('blocked upstream attempts log in existing Supabase table and do not write fixture data',()=>{
  const script=read('scripts/sync-btv.mjs');
  const start=script.indexOf('try {\n  schedule =');
  const end=script.indexOf('const counts =',start);
  assert.ok(start>=0&&end>start,'Only the source-fetch section may block');
  const section=script.slice(start,end);
  assert.match(section,/BtvSourceUnavailableError/);
  assert.match(section,/if\(apply\)/);
  assert.match(section,/db\.from\('btv_import_runs'\)\.insert/);
  assert.match(section,/status:'blocked'/);
  assert.match(section,/process\.exit\(75\)/);
  assert.doesNotMatch(section,/\.from\('matches'\)/);
  assert.doesNotMatch(section,/\.from\('btv_fixture_snapshots'\)/);
  assert.doesNotMatch(section,/\.from\('news'\)/);
});

test('daily scheduled main workflow shows a warning for 403/429 and preserves optional summer sync',()=>{
  const wf=read('.github/workflows/btv-club-sync.yml');
  assert.match(wf,/cron: '17 5 \* \* \*'/);
  assert.match(wf,/if \[ "\$code" -eq 75 \]; then/g);
  assert.match(wf,/::warning title=BTV source blocked/);
  assert.match(wf,/::warning title=BTV source unavailable/);
  assert.match(wf,/exit "\$code"/g);
  assert.match(wf,/BTV_SUMMER_OPTIONAL: 'true'/);
  assert.match(wf,/BTV_SEASON_CODE="sommer-\$\(TZ=Europe\/Berlin date \+%Y\)" node scripts\/sync-btv\.mjs --apply/);
  assert.match(wf,/vars\.BTV_IMPORT_ENABLED == 'true'/);
  assert.match(wf,/github\.ref == 'refs\/heads\/main'/);
});
