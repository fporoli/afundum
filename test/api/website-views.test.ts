import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isVisit, viewsRange } from '../../apps/api/src/website-views';

const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:128.0) Gecko/20100101 Firefox/128.0';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const DUCKDUCKGO = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile DuckDuckGo/5 Safari/537.36';

test('isVisit: a browser\'s GET counts', () => {
  for (const agent of [FIREFOX, IPHONE, DUCKDUCKGO]) assert.ok(isVisit('GET', { 'user-agent': agent }), agent);
  assert.ok(isVisit('get', { 'user-agent': [FIREFOX] }));
});

test('isVisit: programs, HEAD, prefetches and requests without a browser do not', () => {
  assert.ok(!isVisit('HEAD', { 'user-agent': FIREFOX }));
  assert.ok(!isVisit('GET', {}));
  assert.ok(!isVisit('GET', { 'user-agent': '' }));
  assert.ok(!isVisit('GET', { 'user-agent': FIREFOX, 'sec-purpose': 'prefetch;prerender' }));
  assert.ok(!isVisit('GET', { 'user-agent': FIREFOX, purpose: 'prefetch' }));
  for (const agent of [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0 Safari/537.36',
    'Mozilla/5.0 (compatible; DuckDuckBot/1.1; +http://duckduckgo.com/duckduckbot.html)',
    'Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'WhatsApp/2.23.20.0',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/126.0 Safari/537.36',
    'Mozilla/5.0 (compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)',
    'Mozilla/5.0 (compatible; website-import; +https://www.w3.org/)',
    'curl/8.7.1',
    'python-requests/2.32.3',
  ]) assert.ok(!isVisit('GET', { 'user-agent': agent }), agent);
});

test('viewsRange: 30 days unless 12 months is asked for', () => {
  assert.equal(viewsRange('12m'), '12m');
  for (const v of ['30d', undefined, '', 'all', ['12m']]) assert.equal(viewsRange(v), '30d');
});
