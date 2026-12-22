/* 따부스 오락실 — 진행(큰 화면) · 개인전 */
(function () {
  const { $, h } = U;
  const MAX_PLAYERS = 40;      // 30명 + 여유
  const KEY = 'dba-host-v2';
  const PRACTICE = 'practice'; // 연습 게임(풍선 터뜨리기, 점수 미반영)

  // ---------- 저장되는 상태 ----------
  let D = U.store.get(KEY, null);
  if (!D || !D.room) D = newData();
  function newData() {
    return {
      room: U.roomCode(), players: [], who: {}, allowNew: true, history: [], playN: 0,
      sel: PRACTICE, planned: GAMES.length, gamesN: GAMES.length, boardsShown: [], pendingBoard: 0,
    };
  }
  const save = () => U.store.set(KEY, D);

  // ---------- 실행 중 상태 ----------
  let phase = 'lobby';
  let game = null;      // {id, seed, playId, practice}
  let results = {};     // playerId -> {score, disp}
  let prog = {};        // playerId -> v
  let vt = {};          // 가상 참가자 진행
  let hb = {};          // cid -> 마지막 신호 시각
  let notice = {};      // cid -> 안내 문구
  let ask = {};         // cid -> 이미 접속 중인 아이디 확인 요청
  let playT0 = 0, playTimer = null, simTimer = null, endSoon = null;
  let lastResult = null;
  let boardMode = null; // {mid: n} 또는 {mid: 0}

  const qs = new URLSearchParams(location.search);
  const passNet = qs.get('net') ? '&net=' + qs.get('net') : '';
  const passMqtt = qs.get('mqtt') ? '&mqtt=' + encodeURIComponent(qs.get('mqtt')) : '';
  const base = location.href.replace(/[^/]*(\?.*)?(#.*)?$/, '');
  const joinUrl = () => `${base}play.html?r=${D.room}${passNet}${passMqtt}`;

  let netInfo = { up: 0, total: 0, label: '' };
  let net = null; // 아래 함수들이 모두 준비된 뒤에 연결 시작

  // ---------- 계산 ----------
  const byId = id => D.players.find(p => p.id === id);
  const byName = name => D.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  const now = () => Date.now();
  const online = cid => hb[cid] && now() - hb[cid] < 15000;
  const cidsOf = pid => Object.keys(D.who).filter(c => D.who[c] === pid);
  const isOn = p => p.virtual || cidsOf(p.id).some(online);
  const onlineCount = () => Object.keys(hb).filter(online).length;
  const order = () => [PRACTICE].concat(GAMES.map(g => g.id)); // 진행 순서 (OX 퀴즈가 마지막)
  const playedIds = () => D.history.map(x => x.gameId);
  const checkpoints = () => {
    const n = Math.max(1, D.planned | 0);
    if (n < 3) return [];
    return [...new Set([Math.round(n / 3), Math.round(n * 2 / 3)])].filter(x => x > 0 && x < n);
  };
  function rankOf(sorted, i, f) {
    let r = i; while (r > 0 && f(sorted[r - 1]) === f(sorted[i])) r--; return r + 1;
  }
  const sortedPlayers = () => D.players.slice().sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));

  function publish() {
    const st = {
      phase,
      allowNew: D.allowNew,
      players: D.players.map(p => ({ id: p.id, name: p.name, pts: p.pts })),
      who: D.who,
    };
    if ((phase === 'intro' || phase === 'play') && game) st.game = game;
    if (phase === 'play') st.got = Object.keys(results);
    if (lastResult && (phase === 'result' || phase === 'select')) st.lastResult = lastResult;
    if (phase === 'board') st.board = { mid: boardMode ? boardMode.mid : 0, played: D.history.length, planned: D.planned };
    if (Object.keys(notice).length) st.notice = notice;
    if (Object.keys(ask).length) st.ask = ask;
    if (net) net.setState(st);
  }
  setInterval(() => net && net.resend(), 4000);

  function say(cid, msg) {
    notice[cid] = { m: msg, k: U.id(4) }; publish();
    setTimeout(() => { delete notice[cid]; }, 4000);
  }

  // ---------- 폰 메시지 ----------
  function onMsg(m) {
    const cid = m.cid; if (!cid) return;
    const was = online(cid);
    hb[cid] = now();
    if (m.t === 'hello' || m.t === 'hb') { if (!was) { drawStatus(); if (phase === 'lobby') drawLobbyList(); } return; }
    if (m.t === 'join') return onJoin(cid, m);
    if (m.t === 'leave') { delete D.who[cid]; save(); publish(); refreshLight(); return; }
    const pid = D.who[cid];
    if (!pid || !game || m.playId !== game.playId || phase !== 'play') return;
    if (m.t === 'prog') { prog[pid] = m.v; scheduleLive(); }
    if (m.t === 'done') {
      if (!results[pid]) results[pid] = { score: +m.score || 0, disp: String(m.disp || '').slice(0, 20) };
      if (prog[pid] == null) prog[pid] = 0;
      publish(); scheduleLive(); checkEnd();
    }
  }

  function onJoin(cid, m) {
    const name = String(m.name || '').trim().replace(/\s+/g, ' ').slice(0, 12);
    if (!name) return say(cid, '아이디를 입력해 주세요');
    delete ask[cid];
    let p = byName(name);
    if (p) {
      if (p.virtual) return say(cid, '사용할 수 없는 아이디예요. 다른 아이디를 입력해 주세요');
      if (D.who[cid] === p.id) { publish(); return; }
      const others = cidsOf(p.id).filter(c => c !== cid);
      // 같은 아이디가 다른 폰에서 접속 중이면 본인 확인
      if (others.some(online) && !m.force) { ask[cid] = p.name; publish(); setTimeout(() => { delete ask[cid]; }, 30000); return; }
      others.forEach(c => delete D.who[c]); // 아이디는 폰 한 대에서만
      D.who[cid] = p.id;
      if (D.history.length || p.pts) say(cid, `다시 오셨네요! ${p.name} 님의 점수 ${p.pts}점이 그대로 있어요`);
    } else {
      if (!D.allowNew) return say(cid, '지금은 새 참가를 받지 않아요. 진행자에게 말씀해 주세요');
      if (D.players.length >= MAX_PLAYERS) return say(cid, `참가 인원이 가득 찼어요 (최대 ${MAX_PLAYERS}명)`);
      p = { id: U.id(6), name, pts: 0 };
      D.players.push(p);
      D.who[cid] = p.id;
      U.sfx.pop();
    }
    save(); publish(); refreshLight();
  }

  // ---------- 화면 ----------
  const stage = $('#stage');
  const foot = $('#foot');

  function go(p) { phase = p; publish(); redraw(); }

  function redraw() {
    $('#code').textContent = D.room;
    drawStatus();
    stage.className = 'stage ph-' + phase;
    stage.innerHTML = '';
    foot.innerHTML = '';
    ({ lobby: drawLobby, select: drawSelect, intro: drawIntro, play: drawPlay, result: drawResult, board: drawBoard, final: drawFinal })[phase]();
    const lb = $('#lobbybtn'); if (lb) lb.classList.toggle('hidden', phase === 'lobby' || phase === 'play');
  }
  // 참가 대기 화면(QR·참가자 목록)으로 돌아가기 — 늦게 온 사람을 기다릴 때
  function toLobby() {
    if (phase === 'play') return U.toast('게임이 끝난 뒤에 돌아갈 수 있어요');
    if (phase === 'result') { D.sel = nextUnplayed(); save(); }
    game = null;
    go('lobby');
  }
  // 참가자 변동 시 화면 전체를 다시 그리지 않고 필요한 부분만
  function refreshLight() {
    if (phase === 'lobby') drawLobbyList();
    else if (phase === 'play') scheduleLive();
    else if (phase === 'intro') { const r = $('.intro .ready'); if (r) r.textContent = readyText(); }
  }

  function drawStatus() {
    const n = onlineCount();
    const s = $('#status');
    const ok = netInfo.up > 0;
    s.className = 'status ' + (ok ? 'on' : 'off');
    s.textContent = `● 접속 ${n}대 · ${netInfo.label || '연결'} ${ok ? netInfo.up + '/' + netInfo.total : '연결 중…'}`;
  }
  setInterval(() => { drawStatus(); if (phase === 'lobby') drawLobbyList(); }, 3000);

  function btn(label, cls, fn, key) {
    return h('button', { class: 'btn ' + cls, onclick: fn }, label, key ? h('kbd', null, key) : null);
  }

  // 참가 접수
  function drawLobby() {
    const qr = h('div', { class: 'qr', html: U.qrSvg(joinUrl(), 8) });
    stage.append(h('div', { class: 'lobby' },
      h('div', { class: 'join-card card' },
        h('div', { class: 'jc-title' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i')), '폰 카메라로 QR을 찍어 참가하세요'),
        qr,
        h('div', { class: 'jc-code' }, h('small', null, '방 코드'), h('b', null, D.room)),
        h('div', { class: 'jc-url' }, joinUrl().replace(/^https?:\/\//, '').replace(/[?&]net=local/, ''))),
      h('div', { class: 'lobby-teams' },
        h('h2', null, '참가자 ', h('span', { id: 'pcount', class: 'chip pink' }, D.players.length + '명'),
          h('button', { class: 'chip ' + (D.allowNew ? '' : 'pink') + ' allow-chip', onclick: () => { D.allowNew = !D.allowNew; save(); publish(); redraw(); } },
            D.allowNew ? '● 새 참가 받는 중' : '⏸ 새 참가 닫힘 · 눌러서 열기')),
        h('div', { id: 'plist' }),
        h('p', { class: 'tip' }, 'QR을 찍고 본인 아이디(닉네임)를 입력하면 참가 완료! 폰이 꺼져도 같은 아이디로 다시 들어오면 점수가 그대로예요.'))));
    foot.append(btn('설정', 'ghost', openSettings, 'S'),
      btn('🎈 연습 게임', 'yellow', () => { D.sel = PRACTICE; save(); go('select'); next(); }),
      btn(D.history.length ? '게임 계속하기' : '게임 고르러 가기', 'pink', next, 'Space'));
    drawLobbyList();
  }
  // 참가자 칩은 새로 들어온 사람만 추가하고, 기존 칩은 접속 표시만 바꿈 (깜빡임 방지)
  function drawLobbyList() {
    const box = $('#plist'); if (!box) return;
    const c = $('#pcount'); if (c) c.textContent = D.players.length + '명';
    if (!D.players.length) { box.className = ''; box.innerHTML = ''; box.append(h('p', { class: 'empty' }, '첫 번째 참가자를 기다리고 있어요 🙌')); return; }
    if (!box.classList.contains('player-grid')) box.innerHTML = '';
    box.className = 'player-grid' + (D.players.length > 20 ? ' dense' : '');
    const have = {};
    U.$$('.player-chip', box).forEach(el => { have[el.dataset.id] = el; });
    D.players.forEach((p, i) => {
      let el = have[p.id];
      if (!el) {
        el = h('div', { class: 'player-chip c' + (i % 3), 'data-id': p.id }, h('b', null, p.name), p.virtual ? h('em', null, '가상') : null);
        box.append(el);
      } else el.querySelector('b').textContent = p.name;
      el.classList.toggle('off', !isOn(p));
      delete have[p.id];
    });
    Object.values(have).forEach(el => el.remove());
  }

  // 게임 선택 (누적 점수는 '점수 보기'를 눌러야 보임)
  function drawSelect() {
    const played = playedIds();
    const grid = h('div', { class: 'game-grid2' });
    order().forEach((key, i) => {
      const isP = key === PRACTICE;
      const g = isP ? PRACTICE_GAME : GAME(key);
      const done = !isP && played.includes(key);
      grid.append(h('button', {
        class: 'game-card' + (isP ? ' practice' : '') + (key === D.sel ? ' sel' : '') + (done ? ' done' : ''), style: { '--gc': isP ? 'var(--yellow)' : g.color },
        onclick: () => { if (D.sel === key) next(); else { D.sel = key; save(); redraw(); } },
      },
      h('span', { class: 'ord' }, isP ? '연습' : String(i)),
      h('span', { class: 'em' }, g.emoji),
      h('b', null, isP ? '연습 게임' : g.name),
      h('small', null, isP ? '풍선 터뜨리기 · 점수 미반영' : done ? '✓ 진행 완료' : (key === 'ox' ? '마지막 게임' : ' '))));
    });
    const cps = checkpoints();
    stage.append(h('div', { class: 'select' },
      h('div', { class: 'sel-head' },
        h('h2', null, D.sel === PRACTICE ? '연습 게임부터 해 볼까요?' : '어떤 게임을 할까요?'),
        h('span', { class: 'chip' }, `본 게임 ${D.history.length} / ${D.planned} 진행`),
        cps.length ? h('span', { class: 'chip yellow' }, `중간 집계: ${cps.join('번째, ')}번째 게임 후`) : null),
      grid));
    foot.append(btn('← 참가 대기 화면', 'ghost', toLobby, 'L'), btn('설정', 'ghost', openSettings, 'S'), btn('참가 QR', 'ghost', openQR, 'Q'),
      btn('📊 점수 보기', 'mint', () => openBoard(0), 'B'),
      btn('최종 순위 발표', 'yellow', startFinal), btn('게임 소개', 'pink', next, 'Space'));
  }

  // 게임 소개
  function readyText() {
    const n = D.players.filter(isOn).length;
    return `참가자 ${n}명 준비 · 진행자가 시작하면 3·2·1!`;
  }
  function drawIntro() {
    const g = GAME(game.id);
    stage.append(h('div', { class: 'intro' + (g.example ? ' has-ex' : ''), style: { '--gc': game.practice ? 'var(--yellow)' : g.color } },
      game.practice ? h('div', { class: 'practice-badge' }, '🎈 연습 게임 · 점수에 반영되지 않아요') : null,
      h('div', { class: 'em' }, g.emoji),
      h('h1', null, g.name),
      h('ol', null, g.rules.map(r => h('li', null, r))),
      g.example ? g.example() : null,
      h('p', { class: 'ready' }, readyText())));
    foot.append(btn('뒤로', 'ghost', back, 'Esc'), btn('시작!', 'pink', next, 'Space'));
  }

  // 진행 중 — 남은 시간은 표시하지 않음(10초를 멈춰라 힌트 방지)
  function drawPlay() {
    const g = GAME(game.id);
    stage.append(h('div', { class: 'play' },
      h('div', { class: 'play-head' }, h('span', { class: 'em' }, g.emoji), h('b', null, g.name),
        game.practice ? h('span', { class: 'chip yellow' }, '연습') : null,
        h('span', { id: 'pdone', class: 'pdone' }, '')),
      h('div', { id: 'live', class: 'live' })));
    foot.append(btn('지금 종료', 'ghost', next, 'Space'));
    drawLive();
  }

  function liveOf(p) {
    if (p.virtual) { const s = vt[p.id] || {}; return { v: s.v || 0, done: !!s.done, act: true }; }
    const r = results[p.id];
    return { v: prog[p.id] || 0, done: !!r, act: !!r || prog[p.id] != null || isOn(p) };
  }

  let liveTimer = null, liveLast = 0;
  function scheduleLive() {
    if (liveTimer) return;
    const wait = Math.max(0, 250 - (now() - liveLast));
    liveTimer = setTimeout(() => { liveTimer = null; liveLast = now(); drawLive(); }, wait);
  }
  function drawLive() {
    const box = $('#live'); if (!box || !game) return;
    const g = GAME(game.id);
    const rows = D.players.map(p => ({ p, L: liveOf(p) })).filter(r => r.L.act);
    const nDone = rows.filter(r => r.L.done).length;
    const pd = $('#pdone'); if (pd) pd.textContent = `제출 ${nDone} / ${rows.length}명`;
    if (!rows.length) { box.innerHTML = '<p class="empty">참가한 폰이 없어요</p>'; return; }
    if (g.live !== 'hidden') rows.sort((a, b) => b.L.v - a.L.v);
    const max = g.live === 'steps' ? g.steps : Math.max(10, ...rows.map(r => r.L.v));
    const n = rows.length;
    box.className = 'live' + (g.live === 'hidden' ? ' hidden-mode' : '') + (n > 12 ? ' cols2' : '') + (n > 8 ? ' dense' : '') + (n > 24 ? ' xdense' : '');
    box.innerHTML = '';
    if (g.live === 'hidden') box.append(h('p', { class: 'live-note' }, '🤫 결과는 끝나고 공개!'));
    const wrap = h('div', { class: 'live-rows' });
    if (n > 12) wrap.style.gridTemplateRows = `repeat(${Math.ceil(n / 2)}, auto)`;
    rows.forEach(r => {
      const pct = g.live === 'hidden' ? (r.L.done ? 100 : 0) : U.clamp(r.L.v / max * 100, 0, 100);
      const val = g.live === 'hidden' ? (r.L.done ? '제출 ✓' : '진행 중…') :
        g.live === 'steps' ? `${r.L.v} / ${g.steps}` : `${r.L.v}${g.unit || ''}`;
      wrap.append(h('div', { class: 'lv-row c' + (D.players.indexOf(r.p) % 3) + (r.L.done ? ' done' : '') },
        h('span', { class: 'nm' }, r.p.name),
        h('span', { class: 'track' }, h('i', { style: { width: Math.max(2, pct) + '%' } })),
        h('span', { class: 'val' }, val)));
    });
    box.append(wrap);
  }

  // 결과
  function drawResult() {
    const r = lastResult; const g = GAME(r.gameId);
    const rows = r.rows;
    const podium = [2, 1, 3].map(k => {
      const xs = rows.filter(x => x.rank === k);
      return xs.length ? { name: xs.map(x => x.name).join(', '), disp: xs.map(x => x.disp).filter((v, i, a) => a.indexOf(v) === i).join(' / '), pts: xs[0].pts } : null;
    });
    const rest = rows.filter(x => x.rank > 3);
    const absent = rows.filter(x => !x.rank);
    stage.append(h('div', { class: 'result' },
      h('h2', null, r.practice ? '🎈 연습 게임 결과' : g.emoji + ' ' + g.name + ' 결과',
        r.practice ? h('span', { class: 'chip yellow' }, '점수 미반영') : null),
      h('div', { class: 'podium' }, podium.map((x, i) => h('div', { class: 'pd p' + [2, 1, 3][i] + (x ? '' : ' empty') },
        h('div', { class: 'pd-name' }, x ? x.name : ''), h('div', { class: 'pd-disp' }, x ? x.disp : ''),
        h('div', { class: 'pd-block' }, h('b', null, [2, 1, 3][i]), x && !r.practice ? h('small', null, '+' + x.pts + '점') : null)))),
      h('div', { class: 'res-list' + (rest.length > 12 ? ' dense' : '') }, rest.map(x => h('div', { class: 'rl' },
        h('span', null, x.rank + '등'), h('b', null, x.name), h('span', null, x.disp || '-'), r.practice ? null : h('em', null, '+' + x.pts)))),
      absent.length ? h('p', { class: 'absent' }, '불참: ' + absent.map(x => x.name).join(', ')) : null));
    if (!r.practice) foot.append(btn('결과 취소', 'ghost', undoLast));
    foot.append(btn(r.practice ? '본 게임 고르러 가기' : D.pendingBoard ? '📊 중간 점수 집계 보기' : '다음 게임', D.pendingBoard && !r.practice ? 'yellow' : 'pink', next, 'Space'));
    if (rows.some(x => x.rank === 1)) { setTimeout(() => U.confetti(2500), 300); U.sfx.fanfare(); }
  }

  // 점수 집계 (중간 집계 · 점수 보기)
  function openBoard(mid) {
    if (!D.players.length) return U.toast('참가자가 없어요');
    boardMode = { mid: mid || 0 };
    go('board');
  }
  function drawBoard() {
    const sorted = sortedPlayers();
    const N = sorted.length;
    const mid = boardMode && boardMode.mid;
    const title = mid ? `📊 중간 점수 집계` : '📊 현재 점수';
    const sub = `본 게임 ${D.history.length} / ${D.planned} 진행`;
    const cols = N > 20 ? 3 : N > 10 ? 2 : 1;
    const list = h('div', { class: 'board-list cols' + cols, style: { gridTemplateRows: `repeat(${Math.ceil(N / cols)}, auto)` } });
    const max = Math.max(1, ...sorted.map(p => p.pts));
    sorted.forEach((p, i) => {
      const rk = rankOf(sorted, i, x => x.pts);
      list.append(h('div', { class: 'bd-row' + (rk <= 3 ? ' top top' + rk : ''), style: { animationDelay: (Math.min(i, 30) * 0.025) + 's' } },
        h('span', { class: 'rk' }, rk === 1 ? '🥇' : rk === 2 ? '🥈' : rk === 3 ? '🥉' : rk + '위'),
        h('span', { class: 'nm' }, p.name),
        h('span', { class: 'bar' }, h('i', { style: { width: (p.pts / max * 100) + '%' } })),
        h('b', null, p.pts + '점')));
    });
    stage.append(h('div', { class: 'board' }, h('div', { class: 'board-head' }, h('h1', null, title), h('span', { class: 'chip' }, sub)), list));
    foot.append(btn('게임 계속하기', 'pink', next, 'Space'));
    if (mid) U.sfx.fanfare();
  }

  // 최종 발표: 뒤에서 1등 → 4위 이하 한 번에 → 3등 → 2등 → 1등
  let finalStep = 0;
  function finalSteps() {
    const sorted = sortedPlayers();
    const ranks = sorted.map((p, i) => rankOf(sorted, i, x => x.pts));
    const last = Math.max(...ranks);
    const steps = [];
    if (last > 3) steps.push({ label: '뒤에서 1등 공개', test: r => r === last, sfx: 'drum' });
    if (ranks.some(r => r > 3 && r !== last)) steps.push({ label: '1~3위 빼고 모두 공개', test: r => r > 3, sfx: 'drum' });
    [[3, '🥉 3등 공개'], [2, '🥈 2등 공개'], [1, '🥇 1등 공개']].forEach(([k, label]) => {
      if (ranks.includes(k)) steps.push({ label, test: r => r === k, sfx: k === 1 ? 'win' : 'medal' });
    });
    return { sorted, ranks, steps };
  }
  function startFinal() {
    if (!D.players.length) return U.toast('참가자가 없어요');
    finalStep = 0; go('final');
  }
  function drawFinal() {
    const { sorted, ranks, steps } = finalSteps();
    const N = sorted.length;
    const shownTest = r => steps.slice(0, finalStep).some(st => st.test(r));
    const cols = N > 20 ? 3 : N > 10 ? 2 : 1;
    const list = h('div', { class: 'final-list cols' + cols + (N > 8 ? ' dense' : ''), style: { gridTemplateRows: `repeat(${Math.ceil(N / cols)}, auto)` } });
    sorted.forEach((p, i) => {
      const rk = ranks[i];
      const shown = shownTest(rk);
      const medal = rk <= 3 ? ' m' + rk : '';
      list.append(h('div', { class: 'fl' + medal + (shown ? ' shown' : '') + (rk === 1 && shown ? ' win' : '') },
        h('span', { class: 'rk' }, shown && rk <= 3 ? ['🥇', '🥈', '🥉'][rk - 1] + ' ' + rk + '위' : rk + '위'),
        h('b', null, shown ? p.name : '? ? ?'), h('em', null, shown ? p.pts + '점' : '')));
    });
    const doneAll = finalStep >= steps.length;
    const winners = sorted.filter((p, i) => ranks[i] === 1).map(p => p.name).join(', ');
    stage.append(h('div', { class: 'final' }, h('h1', null, doneAll ? '🏆 우승 ' + winners + '!' : '최종 순위 발표'), list));
    const label = doneAll ? '끝!' : steps[finalStep].label;
    foot.append(btn('게임 화면으로', 'ghost', back, 'Esc'), btn(label, doneAll ? 'ghost' : 'pink', next, 'Space'));
  }

  // ---------- 진행 흐름 ----------
  function nextUnplayed() {
    const played = playedIds();
    return GAMES.map(g => g.id).find(id => !played.includes(id)) || GAMES[GAMES.length - 1].id;
  }
  function next() {
    U.audioUnlock();
    if (phase === 'lobby') {
      // 결과 화면에서 참가 대기로 왔다가 돌아오면, 밀린 중간 점수 집계부터
      if (D.pendingBoard) { const m = D.pendingBoard; D.boardsShown.push(m); D.pendingBoard = 0; save(); return openBoard(m); }
      return go('select');
    }
    if (phase === 'select') {
      const isP = D.sel === PRACTICE;
      game = { id: isP ? PRACTICE_GAME.id : D.sel, seed: (Math.random() * 2 ** 31) | 0, playId: ++D.playN, practice: isP };
      save();
      return go('intro');
    }
    if (phase === 'intro') return startPlay();
    if (phase === 'play') return endPlay();
    if (phase === 'result') {
      const wasPractice = lastResult && lastResult.practice;
      game = null;
      D.sel = nextUnplayed();
      if (!wasPractice && D.pendingBoard) { const m = D.pendingBoard; D.boardsShown.push(m); D.pendingBoard = 0; save(); return openBoard(m); }
      save();
      return go('select');
    }
    if (phase === 'board') return go('select');
    if (phase === 'final') {
      const { steps } = finalSteps();
      if (finalStep >= steps.length) return;
      const st = steps[finalStep++];
      redraw();
      if (st.sfx === 'win') { U.confetti(6000); U.sfx.fanfare(); setTimeout(U.sfx.fanfare, 900); }
      else if (st.sfx === 'medal') { U.confetti(1500); U.sfx.fanfare(); }
      else U.sfx.drum();
    }
  }
  function back() {
    if (phase === 'intro') { game = null; return go('select'); }
    if (phase === 'final' || phase === 'board') return go('select');
    if (phase === 'select') return go('lobby');
  }

  function startPlay() {
    results = {}; prog = {}; vt = {};
    playT0 = now();
    go('play');
    const g = GAME(game.id);
    const ov = h('div', { class: 'count-ov' }, h('b', null, '3'));
    document.body.append(ov);
    ['3', '2', '1'].forEach((n, i) => setTimeout(() => { ov.firstChild.textContent = n; U.sfx.tick(); }, i * 800));
    setTimeout(() => { ov.firstChild.textContent = 'GO!'; U.sfx.go(); }, 2400);
    setTimeout(() => ov.remove(), 3000);
    const limit = g.sec * 1000 + 2400 + 6000;
    clearInterval(playTimer);
    playTimer = setInterval(() => { if (now() - playT0 > limit) endPlay(); }, 500);
    startSim(g);
  }

  function checkEnd() {
    if (phase !== 'play') return;
    const rows = D.players.map(liveOf).filter(L => L.act);
    if (endSoon || !rows.length || !rows.every(L => L.done)) return;
    const pid = game.playId;
    endSoon = setTimeout(() => { endSoon = null; if (phase === 'play' && game && game.playId === pid) endPlay(); }, 1200);
  }

  function endPlay() {
    if (phase !== 'play') return;
    clearTimeout(endSoon); endSoon = null;
    clearInterval(playTimer); clearInterval(simTimer);
    const g = GAME(game.id);
    const N = D.players.length;
    const rows = D.players.map(p => {
      const r = p.virtual ? (vt[p.id] && vt[p.id].done ? vt[p.id] : null) : results[p.id];
      return r ? { pid: p.id, name: p.name, score: r.score, disp: r.disp } : { pid: p.id, name: p.name, score: null, disp: '', rank: 0, pts: 0 };
    });
    const ok = rows.filter(r => r.score != null).sort((a, b) => b.score - a.score);
    ok.forEach((r, i) => {
      r.rank = (i > 0 && Math.abs(ok[i - 1].score - r.score) < 1e-9) ? ok[i - 1].rank : i + 1;
      r.pts = game.practice ? 0 : N - r.rank + 1;
    });
    const all = ok.concat(rows.filter(r => r.score == null));
    lastResult = { gameId: g.id, practice: !!game.practice, rows: all.map(({ score, ...rest }) => rest) };
    if (!game.practice) {
      all.forEach(r => { const p = byId(r.pid); if (p) p.pts += r.pts; });
      D.history.push(lastResult);
      const n = D.history.length;
      if (checkpoints().includes(n) && !D.boardsShown.includes(n)) D.pendingBoard = n;
    }
    save();
    go('result');
  }

  function undoLast() {
    const r = D.history.pop();
    if (!r) return;
    r.rows.forEach(x => { const p = byId(x.pid); if (p) p.pts -= x.pts; });
    const n = D.history.length + 1;
    if (D.pendingBoard === n) D.pendingBoard = 0;
    D.boardsShown = D.boardsShown.filter(x => x !== n);
    lastResult = D.history[D.history.length - 1] || null;
    D.sel = r.gameId;
    save(); U.toast('직전 게임 결과를 취소했어요'); game = null; go('select');
  }

  // 리허설용 가상 참가자
  function startSim(g) {
    const vps = D.players.filter(p => p.virtual);
    if (!vps.length) return;
    const dur = { balloon: 15, tap: 10, stop10: 10, reaction: 18, math: 20, stroop: 20, mole: 20, numbers: 20, ox: 45, pairs: 30, typo: 20, area: 20, timing: 25 }[g.id] * 1000;
    vps.forEach(p => {
      const sp = 0.7 + Math.random() * 0.6;
      vt[p.id] = { v: 0, done: false, end: 2400 + dur * (g.id === 'numbers' || g.id === 'stop10' || g.id === 'pairs' ? sp : 1), sp };
    });
    clearInterval(simTimer);
    simTimer = setInterval(() => {
      const el = now() - playT0 - 2400;
      vps.forEach(p => {
        const s = vt[p.id]; if (!s || s.done) return;
        const f = U.clamp(el / (s.end - 2400), 0, 1);
        if (g.live === 'steps') s.v = Math.floor(f * g.steps);
        else if (g.live === 'count') s.v = Math.floor(f * ({ balloon: 28, tap: 70, math: 12, stroop: 15, mole: 16, typo: 9, area: 11 }[g.id]) * s.sp);
        if (el >= s.end - 2400) {
          s.done = true;
          const R = Math.random;
          const fin = {
            balloon: () => [s.v, s.v + '개'], tap: () => [s.v, s.v + '회'], math: () => [s.v, s.v + '문제'], stroop: () => [s.v, s.v + '개'], mole: () => [s.v, s.v + '점'],
            stop10: () => { const t2 = 10 + (R() - 0.5) * 2.4; return [-Math.round(Math.abs(t2 - 10) * 1000), t2.toFixed(2) + '초']; },
            reaction: () => { const a = Math.round(230 + R() * 200); return [-a, a + 'ms']; },
            numbers: () => { const ms = Math.round(s.end - 2400); return [1600000 - ms, (ms / 1000).toFixed(2) + '초']; },
            typo: () => [s.v, s.v + '개'], area: () => [s.v, s.v + '개'],
            pairs: () => { const ms = Math.round(s.end - 2400); return [1000000 - ms, (ms / 1000).toFixed(2) + '초']; },
            timing: () => { const t = Math.round(220 + R() * 260); return [t, t + '점']; },
            ox: () => { const c = 2 + Math.floor(R() * 5); return [c * 100000 + Math.round(R() * 3000), c + '/6']; },
          }[g.id]();
          s.score = fin[0]; s.disp = fin[1];
        }
      });
      scheduleLive(); checkEnd();
    }, 300);
  }

  // ---------- 설정 ----------
  function modal(title, body, onClose) {
    const bg = h('div', { class: 'modal-bg', onclick: e => { if (e.target === bg) close(); } });
    const close = () => { bg.remove(); onClose && onClose(); };
    bg.append(h('div', { class: 'modal' }, h('div', { class: 'modal-head' }, h('h3', null, title), h('button', { class: 'x', onclick: close }, '✕')), body));
    document.body.append(bg);
    return close;
  }

  function openQR() {
    modal('참가 QR', h('div', { class: 'qr-big' }, h('div', { html: U.qrSvg(joinUrl(), 10) }), h('b', null, D.room), h('small', null, joinUrl())));
  }

  function addVirtual(k) {
    for (let i = 0; i < k && D.players.length < MAX_PLAYERS; i++) {
      const n = D.players.filter(p => p.virtual).length + 1;
      D.players.push({ id: U.id(6), name: '가상' + n, pts: 0, virtual: true });
    }
    save(); publish();
  }

  function openSettings() {
    const body = h('div', { class: 'settings' });
    const draw = () => {
      body.innerHTML = '';
      const cps = checkpoints();
      body.append(
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: D.allowNew, onchange: e => { D.allowNew = e.target.checked; save(); publish(); } }), ' 새 참가자 받기 (다 모이면 꺼 두세요)'),
        h('div', { class: 'row gap' }, '본 게임 수',
          h('input', { class: 'field sm num', type: 'number', min: 1, max: 30, value: D.planned, onchange: e => { const v = parseInt(e.target.value, 10); if (v > 0) { D.planned = v; save(); draw(); } } }),
          h('span', { class: 'tip' }, cps.length ? `→ ${cps.join('번째, ')}번째 게임이 끝나면 중간 점수 집계` : '→ 3게임 이상이면 중간 집계가 생겨요')),
        h('h4', null, `참가자 관리 (${D.players.length}/${MAX_PLAYERS}명)`),
        h('div', { class: 'tm-list' }, D.players.map(p => h('div', { class: 'tm' },
          h('input', { class: 'field sm', value: p.name, maxlength: 12, onchange: e => { const v = e.target.value.trim(); if (v && !byName(v)) { p.name = v; save(); publish(); } else if (v !== p.name) { U.toast('이미 있는 아이디예요'); e.target.value = p.name; } } }),
          h('span', { class: 'mem' + (isOn(p) ? ' on' : '') }, p.virtual ? '가상' : isOn(p) ? '접속' : '오프'),
          h('button', { class: 'btn sm ghost', onclick: () => { p.pts -= 1; save(); publish(); draw(); } }, '−1'),
          h('b', { class: 'pts' }, p.pts),
          h('button', { class: 'btn sm ghost', onclick: () => { p.pts += 1; save(); publish(); draw(); } }, '+1'),
          h('button', { class: 'btn sm ghost', onclick: () => { const v = prompt(`${p.name} 님 점수 보정 (예: 5 또는 -3)`, '5'); const n = parseInt(v, 10); if (!isNaN(n)) { p.pts += n; save(); publish(); draw(); } } }, '±'),
          h('button', { class: 'btn sm ghost del', onclick: () => { if (!confirm(`'${p.name}' 님을 삭제할까요? 점수도 함께 사라져요.`)) return; D.players = D.players.filter(x => x !== p); Object.keys(D.who).forEach(c => { if (D.who[c] === p.id) delete D.who[c]; }); save(); publish(); draw(); } }, '삭제')))),
        h('div', { class: 'row gap' },
          h('button', { class: 'btn sm yellow', onclick: () => { addVirtual(1); draw(); } }, '+ 가상 참가자 1명'),
          h('button', { class: 'btn sm yellow', onclick: () => { addVirtual(10); draw(); } }, '+ 가상 10명 (리허설)'),
          h('button', { class: 'btn sm ghost', onclick: () => { if (!confirm('가상 참가자를 모두 지울까요?')) return; D.players = D.players.filter(p => !p.virtual); save(); publish(); draw(); } }, '가상 참가자 모두 삭제')),
        h('h4', null, '진행 보조'),
        h('div', { class: 'row gap' },
          h('button', { class: 'btn sm ghost', onclick: () => { if (!D.history.length) return U.toast('취소할 결과가 없어요'); if (confirm('직전 게임 결과를 취소할까요?')) { undoLast(); draw(); } } }, '직전 결과 취소'),
          h('button', { class: 'btn sm ghost', onclick: () => { if (!confirm('점수만 모두 0으로 돌릴까요? (참가자는 유지)')) return; D.players.forEach(p => p.pts = 0); D.history = []; D.boardsShown = []; D.pendingBoard = 0; D.sel = PRACTICE; lastResult = null; save(); publish(); draw(); } }, '점수 초기화'),
          h('button', { class: 'btn sm ghost del', onclick: () => { if (!confirm('새 방을 만들까요? 참가자·점수가 모두 지워지고 방 코드가 바뀌어요.')) return; D = newData(); save(); location.reload(); } }, '새 방 만들기')),
        h('p', { class: 'tip' }, '단축키 · Space/Enter/PageDown 다음 · ←→ 게임 고르기 · B 점수 보기 · L 참가 대기 화면 · Q 참가 QR · F 전체 화면 · S 설정 · Esc 뒤로'));
    };
    draw();
    modal('설정', body, redraw);
  }

  // ---------- 키보드 ----------
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (document.querySelector('.modal-bg')) { if (e.key === 'Escape') document.querySelector('.modal-bg').click(); return; }
    const k = e.key;
    if (k === ' ' || k === 'Enter' || k === 'PageDown') { e.preventDefault(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); next(); }
    else if (k === 'Escape' || k === 'PageUp') back();
    else if (k === 'q' || k === 'Q') openQR();
    else if (k === 'l' || k === 'L') { if (phase !== 'lobby') toLobby(); }
    else if (k === 'f' || k === 'F') U.fullscreen();
    else if (k === 's' || k === 'S') openSettings();
    else if ((k === 'b' || k === 'B') && phase === 'select') openBoard(0);
    else if (phase === 'select' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) {
      e.preventDefault();
      const list = order(), n = list.length;
      const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[k];
      D.sel = list[(list.indexOf(D.sel) + d + n) % n]; save(); redraw();
    }
  });

  net = Net.host(D.room, onMsg, st => { netInfo = st; try { drawStatus(); } catch (e) { } });
  $('#fs').onclick = U.fullscreen;
  $('#qrbtn').onclick = openQR;
  $('#lobbybtn').onclick = toLobby;
  if (!order().includes(D.sel)) D.sel = PRACTICE;
  // 게임 수가 바뀐 버전으로 처음 열 때: '본 게임 수'를 기본값으로 두었고 아직 시작 전이면 새 게임 수로 맞춤
  if (D.gamesN !== GAMES.length) {
    if (!D.history.length && (D.planned === (D.gamesN || 8))) D.planned = GAMES.length;
    D.gamesN = GAMES.length; save();
  }
  lastResult = D.history[D.history.length - 1] || null;
  phase = D.players.length ? 'select' : 'lobby';
  publish(); redraw();
})();
