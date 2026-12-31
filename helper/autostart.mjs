// 윈도우를 켤 때 도우미가 창 없이 켜지도록 등록하거나(on) 해제한다(off).
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { EXTENSION_ORIGIN, PORT } from './server.mjs';

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', NAME = 'TaobaoTranslator';
const server = path.join(import.meta.dirname, 'server.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (url) => fetch(`http://127.0.0.1:${PORT}${url}`, { method: 'POST', headers: { Origin: EXTENSION_ORIGIN } }).catch(() => null);

// 켜져 있는 도우미를 끈다. 예전 버전은 스스로 끄지 못한다.
async function stop() {
  const res = await call('/quit');
  if (!res) return true;
  await sleep(700);
  return !(await call('/engines'));
}

if (process.platform !== 'win32') { console.log('윈도우에서만 쓸 수 있습니다.'); process.exit(1); }

if (process.argv[2] === 'off') {
  spawnSync('reg', ['delete', KEY, '/v', NAME, '/f'], { windowsHide: true });
  if (await stop()) console.log('자동 실행을 해제하고 도우미를 껐습니다. 필요할 때 start.bat으로 켜세요.');
  else { console.log('자동 실행은 해제했지만 예전 도우미가 아직 켜져 있습니다. 그 검은 창을 닫거나 컴퓨터를 다시 시작해 주세요.'); process.exitCode = 1; }
} else {
  if (!(await stop())) { console.log('예전 도우미가 켜져 있습니다. 그 검은 창을 닫고 다시 실행해 주세요.'); process.exit(1); }
  // Node를 새 버전으로 바꿔도 되도록 경로 대신 이름만 적는다. 배치 파일을 거치면 띄어쓰기가 있는 폴더에서 켜지지 않는다.
  const command = `conhost.exe --headless node.exe "${server}"`;
  if (command.length > 260) { console.log('폴더 경로가 너무 깁니다. C:\\taobao-translator처럼 짧은 곳으로 옮기고 다시 실행해 주세요.'); process.exit(1); }
  const added = spawnSync('reg', ['add', KEY, '/v', NAME, '/t', 'REG_SZ', '/d', command, '/f'], { windowsHide: true });
  if (added.status !== 0) { console.log('시작 프로그램에 등록하지 못했습니다.'); process.exit(1); }
  spawn(process.execPath, [server], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  await sleep(1500);
  const alive = await call('/engines');
  if (!alive) process.exitCode = 1;
  console.log(alive ? '등록했습니다. 이제 윈도우를 켜면 도우미가 창 없이 켜집니다. 지금도 켜져 있습니다.' : '등록했지만 도우미가 켜지지 않았습니다. start.bat을 실행해 오류를 확인해 주세요.');
}
