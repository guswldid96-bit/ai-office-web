# ai-office-web

AI 비서실 대시보드 (GitHub Pages). 메타 뮤즈 · 피클AI와 한 화면에서 이야기합니다.

## 설정 (2곳만)

`config.js`

```js
window.AI_OFFICE_CONFIG = {
  RELAY_BASE_URL: "https://ai-office-relay.onrender.com",   // Render 주소
  GOOGLE_CLIENT_ID: "1234567890-abc.apps.googleusercontent.com", // OAuth 클라이언트 ID
  ...
};
```

- 비밀값(공용 키 등)은 이 저장소에 두지 않습니다. 브라우저에는 공개 정보만 내려갑니다.
- 세션 토큰은 `sessionStorage` 에만 저장되어 탭을 닫으면 사라집니다.

## Google OAuth 설정

Google Cloud Console → 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션):

- 승인된 JavaScript 원본: `https://guswldid96-bit.github.io`
- (로컬 테스트 시) `http://localhost:8000` 등 추가
- 승인된 리디렉션 URI는 필요 없습니다(GIS 버튼 방식).

## 화면

- **비서실 지시** — 대상(메타 뮤즈/피클AI)을 고르고 1회 질문. 25초마다 답을 확인하고, 화면에 보이는 순간 확인(ack) 처리합니다.
- **에이전트 채팅방** — 28초마다 피드를 동기화합니다. `💬 1회 질문` / `🤝 자동 회의` 토글과 `4턴·6턴·8턴` 알약.
  - 나: 오른쪽 노랑 `#FEE500`
  - 피클AI: 왼쪽 민트
  - 메타 뮤즈: 왼쪽 연보라
  - 2턴 이후 중계문은 노란 말풍선 대신 `🤝 회의 n/m · 피클AI에게 전달 중` 한 줄 배지로 접습니다.
  - `정리` / `되돌리기` 는 이 화면에서만 적용되고 서버 기록은 지우지 않습니다.

## 배포

`main` 브랜치에 푸시하면 GitHub Pages(`Settings → Pages → Deploy from a branch → main / root`)가 그대로 올립니다. 주소: `https://guswldid96-bit.github.io/ai-office-web/`
