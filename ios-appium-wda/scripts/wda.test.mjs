// 가짜 Appium 서버로 wda.mjs의 요청 형식과 잠금 판정을 확인한다. 실행: node --test scripts/wda.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const calls = [];
let locked = false;
const server = createServer((request, response) => {
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    const body = raw ? JSON.parse(raw) : undefined;
    calls.push({ method: request.method, url: request.url, body });
    const reply = (value, status = 200) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ value })); };
    if (request.method === 'POST' && request.url === '/session') return reply({ sessionId: 's1' });
    if (request.url.endsWith('/element')) return reply({ error: 'no such element', message: 'missing' }, 404);
    if (request.url.endsWith('/execute/sync')) {
      const script = body.script;
      if (script === 'mobile: lock') locked = true;
      if (script === 'mobile: unlock') locked = false;
      return reply(script === 'mobile: isLocked' ? locked : null);
    }
    return reply(null);
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
Object.assign(process.env, {
  APPIUM_URL: `http://127.0.0.1:${server.address().port}`,
  UDID: 'device', TEAM_ID: 'team', WDA_BUILD: '/tmp/wda', WDA_BUNDLE_ID: 'com.example.appium.WebDriverAgentRunner',
});
const { openSession, lockCycle, capabilities } = await import('./wda.mjs');

test('세션 capability는 prebuilt WDA와 환경변수 값을 쓴다', async () => {
  const wda = await openSession({ sessionFile: undefined });
  const caps = calls.find(call => call.url === '/session').body.capabilities.alwaysMatch;
  assert.equal(caps['appium:usePrebuiltWDA'], true);
  assert.equal(caps['appium:updatedWDABundleId'], 'com.example.appium.WebDriverAgentRunner');
  assert.equal(wda.id, 's1');
});

test('잠금 cycle은 false → true → false일 때만 통과한다', async () => {
  const wda = await openSession({ sessionFile: undefined });
  assert.deepEqual(await lockCycle(wda), { before: false, during: true, after: false, pass: true });
});

test('요소가 없으면 null을 돌려준다', async () => {
  const wda = await openSession({ sessionFile: undefined });
  assert.equal(await wda.byId('missing-id'), null);
});

test('필수 환경변수가 없으면 세션을 열지 않는다', () => {
  const saved = process.env.UDID;
  delete process.env.UDID;
  assert.throws(() => capabilities(), /UDID/);
  process.env.UDID = saved;
});

test.after(() => server.close());
