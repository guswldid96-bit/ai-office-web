/* AI 비서실 대시보드
 * - 세션 토큰은 sessionStorage 에만 둡니다(탭을 닫으면 사라짐).
 * - 401 이 오면 즉시 로그아웃 화면으로 돌아갑니다.
 */
(() => {
  "use strict";

  const config = window.AI_OFFICE_CONFIG || {};
  const BASE = String(config.RELAY_BASE_URL || "").replace(/\/+$/, "");
  const CONFIGURED =
    BASE &&
    !BASE.startsWith("REPLACE") &&
    String(config.GOOGLE_CLIENT_ID || "").startsWith("REPLACE") === false;
  const DESK_POLL = Number(config.POLL_DESK_MS) || 25000;
  const ROOM_POLL = Number(config.POLL_ROOM_MS) || 28000;

  const KEY_SESSION = "aiOffice.session";
  const KEY_EMAIL = "aiOffice.email";
  const KEY_MODE = "aiOffice.mode";
  const KEY_TURNS = "aiOffice.turns";
  const KEY_DESK_TARGET = "aiOffice.deskTarget";
  const KEY_ROOM_TARGET = "aiOffice.roomTarget";
  const KEY_HIDDEN = "aiOffice.hidden";

  const PARTY = {
    web: { label: "메타 뮤즈", kind: "muse", emoji: "🎼" },
    "agent-room": { label: "메타 뮤즈", kind: "muse", emoji: "🎼" },
    pickle: { label: "피클AI", kind: "pickle", emoji: "🥒" },
  };

  const $ = (selector) => document.querySelector(selector);
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const state = {
    session: sessionStorage.getItem(KEY_SESSION) || "",
    email: sessionStorage.getItem(KEY_EMAIL) || "",
    tab: "desk",
    items: [],
    hidden: new Set(readHidden()),
    mode: sessionStorage.getItem(KEY_MODE) === "meeting" ? "meeting" : "single",
    turns: Number(sessionStorage.getItem(KEY_TURNS)) || Number(config.DEFAULT_MEETING_TURNS) || 4,
    deskTarget: sessionStorage.getItem(KEY_DESK_TARGET) === "pickle" ? "pickle" : "muse",
    roomTarget: sessionStorage.getItem(KEY_ROOM_TARGET) === "pickle" ? "pickle" : "muse",
    pollTimer: null,
    sending: false,
    acking: false,
    retrying: false,
  };

  /* ------------------------------------------------------------ 공통 */
  function party(source) {
    return PARTY[source] || PARTY.web;
  }

  function readHidden() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(KEY_HIDDEN) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  function saveHidden() {
    sessionStorage.setItem(KEY_HIDDEN, JSON.stringify([...state.hidden]));
  }

  function timeLabel(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  }

  function stripHeader(message) {
    return String(message || "")
      .replace(/^\[자동 회의 \d+\/\d+\][^\n]*\n*/, "")
      .trim();
  }

  function toast(text, ms = 2400) {
    const node = $("#toast");
    node.textContent = text;
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
      node.hidden = true;
    }, ms);
  }

  function isNearBottom(node) {
    return node.scrollHeight - node.scrollTop - node.clientHeight < 90;
  }

  function setSyncNote(text) {
    const node = $("#sync-note");
    if (node) node.textContent = text;
  }

  /* ------------------------------------------------------------ API */
  class SessionExpired extends Error {}
  class ApiError extends Error {}

  async function api(path, { method = "GET", body, timeout = 25000 } = {}) {
    if (!state.session) throw new SessionExpired("no session");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let response;
    try {
      response = await fetch(BASE + path, {
        method,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${state.session}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      throw new ApiError("network");
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 401) {
      signOut("세션이 만료됐어요. 다시 로그인해 주세요.");
      throw new SessionExpired("expired");
    }
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const detail = data && data.detail ? String(data.detail) : `오류 ${response.status}`;
      throw new ApiError(detail);
    }
    return data || {};
  }

  /* ------------------------------------------------------------ 로그인 */
  function showLogin(message = "", ok = false) {
    $("#app-view").hidden = true;
    $("#login-view").hidden = false;
    const node = $("#login-message");
    node.textContent = message;
    node.classList.toggle("ok", ok);
  }

  function signOut(message = "") {
    state.session = "";
    state.email = "";
    state.items = [];
    sessionStorage.removeItem(KEY_SESSION);
    sessionStorage.removeItem(KEY_EMAIL);
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = null;
    showLogin(message);
    initGoogle();
  }

  async function loginWithCredential(credential) {
    if (!credential) return;
    const node = $("#login-message");
    node.classList.remove("ok");
    node.textContent = "확인 중이에요…";
    try {
      const response = await fetch(BASE + "/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = data && data.detail ? ` (${data.detail})` : "";
        node.textContent =
          response.status === 403
            ? "이 계정은 허용 목록에 없어요."
            : "로그인하지 못했어요. 다시 시도해 주세요." + detail;
        return;
      }
      state.session = data.session_token;
      state.email = data.email || "";
      sessionStorage.setItem(KEY_SESSION, state.session);
      sessionStorage.setItem(KEY_EMAIL, state.email);
      boot();
    } catch {
      node.textContent = "릴레이 서버에 연결하지 못했어요. 주소를 확인해 주세요.";
    }
  }

  let googleAttempts = 0;

  function initGoogle() {
    if (!CONFIGURED) {
      $("#login-message").textContent =
        "config.js 에 Render 주소와 Google 클라이언트 ID를 먼저 넣어 주세요.";
      $("#token-fallback").open = true;
      return;
    }
    if (!(window.google && window.google.accounts && window.google.accounts.id)) {
      googleAttempts += 1;
      if (googleAttempts > 25) {
        $("#login-message").textContent =
          "구글 로그인을 불러오지 못했어요. 광고 차단을 끄거나 아래에 ID 토큰을 붙여넣어 주세요.";
        $("#token-fallback").open = true;
        return;
      }
      setTimeout(initGoogle, 400);
      return;
    }
    window.google.accounts.id.initialize({
      client_id: config.GOOGLE_CLIENT_ID,
      callback: (response) => loginWithCredential(response.credential),
      auto_select: false,
      cancel_on_tap_outside: true,
      ux_mode: "popup",
    });
    window.google.accounts.id.renderButton($("#gsi-button"), {
      type: "standard",
      theme: "outline",
      size: "large",
      shape: "pill",
      text: "signin_with",
      locale: "ko",
      width: 260,
    });
  }

  /* ------------------------------------------------------------ 앱 시작 */
  function boot() {
    $("#login-view").hidden = true;
    $("#app-view").hidden = false;
    $("#user-email").textContent = state.email;
    applyControls();
    refresh({ silent: false });
    schedulePoll();
    setSyncNote("동기화 중…");
  }

  function schedulePoll() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    const interval = state.tab === "room" ? ROOM_POLL : DESK_POLL;
    state.pollTimer = setInterval(() => {
      if (document.visibilityState === "visible") refresh({ silent: true });
    }, interval);
  }

  async function refresh({ silent = true } = {}) {
    if (!state.session) return;
    try {
      const data = await api("/api/agent-chat/feed?limit=300");
      const list = data.items || [];
      const before = state.items.length;
      state.items = list;
      renderAll();
      const now = new Date();
      setSyncNote(`방금 동기화 · ${timeLabel(now.toISOString())}`);
      if (!silent && before === 0 && list.length) toast("지난 대화를 불러왔어요");
    } catch (error) {
      if (error instanceof SessionExpired) return;
      setSyncNote("연결이 잠시 끊겼어요 · 다시 시도합니다");
      // Render 무료 인스턴스가 잠들어 있으면 첫 요청이 30~60초 걸린다.
      if (!state.retrying) {
        state.retrying = true;
        setTimeout(() => {
          state.retrying = false;
          refresh({ silent: true });
        }, 6000);
      }
    }
  }

  /* ------------------------------------------------------------ 그리기 */
  function emptyNote(text) {
    return el("p", "chat-empty", text);
  }

  function meBubble(item, text) {
    const row = el("div", "msg me");
    const stack = el("div", "stack");
    stack.append(el("div", "bubble", text === undefined ? item.message : text));
    stack.append(el("div", "stamp", timeLabel(item.created_at)));
    row.append(stack);
    return row;
  }

  function agentBubble(item, { pending = false, showAck = false } = {}) {
    const info = party(item.source);
    const row = el("div", `msg ${info.kind}`);
    row.append(el("div", "avatar", info.emoji));
    const stack = el("div", "stack");
    stack.append(el("div", "who-label", info.label));
    if (pending) {
      const bubble = el("div", "bubble typing");
      bubble.append(el("i"), el("i"), el("i"));
      stack.append(bubble);
    } else {
      stack.append(el("div", "bubble", item.reply || ""));
      if (showAck && item.acked) stack.append(el("div", "ack", "확인함"));
    }
    row.append(stack);
    return row;
  }

  function relayBadge(item) {
    const wrap = el("div", "relay-badge");
    const info = party(item.source);
    wrap.append(
      el("span", "", `🤝 회의 ${item.turn_index}/${item.max_turns} · ${info.label}에게 전달 중`)
    );
    return wrap;
  }

  function meetingBadge(text) {
    const wrap = el("div", "meeting-badge");
    wrap.append(el("span", "", text));
    return wrap;
  }

  function renderDesk() {
    const list = $("#desk-list");
    const stick = isNearBottom(list);
    list.textContent = "";
    const items = state.items.filter((item) => !item.meeting_id);
    if (!items.length) {
      list.append(emptyNote("아직 오간 지시가 없어요.\n아래에 적어 전달해 보세요."));
    }
    items.forEach((item) => {
      list.append(meBubble(item));
      list.append(
        item.status === "done" ? agentBubble(item, { showAck: true }) : agentBubble(item, { pending: true })
      );
    });
    if (stick) list.scrollTop = list.scrollHeight;
  }

  function renderRoom() {
    const list = $("#room-list");
    const stick = isNearBottom(list);
    list.textContent = "";
    const items = state.items.filter((item) => !state.hidden.has(item.id));
    if (!items.length) {
      list.append(emptyNote("방이 조용해요.\n1회 질문이나 자동 회의를 시작해 보세요."));
    }
    items.forEach((item) => {
      if (!item.meeting_id) {
        list.append(meBubble(item));
      } else if (Number(item.turn_index) <= 1) {
        list.append(meetingBadge(`🤝 자동 회의 ${item.max_turns}턴 시작`));
        list.append(meBubble(item, item.topic || stripHeader(item.message)));
      } else {
        list.append(relayBadge(item));
      }
      list.append(item.status === "done" ? agentBubble(item) : agentBubble(item, { pending: true }));
    });
    if (stick) list.scrollTop = list.scrollHeight;
  }

  function renderAll() {
    renderDesk();
    renderRoom();
    updateUndoButton();
    ackVisible();
  }

  function activeItems() {
    return state.tab === "desk"
      ? state.items.filter((item) => !item.meeting_id)
      : state.items.filter((item) => !state.hidden.has(item.id));
  }

  async function ackVisible() {
    if (state.acking || !state.session || document.visibilityState !== "visible") return;
    const ids = activeItems()
      .filter((item) => item.status === "done" && !item.acked)
      .map((item) => item.id);
    if (!ids.length) return;
    state.acking = true;
    try {
      const result = await api("/api/muse-chat/ack", { method: "POST", body: { ids } });
      (result.acked || []).forEach((id) => {
        const item = state.items.find((row) => row.id === id);
        if (item) item.acked = true;
      });
      if (state.tab === "desk") renderDesk();
    } catch {
      /* 다음 폴링에서 다시 시도한다 */
    } finally {
      state.acking = false;
    }
  }

  /* ------------------------------------------------------------ 조작 */
  function applyControls() {
    document.querySelectorAll("#desk-target button").forEach((button) => {
      const on = button.dataset.target === state.deskTarget;
      button.classList.toggle("is-on", on);
      button.setAttribute("aria-checked", String(on));
    });
    document.querySelectorAll("#room-target button").forEach((button) => {
      const on = button.dataset.target === state.roomTarget;
      button.classList.toggle("is-on", on);
      button.setAttribute("aria-checked", String(on));
    });
    document.querySelectorAll("#mode-toggle button").forEach((button) => {
      const on = button.dataset.mode === state.mode;
      button.classList.toggle("is-on", on);
      button.setAttribute("aria-checked", String(on));
    });
    document.querySelectorAll("#turns-pills button").forEach((button) => {
      const on = Number(button.dataset.turns) === state.turns;
      button.classList.toggle("is-on", on);
      button.setAttribute("aria-checked", String(on));
    });
    $("#turns-pills").hidden = state.mode !== "meeting";
    $("#room-target").hidden = state.mode !== "single";
    const input = $("#room-input");
    input.placeholder =
      state.mode === "meeting"
        ? `주제를 적으면 ${state.turns}턴 회의가 시작돼요`
        : "지시를 적고 보내면 답이 와요";
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tab").forEach((button) => {
      const on = button.dataset.tab === tab;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-selected", String(on));
    });
    $("#tab-desk").classList.toggle("is-active", tab === "desk");
    $("#tab-desk").hidden = tab !== "desk";
    $("#tab-room").classList.toggle("is-active", tab === "room");
    $("#tab-room").hidden = tab !== "room";
    schedulePoll();
    renderAll();
    refresh({ silent: true });
  }

  async function sendDesk(event) {
    event.preventDefault();
    const input = $("#desk-input");
    const text = input.value.trim();
    if (!text || state.sending) return;
    const button = $("#desk-form button[type=submit]");
    state.sending = true;
    button.disabled = true;
    try {
      await api("/api/muse-chat/send", {
        method: "POST",
        body: { message: text, target: state.deskTarget },
      });
      input.value = "";
      await refresh({ silent: true });
    } catch (error) {
      if (!(error instanceof SessionExpired)) toast("보내지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      state.sending = false;
      button.disabled = false;
    }
  }

  async function sendRoom(event) {
    event.preventDefault();
    const input = $("#room-input");
    const text = input.value.trim();
    if (!text || state.sending) return;
    const button = $("#room-form button[type=submit]");
    state.sending = true;
    button.disabled = true;
    try {
      const body =
        state.mode === "meeting"
          ? { message: text, meeting_turns: state.turns, topic: text.split("\n")[0].slice(0, 80) }
          : { message: text, target: state.roomTarget };
      await api("/api/muse-chat/send", { method: "POST", body });
      input.value = "";
      if (state.mode === "meeting") toast(`${state.turns}턴 자동 회의를 시작했어요`);
      await refresh({ silent: true });
      const list = $("#room-list");
      list.scrollTop = list.scrollHeight;
    } catch (error) {
      if (!(error instanceof SessionExpired)) toast("보내지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      state.sending = false;
      button.disabled = false;
    }
  }

  function updateUndoButton() {
    $("#undo-button").hidden = state.hidden.size === 0;
    $("#clear-button").disabled = state.items.length === 0;
  }

  /* ------------------------------------------------------------ 이벤트 */
  document.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => switchTab(button.dataset.tab));
  });

  $("#desk-target").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-target]");
    if (!button) return;
    state.deskTarget = button.dataset.target;
    sessionStorage.setItem(KEY_DESK_TARGET, state.deskTarget);
    applyControls();
  });

  $("#room-target").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-target]");
    if (!button) return;
    state.roomTarget = button.dataset.target;
    sessionStorage.setItem(KEY_ROOM_TARGET, state.roomTarget);
    applyControls();
  });

  $("#mode-toggle").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mode]");
    if (!button) return;
    state.mode = button.dataset.mode;
    sessionStorage.setItem(KEY_MODE, state.mode);
    applyControls();
  });

  $("#turns-pills").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-turns]");
    if (!button) return;
    state.turns = Number(button.dataset.turns);
    sessionStorage.setItem(KEY_TURNS, String(state.turns));
    applyControls();
  });

  $("#desk-form").addEventListener("submit", sendDesk);
  $("#room-form").addEventListener("submit", sendRoom);

  $("#clear-button").addEventListener("click", () => {
    state.items.forEach((item) => state.hidden.add(item.id));
    saveHidden();
    renderRoom();
    updateUndoButton();
    toast("화면에서만 정리했어요 · 기록은 그대로예요", 2600);
  });

  $("#undo-button").addEventListener("click", () => {
    state.hidden.clear();
    saveHidden();
    renderRoom();
    updateUndoButton();
  });

  $("#logout-button").addEventListener("click", () => signOut());

  $("#token-submit").addEventListener("click", () => {
    const value = $("#token-input").value.trim();
    if (value) loginWithCredential(value);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !state.session) return;
    refresh({ silent: true });
    ackVisible();
  });

  window.addEventListener("focus", () => {
    if (state.session) ackVisible();
  });

  /* ------------------------------------------------------------ 시작 */
  if (state.session) {
    boot();
  } else {
    showLogin();
    initGoogle();
  }
})();
