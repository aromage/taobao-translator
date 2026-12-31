// 실제 상품 이미지로 AI별 번역을 확인한다: node test/engines.mjs claude 1.jpg 2.jpg
import fs from 'node:fs';
import { translate } from '../helper/engines.mjs';

const [engine, ...files] = process.argv.slice(2);
const started = Date.now();
try {
  const results = await translate(engine, files.map((f) => [fs.readFileSync(f).toString('base64')]), '【米哈游/崩坏3】POTEPOTTE-R系列 坐姿滴胶公仔盲盒');
  console.log(`== ${engine} ${process.env.TIT_CLAUDE_MODEL ?? ''} ${((Date.now() - started) / 1000).toFixed(1)}s`);
  results.forEach((lines, i) => { console.log(`# ${files[i]}`); lines.forEach((l) => console.log(`[${l.kind}] ${l.zh} => ${l.ko}`)); });
} catch (e) {
  console.log(`== ${engine} FAIL ${((Date.now() - started) / 1000).toFixed(1)}s: ${e.message}`);
  process.exitCode = 1;
}
