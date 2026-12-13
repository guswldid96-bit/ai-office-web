/* 이 파일에는 비밀값을 두지 않습니다. 주소와 공개 클라이언트 ID 만 둡니다. */
window.AI_OFFICE_CONFIG = {
  // Render 에 배포한 릴레이 주소 (끝에 / 없이)
  RELAY_BASE_URL: "https://ai-office-relay-x88k.onrender.com",

  // Google Cloud Console > OAuth 클라이언트 ID (웹 애플리케이션)
  GOOGLE_CLIENT_ID: "572522319941-rdba2jujd2dvsa93pokkif354a87bo2q.apps.googleusercontent.com",

  // 폴링 주기(ms) — 비서실 지시 25초 / 채팅방 28초
  POLL_DESK_MS: 25000,
  POLL_ROOM_MS: 28000,

  // 자동 회의 기본 턴 수 (4·6·8)
  DEFAULT_MEETING_TURNS: 4,
};
