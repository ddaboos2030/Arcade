/* 따부스 오락실 — 참가자(폰) 화면 · 개인전 */
(function () {
  const { $, h } = U;
  const params = new URLSearchParams(location.search);
  let room = (params.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const app = $('#app');
  const netBadge = $('#net');

  if (!room) return askCode();

  const cid = params.get('cid') || U.store.get('dba-cid') || (() => { const c = U.id(10); U.store.set('dba-cid', c); return c; })();
  const playedKey = 'dba-played-' + room + '-' + cid;
  const pendKey = 'dba-pend-' + room + '-' + cid;
  let S = null;           // 최근 방 상태
  let screen = '';        // 현재 화면 이름
  let screenSig = '';     // 같은 화면을 불필요하게 다시 그리지 않기 위한 표시
  let running = null;     // 진행 중인 게임
  let pendingDone = U.store.get(pendKey, null); // 진행 화면이 받을 때까지 다시 보낼 결과 (새로고침해도 유지)
  let lastNoticeKey = '';

  $('#room').textContent = room;
  const net = Net.player(room, onState, st => {
    netBadge.className = 'net ' + (st.up > 0 ? 'on' : 'off');
    netBadge.textContent = st.up > 0 ? '연결됨' : '연결 중…';
  });
  net.cid = cid;
  render('connecting');
  setInterval(() => net.send({ t: 'hb' }), 5000);
  setInterval(() => { if (pendingDone && S && S.phase === 'play' && S.game && S.game.playId === pendingDone.playId) net.send(pendingDone); }, 2000);
  document.addEventListener('pointerdown', U.audioUnlock, { once: true });

  const myPid = () => S && S.who && S.who[cid];
  const me = () => S && S.players && S.players.find(p => p.id === myPid());

  function onState(st) {
    S = st;
    const pl = me();
    if (pendingDone && (st.phase !== 'play' || !st.game || st.game.playId !== pendingDone.playId || (st.got && pl && st.got.includes(pl.id)))) { pendingDone = null; U.store.del(pendKey); }
    if (st.notice && st.notice[cid] && st.notice[cid].k !== lastNoticeKey) { lastNoticeKey = st.notice[cid].k; U.toast(st.notice[cid].m, 3500); joinBusy(false); }

    if (pl) clearTimeout(busyTimer);
    if (!pl) {
      if (running) stopGame();
      if (st.ask && st.ask[cid]) return show('dup', 'dup:' + st.ask[cid]);
      return show('join', 'join');
    }
    if (st.phase === 'play' && st.game) {
      const done = (st.got && st.got.includes(pl.id)) || (pendingDone && pendingDone.playId === st.game.playId);
      const played = U.store.get(playedKey, 0) === st.game.playId;
      if (!running && !done && !played) return startGame(st.game);
      if (running) return;
      return show(done ? 'submitted' : 'missed', (done ? 'sub:' : 'miss:') + st.game.playId);
    }
    if (running) stopGame();
    if (st.phase === 'result') return show('result', 'res:' + (st.lastResult ? st.lastResult.gameId + st.lastResult.rows.length : '') + pl.pts);
    if (st.phase === 'board') return show('board', 'board:' + pl.pts);
    if (st.phase === 'final') return show('final', 'final');
    show('wait', 'wait:' + st.phase + (st.game ? st.game.playId : '') + pl.name + pl.pts);
  }

  // 같은 화면이면 다시 그리지 않음 → 입력 중 글자가 지워지거나 튕기지 않음
  function show(name, sig) {
    if (screen === name && screenSig === sig) return;
    screenSig = sig;
    render(name);
  }

  function header() {
    const pl = me();
    return h('div', { class: 'p-team' },
      h('span', { class: 'chip' }, '내 아이디'), h('b', null, pl.name),
      h('button', { class: 'linkbtn', onclick: () => { if (confirm(`아이디를 바꿀까요?\n지금까지의 점수는 '${pl.name}'에 그대로 남아 있어요.`)) { net.send({ t: 'leave' }); } } }, '아이디 바꾸기'));
  }

  function render(name) {
    if (name === 'join' && screen === 'join' && $('#idinput')) return; // 입력 칸 유지
    screen = name;
    app.className = 'p-app ' + name;
    app.innerHTML = '';
    if (name === 'connecting') {
      app.append(h('div', { class: 'p-center' }, h('div', { class: 'spinner' }), h('p', null, '진행 화면에 연결하는 중이에요'), h('small', null, `방 코드 ${room}`),
        h('a', { class: 'p-guide', href: 'guide.html#trouble', target: '_blank' }, '계속 연결 중이면? 해결 방법 보기')));
      return;
    }
    if (name === 'join') return renderJoin();
    if (name === 'dup') return renderDup();
    const pl = me();
    app.append(header());

    if (name === 'wait') {
      const g = S.game && GAME(S.game.id);
      if (S.phase === 'intro' && g) {
        app.append(h('div', { class: 'p-card intro' },
          S.game.practice ? h('span', { class: 'chip yellow' }, '🎯 연습 게임 · 점수 미반영') : null,
          h('div', { class: 'em' }, g.emoji), h('h2', null, g.name),
          h('ul', null, g.rules.map(r => h('li', null, r))),
          g.example ? g.example() : null,
          h('p', { class: 'p-soft' }, '진행자가 시작하면 3·2·1 후 바로 시작해요!')));
      } else {
        app.append(h('div', { class: 'p-card' },
          h('img', { class: 'p-logo', src: 'img/logo-mark.png', alt: '' }),
          h('h2', null, S.phase === 'lobby' ? '참가 완료!' : '다음 게임을 기다리는 중'),
          h('p', { class: 'p-soft' }, S.phase === 'lobby' ? '큰 화면을 봐 주세요. 곧 시작해요.' : '진행자가 게임을 고르고 있어요.'),
          h('p', { class: 'p-soft' }, `내 점수 ${pl.pts || 0}점`),
          h('p', { class: 'p-tip' }, '💡 폰이 꺼지거나 창이 닫혀도 같은 아이디로 다시 들어오면 점수가 그대로예요.')));
      }
      return;
    }
    if (name === 'submitted') {
      const r = running && running.result || U.store.get('dba-last-' + room);
      app.append(h('div', { class: 'p-card' },
        h('div', { class: 'em' }, '✅'), h('h2', null, '기록 제출 완료'),
        r ? h('div', { class: 'p-big' }, r) : null,
        h('p', { class: 'p-soft' }, '다른 사람이 끝날 때까지 큰 화면을 봐 주세요')));
      return;
    }
    if (name === 'missed') {
      app.append(h('div', { class: 'p-card' },
        h('div', { class: 'em' }, '🙏'), h('h2', null, '이번 게임은 중간에 나갔어요'),
        h('p', { class: 'p-soft' }, '이번 판 기록은 없지만, 지금까지의 점수는 그대로예요.'),
        h('p', { class: 'p-soft' }, '다음 게임부터 다시 참여할 수 있어요!')));
      return;
    }
    if (name === 'result') {
      const lr = S.lastResult;
      const mine = lr && lr.rows.find(x => x.pid === pl.id);
      const practice = lr && lr.practice;
      app.append(h('div', { class: 'p-card' },
        practice ? h('span', { class: 'chip yellow' }, '연습 게임 · 점수 미반영') : null,
        h('div', { class: 'em' }, mine && mine.rank ? (mine.rank === 1 ? '🥇' : mine.rank === 2 ? '🥈' : mine.rank === 3 ? '🥉' : '🎉') : '🙂'),
        h('h2', null, mine && mine.rank ? `이번 게임 ${mine.rank}등` : '이번 게임 불참'),
        mine && mine.disp ? h('div', { class: 'p-big' }, mine.disp) : null,
        practice ? h('p', { class: 'p-soft' }, '연습이었어요! 본 게임에서 실력 발휘해 주세요 💪') :
          h('p', { class: 'p-soft' }, `${mine ? '+' + mine.pts + '점 · ' : ''}내 점수 ${pl.pts || 0}점`)));
      return;
    }
    if (name === 'board') {
      app.append(h('div', { class: 'p-card' }, h('div', { class: 'em' }, '📊'), h('h2', null, '점수 집계 발표 중!'), h('p', { class: 'p-soft' }, '큰 화면에서 내 순위를 확인해 보세요')));
      return;
    }
    if (name === 'final') {
      app.append(h('div', { class: 'p-card' }, h('div', { class: 'em' }, '🏆'), h('h2', null, '최종 순위 발표 중!'), h('p', { class: 'p-soft' }, '큰 화면을 봐 주세요')));
    }
  }

  // 아이디 입력 — 한 번만 그리고, 이후 상태가 바뀌어도 입력 칸은 건드리지 않음
  let busyTimer = null;
  function joinBusy(on) {
    const box = $('.p-join'); if (!box) return;
    box.classList.toggle('busy', !!on);
    clearTimeout(busyTimer);
    if (on) busyTimer = setTimeout(() => { box.classList.remove('busy'); U.toast('응답이 늦어요. 한 번 더 눌러 주세요'); }, 6000);
  }
  function sendJoin(name, force) {
    U.audioUnlock();
    U.store.set('dba-name', name);
    net.send({ t: 'join', name, force: !!force });
    joinBusy(true);
  }
  function renderJoin() {
    const inp = h('input', {
      id: 'idinput', class: 'field', maxlength: 12, placeholder: '아이디 (닉네임, 최대 12자)',
      autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go',
    });
    inp.value = U.store.get('dba-name', '') || '';
    const go = () => {
      const v = inp.value.trim(); if (!v) { inp.focus(); return U.toast('아이디를 입력해 주세요'); }
      inp.blur(); sendJoin(v, false);
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
    const box = h('div', { class: 'p-join' },
      h('img', { class: 'p-logo', src: 'img/logo-full.png', alt: '따뜻한 부동산 스터디' }),
      h('h2', null, '본인 아이디를 입력하세요'),
      h('p', { class: 'p-soft' }, '큰 화면과 순위표에 이 아이디로 표시돼요'),
      h('div', { class: 'p-new' }, inp, h('button', { class: 'btn pink', onclick: go }, '참가')),
      h('p', { class: 'p-tip' }, '💡 중간에 나갔다면 전에 쓰던 아이디를 똑같이 입력하세요. 점수가 그대로 이어져요.'),
      h('a', { class: 'p-guide', href: 'guide.html#player', target: '_blank' }, '참가 방법이 궁금하면? 이용 가이드 보기'));
    app.append(box);
  }

  function renderDup() {
    const name = S.ask[cid];
    app.append(h('div', { class: 'p-card' },
      h('div', { class: 'em' }, '🤔'), h('h2', null, `'${name}' 아이디가 이미 접속 중이에요`),
      h('p', { class: 'p-soft' }, '본인이 다른 폰(또는 다른 창)에서 쓰던 아이디라면 이 폰으로 옮겨 올 수 있어요. 점수는 그대로예요.'),
      h('button', { class: 'btn pink block', onclick: () => sendJoin(name, true) }, '네, 제 아이디예요 (이 폰으로 이어하기)'),
      h('button', { class: 'btn ghost block', onclick: () => { S.ask = null; screenSig = ''; screen = ''; show('join', 'join'); const i = $('#idinput'); if (i) { i.value = ''; i.focus(); } } }, '아니요, 다른 아이디 입력')));
  }

  async function startGame(game) {
    const g = GAME(game.id);
    if (!g) return;
    U.store.set(playedKey, game.playId);
    running = { playId: game.playId, stop: null, result: null, dead: false };
    const my = running;
    screen = 'game'; screenSig = '';
    app.className = 'p-app game';
    app.innerHTML = '';
    const cd = h('div', { class: 'p-count' }, h('small', null, (game.practice ? '🎯 연습 · ' : '') + g.emoji + ' ' + g.name), h('b', null, '3'));
    app.append(cd);
    for (const n of ['3', '2', '1']) {
      if (my.dead) return;
      cd.querySelector('b').textContent = n; U.sfx.tick(); U.vibrate(30);
      await U.sleep(800);
    }
    if (my.dead) return;
    U.sfx.go();
    app.innerHTML = '';
    const stage = h('div', { class: 'g-stage' });
    app.append(stage);
    let finished = false;
    const ctx = {
      rng: U.rng(game.seed),
      report: v => { if (!finished) net.send({ t: 'prog', playId: game.playId, v }); },
      done: (score, text) => {
        if (finished) return; finished = true;
        my.result = text;
        U.store.set('dba-last-' + room, text);
        pendingDone = { t: 'done', playId: game.playId, score, disp: text };
        U.store.set(pendKey, pendingDone);
        net.send(pendingDone);
        setTimeout(() => {
          if (running !== my) return;
          stage.append(h('div', { class: 'g-done' }, h('b', null, '기록 제출!'), h('span', null, text)));
          setTimeout(() => { if (running === my) { running = null; screenSig = ''; if (S) onState(S); } }, 1600);
        }, 600);
      },
    };
    my.stop = g.play(stage, ctx).stop;
    my.guard = setTimeout(() => { if (!finished && my.stop) my.stop(); }, g.sec * 1000 + 500);
  }

  function stopGame() {
    const r = running; running = null; screenSig = '';
    if (!r) return;
    r.dead = true;
    clearTimeout(r.guard);
    try { r.stop && r.stop(); } catch (e) { }
  }

  function askCode() {
    $('#room').textContent = '-';
    app.className = 'p-app join';
    const inp = h('input', { class: 'field code', maxlength: 5, placeholder: '방 코드 5자리', autocapitalize: 'characters', autocomplete: 'off' });
    const go = () => {
      const v = inp.value.trim().toUpperCase(); if (v.length !== 5) return U.toast('방 코드 5자리를 입력해 주세요');
      const q = new URLSearchParams(location.search); q.set('r', v); location.search = q.toString();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    app.append(h('div', { class: 'p-join' },
      h('img', { class: 'p-logo', src: 'img/logo-full.png', alt: '' }),
      h('h2', null, '방 코드를 입력하세요'), h('p', { class: 'p-soft' }, '큰 화면에 보이는 5자리 코드예요'),
      inp, h('button', { class: 'btn pink block', onclick: go }, '참가하기')));
  }
})();
