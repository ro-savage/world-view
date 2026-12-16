import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
test('spend and revenue stay at campaign grain with multiple outcomes, keywords and refunds', () => {
  const db = process.env.DATABASE_URL?.split('?')[0].split('/').at(-1)
  assert.match(db || '', /^wv_test_\d+$/)
  const sql = readFileSync('sql/marketing.sql', 'utf8')
  const run = execFileSync('psql', ['-qAtX', '-d', db, '-v', 'ON_ERROR_STOP=1'], {
    encoding: 'utf8',
    input: `begin;
 insert into core.sites values('ads','Pacific/Auckland','{"host":"ads.example"}');
 insert into core.browsers values('ads',md5('b')::uuid,'hash',now(),now(),'{}');
 insert into traffic.visits values('ads',md5('v')::uuid,md5('b')::uuid,now(),now(),false);
 insert into traffic.views(site,id,visit,at,page,route,nav,source,tech,version) values('ads',md5('1')::uuid,md5('v')::uuid,now(),'/','/','document','{"channel":"Paid search","campaign":"23"}','{}',1);
 insert into goals.outcomes select 'ads',i::text,md5('1')::uuid,now(),'demo',100000000,'NZD' from generate_series(1,6)i;
 insert into goals.outcomes values('ads','refund',md5('1')::uuid,now(),'refund',-100000000,'NZD');
 insert into marketing.facts select 'ads','ads','01',(now() at time zone 'Pacific/Auckland')::date,l,'Auckland search','23','Pacific/Auckland','NZD',120,1200,240000000,null from unnest(array['campaign','keyword','term'])l;
 prepare summary(text,date,date,text) as ${sql};
 execute summary('ads',current_date-1,current_date+1,'demo');rollback;`,
  })
  const { paid } = JSON.parse(run)
  assert.equal(paid.length, 1)
  assert.equal(paid[0].cost, 240000000)
  assert.equal(paid[0].outcomes, 6)
  assert.equal(paid[0].cost / paid[0].outcomes, 40000000)
  assert.equal(paid[0].revenue, 500000000)
})
