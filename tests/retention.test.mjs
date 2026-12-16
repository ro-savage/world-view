import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
test('expiry removes replay independently, preserves distinct daily and monthly summaries across DST', () => {
  const db = process.env.DATABASE_URL?.split('?')[0].split('/').at(-1)
  assert.match(db || '', /^wv_test_\d+$/)
  const q = (sql) =>
    execFileSync('psql', ['-qAtX', '-d', db, '-v', 'ON_ERROR_STOP=1'], {
      input: sql,
      encoding: 'utf8',
    }).trim()
  const keep = readFileSync('sql/maintain.sql', 'utf8')
  q(`insert into core.sites values('archive','Pacific/Auckland','{"host":"example.org"}');
 insert into core.browsers values('archive',md5('b')::uuid,'hash','2023-09-23','2023-09-25','{}');
 insert into traffic.visits values('archive',md5('v')::uuid,md5('b')::uuid,'2023-09-23','2023-09-25',false);
 insert into traffic.views(site,id,visit,at,page,route,nav,source,tech,version)
 select 'archive',md5(i::text)::uuid,md5('v')::uuid,'2023-09-23T12:00:00Z'::timestamptz+i*interval '1 hour','/','/','document','{}','{}',1 from generate_series(0,23)i;
 insert into traffic.views(site,id,at,page,route,nav,source,tech,version) values('archive',md5('recent')::uuid,now()-interval '8 days','/','/','document','{}','{}',1);
 insert into replay.chunks values('archive',md5('recent')::uuid,0,'x',1,true,now()-interval '8 days');`)
  q(keep)
  q(keep)
  assert.equal(q("select count(*) from traffic.views where site='archive'"), '1')
  assert.equal(q("select count(*) from replay.chunks where site='archive'"), '0')
  assert.equal(q("select count(*) from core.browsers where site='archive'"), '0')
  assert.equal(q("select totals->>'views' from reporting.daily where site='archive' order by day"), '23\n1')
  assert.equal(q("select totals->>'browsers' from reporting.monthly where site='archive'"), '1')
})
