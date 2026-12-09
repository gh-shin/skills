#!/usr/bin/env node
// Appium XCUITest + WDA 최소 helper. 기기·팀 값은 환경변수로만 받는다.
//   node wda.mjs check       세션 열기 → 잠금·전경 앱 확인 → 세션 닫기
//   node wda.mjs lock-cycle  잠금·해제 1회 (false → true → false)
// 필수: UDID, TEAM_ID, WDA_BUILD, WDA_BUNDLE_ID
// 선택: APPIUM_URL(기본 http://127.0.0.1:4725), WDA_LOCAL_PORT(8105), MJPEG_PORT(9105),
//       APP_BUNDLE_ID, SESSION_FILE(세션 재사용), NEW_COMMAND_TIMEOUT(0)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const env = process.env;
const W3C_ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const origin = () => env.APPIUM_URL ?? 'http://127.0.0.1:4725';

export async function req(method, path, body, timeoutMs = 300_000) {
  const response = await fetch(origin() + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await response.json();
  if (!response.ok || json.value?.error) {
    const error = new Error(`${method} ${path}: ${json.value?.error ?? response.status} ${String(json.value?.message ?? '').slice(0, 300)}`);
    error.code = json.value?.error;
    throw error;
  }
  return json.value;
}

export function capabilities() {
  const missing = ['UDID', 'TEAM_ID', 'WDA_BUILD', 'WDA_BUNDLE_ID'].filter(name => !env[name]);
  if (missing.length) throw new Error(`환경변수가 필요하다: ${missing.join(', ')}`);
  return {
    platformName: 'iOS',
    'appium:automationName': 'XCUITest',
    'appium:udid': env.UDID,
    'appium:xcodeOrgId': env.TEAM_ID,
    'appium:xcodeSigningId': 'Apple Development',
    'appium:updatedWDABundleId': env.WDA_BUNDLE_ID,
    'appium:derivedDataPath': env.WDA_BUILD,
    'appium:usePrebuiltWDA': true,
    'appium:noReset': true,
    'appium:shouldTerminateApp': false,
    'appium:skipLogCapture': true,
    'appium:wdaLocalPort': Number(env.WDA_LOCAL_PORT ?? 8105),
    'appium:mjpegServerPort': Number(env.MJPEG_PORT ?? 9105),
    'appium:newCommandTimeout': Number(env.NEW_COMMAND_TIMEOUT ?? 0),
    ...(env.APP_BUNDLE_ID && { 'appium:bundleId': env.APP_BUNDLE_ID, 'appium:autoLaunch': false }),
  };
}

// sessionFile이 살아 있는 세션을 가리키면 재사용하고, 아니면 새 세션을 열어 기록한다.
export async function openSession({ sessionFile = env.SESSION_FILE } = {}) {
  let id = sessionFile && existsSync(sessionFile) ? readFileSync(sessionFile, 'utf8').trim() : '';
  if (id) {
    try { await req('GET', `/session/${id}/appium/settings`, undefined, 10_000); } catch { id = ''; }
  }
  if (!id) {
    id = (await req('POST', '/session', { capabilities: { alwaysMatch: capabilities() } })).sessionId;
    if (sessionFile) writeFileSync(sessionFile, id);
  }
  const wda = session(id);
  await wda.settings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0 });
  return wda;
}

export function session(id) {
  const base = `/session/${id}`;
  const ex = (script, args = {}) => req('POST', `${base}/execute/sync`, { script, args: [args] });
  const elementKey = element => element?.[W3C_ELEMENT] ?? element?.ELEMENT;
  // 단수 조회: 전체 트리 snapshot을 피한다. 없으면 null.
  const findOne = async (using, value) => {
    try { return elementKey(await req('POST', `${base}/element`, { using, value })); } catch (error) {
      if (error.code === 'no such element') return null;
      throw error;
    }
  };
  const rect = element => req('GET', `${base}/element/${element}/rect`);
  return {
    id,
    ex,
    settings: settings => req('POST', `${base}/appium/settings`, { settings }),
    byId: accessibilityId => findOne('accessibility id', accessibilityId),
    byPredicate: predicate => findOne('-ios predicate string', predicate),
    attr: (element, name) => req('GET', `${base}/element/${element}/attribute/${name}`),
    rect,
    click: element => req('POST', `${base}/element/${element}/click`, {}),
    // hit point가 {-1,-1}인 호환 모드에서도 동작하도록 같은 snapshot의 rect 중심을 누른다.
    tapCenter: async element => {
      const { x, y, width, height } = await rect(element);
      return ex('mobile: tap', { x: x + width / 2, y: y + height / 2 });
    },
    isLocked: () => ex('mobile: isLocked'),
    lock: () => ex('mobile: lock', { seconds: 0 }),
    unlock: () => ex('mobile: unlock'),
    activate: bundleId => ex('mobile: activateApp', { bundleId }),
    appState: bundleId => ex('mobile: queryAppState', { bundleId }),
    activeApp: () => ex('mobile: activeAppInfo'),
    close: () => req('DELETE', base),
  };
}

export async function lockCycle(wda) {
  const before = await wda.isLocked();
  if (before !== false) throw new Error('시작 전에 기기가 잠겨 있다. 먼저 잠금을 해제한다.');
  await wda.lock();
  const during = await wda.isLocked();
  await wda.unlock();
  const after = await wda.isLocked();
  return { before, during, after, pass: during === true && after === false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2] ?? 'check';
  if (!['check', 'lock-cycle'].includes(command)) throw new Error(`알 수 없는 명령: ${command}`);
  const wda = await openSession({ sessionFile: undefined });
  try {
    if (command === 'check') {
      const { bundleId } = await wda.activeApp();
      console.log(JSON.stringify({ locked: await wda.isLocked(), activeApp: bundleId }));
    } else {
      const result = await lockCycle(wda);
      console.log(JSON.stringify(result));
      if (!result.pass) process.exitCode = 1;
    }
  } finally {
    await wda.close();
  }
}
