// GitHub에 올라온 최신 버전을 받아 이 폴더에 덮어쓴다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_ZIP = process.env.TIT_ZIP || 'https://github.com/aromage/taobao-translator/releases/latest/download/taobao-translator.zip';
const root = path.resolve(import.meta.dirname, '..');
const manifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'extension/manifest.json'), 'utf8'));
const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taobao-update-'));

try {
  const res = await fetch(URL_ZIP).catch(() => null);
  if (!res?.ok) throw new Error(`새 버전을 받지 못했습니다${res ? ` (${res.status})` : ''}. 인터넷 연결을 확인하고 다시 실행해 주세요.`);
  fs.writeFileSync(path.join(tmp, 'new.zip'), Buffer.from(await res.arrayBuffer()));
  const files = path.join(tmp, 'files');
  fs.mkdirSync(files);
  // 윈도우에 들어 있는 tar는 zip도 푼다.
  const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  if (spawnSync(tar, ['-xf', '../new.zip'], { cwd: files, windowsHide: true }).status !== 0) throw new Error('받은 파일의 압축을 풀지 못했습니다.');
  const now = manifest(root), next = manifest(files);
  if (next.key !== now.key) throw new Error('받은 파일이 이 프로그램이 아닙니다.');
  if (!newer(next.version, now.version)) {
    console.log(`이미 최신 버전입니다 (${now.version}).`);
  } else {
    // 버전이 적힌 파일은 마지막에 바꾼다. 중간에 실패해도 다시 실행하면 처음부터 덮어쓴다.
    const last = path.join('extension', 'manifest.json');
    try {
      fs.cpSync(files, root, { recursive: true, force: true, filter: (src) => path.relative(files, src) !== last });
      fs.copyFileSync(path.join(files, last), path.join(root, last));
    } catch (e) {
      throw new Error(`파일을 바꾸지 못했습니다 (${e.code ?? e.message}). 이 폴더의 파일을 연 프로그램을 닫고 update.bat을 다시 실행해 주세요.`);
    }
    console.log(`${now.version}에서 ${next.version}(으)로 바꿨습니다.\n`);
    const auto = spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'TaobaoTranslator'], { windowsHide: true }).status === 0;
    if (auto && !process.env.TIT_ZIP) {
      const on = spawnSync(process.execPath, [path.join(root, 'helper/autostart.mjs'), 'on'], { stdio: 'inherit' });
      if (on.status !== 0) {
        process.exitCode = 1;
        console.log('파일은 바꿨지만 도우미를 새로 켜지 못했습니다. 컴퓨터를 다시 시작하거나, 위 안내대로 한 뒤 autostart-on.bat을 실행해 주세요.');
      }
    }
    else console.log('도우미를 start.bat으로 켜 두었다면 그 창을 닫고 다시 켜 주세요.');
    console.log('\n마지막으로 할 일:\n 1. 주소창에 whale://extensions (크롬은 chrome://extensions)를 열고 "타오바오 번역"의 새로고침 버튼을 누릅니다.\n 2. 열려 있는 타오바오, 티몰 페이지를 새로고침(F5)합니다.');
  }
} catch (e) {
  console.log(e.message);
  process.exitCode = 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
