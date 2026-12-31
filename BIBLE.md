# 바이블

- **왜**: 타오바오 상세 설명은 이미지 속 중국어라 브라우저 번역이 안 되고, 글자 번역은 원문이 사라지고 굿즈 용어가 틀린다.
- **누가**: 호요버스 굿즈를 주문하는 나와 지인. 각자 자기 Claude, Codex, Gemini 계정을 쓴다.
- **핵심 작업**: 상품 페이지를 내리면 상세 이미지와 상품 글자의 중국어가 한국어로 보인다.
- **하지 않을 것**: 주문이나 장바구니 조작, 한 사람의 AI 계정을 여럿이 나눠 쓰기, 이미지 위에 글자 덮어쓰기(필요해지면 다시 논의).

## 구조

`extension`(`content.js` 이미지와 조작 막대, `text.js` 페이지 글자, `background.js` 이미지 자르기와 저장) → `helper`(127.0.0.1:47831) → AI CLI

- 용어집과 번역 지시: `helper/engines.mjs`의 `GLOSSARY`, `IMAGE_INSTRUCTIONS`, `TEXT_INSTRUCTIONS`
- 확인: `node test/e2e.mjs claude|codex|gemini|fake` (fake는 AI 한도를 쓰지 않음, `test-data`의 실제 상품 이미지 사용)
- `test-data`의 상품 이미지는 저작권 때문에 GitHub에 올리지 않는다. 다른 PC에서 테스트하려면 직접 넣는다.
- 배포: `manifest.json`의 버전을 올리고 `python tools/pack.py`로 `dist/taobao-translator.zip`을 만든 뒤 GitHub 릴리스에 같은 이름으로 올린다. `update.bat`이 최신 릴리스를 받는다.
