/* 따부스 오락실 — 미니게임 12종 + 연습 게임(풍선 터뜨리기)
 * 각 게임: play(el, ctx) → { stop() }
 *   ctx.rng      같은 판이면 모든 폰에서 같은 난수
 *   ctx.report(v) 진행 상황(큰 화면 중계용)
 *   ctx.done(score, text) 최종 기록 (score는 클수록 잘한 것)
 */
(function () {
  const { h } = U;

  // 상단 타이머 바
  function topBar(el, title, sec) {
    const fill = h('i');
    const label = h('span', { class: 'g-time' }, sec ? sec.toFixed(1) : '');
    const bar = h('div', { class: 'g-top' }, h('b', null, title), label, h('div', { class: 'g-bar' }, fill));
    el.appendChild(bar);
    return {
      set(left) {
        label.textContent = Math.max(0, left).toFixed(1) + '초';
        fill.style.width = (U.clamp(left / sec, 0, 1) * 100) + '%';
        if (left < 3) fill.style.background = 'var(--pink)';
      },
      text(t) { label.textContent = t; },
    };
  }

  // 정해진 시간 동안 도는 게임 공통 틀
  function timed(el, ctx, title, sec, onEnd) {
    const top = topBar(el, title, sec);
    const t0 = performance.now();
    let ended = false, raf;
    const loop = () => {
      const left = sec - (performance.now() - t0) / 1000;
      top.set(left);
      if (left <= 0) return finish();
      raf = requestAnimationFrame(loop);
    };
    function finish() {
      if (ended) return; ended = true;
      cancelAnimationFrame(raf);
      onEnd();
    }
    raf = requestAnimationFrame(loop);
    return { finish, get ended() { return ended; } };
  }

  // 큰 화면으로 보내는 진행 상황은 너무 자주 보내지 않음
  function throttled(fn, ms = 400) {
    let last = 0, tm = null, val;
    return v => {
      val = v;
      const now = Date.now();
      if (now - last >= ms) { last = now; fn(val); }
      else { clearTimeout(tm); tm = setTimeout(() => { last = Date.now(); fn(val); }, ms); }
    };
  }

  const GAMES = [];

  /* 1. 연타왕 */
  GAMES.push({
    id: 'tap', name: '연타왕', emoji: '👆', color: 'var(--pink)', sec: 10, live: 'count', unit: '회',
    rules: ['10초 동안 버튼을 최대한 많이 누르세요', '두 손가락 번갈아 누르기 허용!'],
    play(el, ctx) {
      let n = 0;
      const rep = throttled(ctx.report);
      const cnt = h('div', { class: 'tap-count' }, '0');
      const btn = h('button', { class: 'tap-btn' }, h('img', { src: 'img/logo-mark.png', alt: '' }), h('span', null, 'TAP!'));
      btn.addEventListener('pointerdown', e => {
        e.preventDefault(); if (g.ended) return;
        n++; cnt.textContent = n; rep(n);
        btn.classList.remove('hit'); void btn.offsetWidth; btn.classList.add('hit');
        if (n % 5 === 0) U.sfx.pop();
      });
      const g = timed(el, ctx, '연타왕', this.sec, () => ctx.done(n, n + '회'));
      el.appendChild(h('div', { class: 'g-body center' }, cnt, btn));
      return { stop: g.finish };
    },
  });

  /* 2. 10초를 멈춰라 */
  GAMES.push({
    id: 'stop10', name: '10초를 멈춰라', emoji: '⏱️', color: 'var(--mint)', sec: 20, live: 'hidden',
    rules: ['시계가 3초 뒤에 사라져요', '마음속으로 세다가 딱 10초에 STOP!', '10.00초에 가까울수록 1등'],
    play(el, ctx) {
      const top = topBar(el, '10초를 멈춰라', 0);
      top.text('');
      const clock = h('div', { class: 'stop-clock' }, '0.00');
      const btn = h('button', { class: 'big-round pink' }, 'STOP');
      const msg = h('div', { class: 'g-hint' }, '3초 뒤에 시계가 사라져요');
      el.appendChild(h('div', { class: 'g-body center' }, clock, msg, btn));
      const t0 = performance.now();
      let done = false, raf;
      const loop = () => {
        const t = (performance.now() - t0) / 1000;
        if (t < 3) clock.textContent = t.toFixed(2);
        else { clock.textContent = '?.??'; clock.classList.add('blur'); msg.textContent = '지금이다 싶을 때 STOP!'; }
        if (t >= 20) return finish();
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      function finish() {
        if (done) return; done = true; cancelAnimationFrame(raf);
        const t = (performance.now() - t0) / 1000;
        clock.classList.remove('blur'); clock.textContent = t.toFixed(2);
        btn.disabled = true;
        const diff = Math.abs(t - 10);
        msg.textContent = diff < 0.1 ? '대박! 거의 정확해요 🎯' : (t < 10 ? `${diff.toFixed(2)}초 빨랐어요` : `${diff.toFixed(2)}초 늦었어요`);
        U.sfx.ok(); ctx.report(1);
        ctx.done(-Math.round(diff * 1000), t.toFixed(2) + '초');
      }
      btn.addEventListener('pointerdown', e => { e.preventDefault(); finish(); });
      return { stop: finish };
    },
  });

  /* 3. 순간포착 (반응속도) */
  GAMES.push({
    id: 'reaction', name: '순간포착', emoji: '⚡', color: 'var(--yellow)', sec: 40, live: 'steps', steps: 5,
    rules: ['화면이 핑크색으로 바뀌는 순간 터치!', '5번의 평균 반응속도로 겨뤄요', '미리 누르면 1초 벌칙'],
    play(el, ctx) {
      const R = 5;
      const delays = Array.from({ length: R }, () => 1200 + ctx.rng() * 2600);
      const top = topBar(el, '순간포착', 0);
      const pad = h('div', { class: 'react-pad wait' }, h('b', null, '기다리세요…'), h('small', null, '1 / ' + R));
      el.appendChild(h('div', { class: 'g-body' }, pad));
      const times = [];
      let round = 0, state = 'wait', tGo = 0, tm, finished = false;
      function next() {
        if (round >= R) return finish();
        state = 'wait';
        pad.className = 'react-pad wait';
        pad.innerHTML = `<b>기다리세요…</b><small>${round + 1} / ${R}</small>`;
        tm = setTimeout(() => {
          state = 'go'; tGo = performance.now();
          pad.className = 'react-pad go';
          pad.innerHTML = '<b>지금 터치!</b>';
          U.vibrate(30);
        }, delays[round]);
      }
      function record(ms, early) {
        times.push(ms); round++; ctx.report(round);
        state = 'show';
        pad.className = 'react-pad show' + (early ? ' early' : '');
        pad.innerHTML = early ? '<b>앗, 너무 빨라요!</b><small>+1000ms 벌칙</small>' : `<b>${Math.round(ms)}ms</b><small>${round} / ${R}</small>`;
        early ? U.sfx.bad() : U.sfx.ok();
        tm = setTimeout(next, 900);
      }
      pad.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (finished) return;
        if (state === 'wait') { clearTimeout(tm); record(1000, true); }
        else if (state === 'go') record(performance.now() - tGo, false);
      });
      function finish() {
        if (finished) return; finished = true; clearTimeout(tm);
        while (times.length < R) times.push(1500);
        const avg = Math.round(times.reduce((a, b) => a + b, 0) / R);
        pad.className = 'react-pad show';
        pad.innerHTML = `<b>평균 ${avg}ms</b><small>수고했어요!</small>`;
        top.text('완료');
        ctx.done(-avg, avg + 'ms');
      }
      next();
      return { stop: finish };
    },
  });

  /* 4. 암산 레이스 */
  GAMES.push({
    id: 'math', name: '암산 레이스', emoji: '🧮', color: 'var(--mint)', sec: 20, live: 'count', unit: '문제',
    rules: ['20초 동안 계산 문제를 최대한 많이 맞히세요', '틀리면 잠깐 멈춰요'],
    play(el, ctx) {
      const r = ctx.rng;
      let n = 0, lock = false;
      const q = h('div', { class: 'math-q' });
      const grid = h('div', { class: 'opt-grid' });
      const score = h('div', { class: 'g-hint' }, '맞힌 문제 0');
      const g = timed(el, ctx, '암산 레이스', this.sec, () => ctx.done(n, n + '문제'));
      el.appendChild(h('div', { class: 'g-body center' }, score, q, grid));
      function make() {
        const k = r.int(0, 3);
        let a, b, ans, s;
        if (k === 0) { a = r.int(12, 89); b = r.int(11, 79); ans = a + b; s = `${a} + ${b}`; }
        else if (k === 1) { a = r.int(40, 99); b = r.int(11, a - 5); ans = a - b; s = `${a} − ${b}`; }
        else if (k === 2) { a = r.int(3, 9); b = r.int(6, 19); ans = a * b; s = `${a} × ${b}`; }
        else { b = r.int(3, 9); ans = r.int(4, 15); a = b * ans; s = `${a} ÷ ${b}`; }
        const opts = new Set([ans]);
        while (opts.size < 4) { const d = r.pick([-10, -2, -1, 1, 2, 10, -3, 3]); const v = ans + d; if (v >= 0) opts.add(v); }
        q.textContent = s + ' = ?';
        grid.innerHTML = '';
        r.shuffle([...opts]).forEach(v => {
          const b2 = h('button', { class: 'opt' }, v);
          b2.addEventListener('pointerdown', e => {
            e.preventDefault(); if (lock || g.ended) return;
            if (v === ans) { n++; score.textContent = '맞힌 문제 ' + n; ctx.report(n); U.sfx.ok(); make(); }
            else { U.sfx.bad(); U.vibrate(80); b2.classList.add('wrong'); lock = true; setTimeout(() => { lock = false; make(); }, 700); }
          });
          grid.appendChild(b2);
        });
      }
      make();
      return { stop: g.finish };
    },
  });

  /* 5. 색깔 함정 */
  const COLORS = [
    { n: '빨강', c: '#E53935' }, { n: '파랑', c: '#1E88E5' },
    { n: '초록', c: '#2E9E5B' }, { n: '노랑', c: '#F2B705' }, { n: '보라', c: '#8E44AD' },
  ];
  GAMES.push({
    id: 'stroop', name: '색깔 함정', emoji: '🎨', color: 'var(--pink)', sec: 20, live: 'count', unit: '개',
    rules: ['글자의 뜻 말고 "글자 색깔"을 고르세요', '"파랑"이 빨간색으로 쓰여 있으면 → 빨강', '틀리면 잠깐 멈춰요'],
    // 게임 설명 화면 하단에 보여줄 예시
    example() {
      const ex = (word, ink, answer, opts) => h('div', { class: 'ex-item' },
        h('div', { class: 'ex-word', style: { color: ink } }, word),
        h('div', { class: 'ex-opts' }, opts.map(o => h('span', { class: 'ex-opt' + (o.n === answer ? ' ans' : '') }, h('i', { style: { background: o.c } }), o.n))),
        h('div', { class: 'ex-ans' }, '정답 → ', h('b', null, answer)));
      const C = n => COLORS.find(c => c.n === n);
      return h('div', { class: 'game-example' },
        h('div', { class: 'ex-title' }, '예시'),
        h('div', { class: 'ex-row' },
          ex('파랑', C('빨강').c, '빨강', [C('파랑'), C('빨강'), C('초록'), C('노랑')]),
          ex('노랑', C('초록').c, '초록', [C('노랑'), C('보라'), C('초록'), C('파랑')])));
    },
    play(el, ctx) {
      const r = ctx.rng;
      let n = 0, lock = false;
      const word = h('div', { class: 'stroop-word' });
      const grid = h('div', { class: 'opt-grid c2' });
      const score = h('div', { class: 'g-hint' }, '글자 "색깔"을 고르세요 · 0개');
      const g = timed(el, ctx, '색깔 함정', this.sec, () => ctx.done(n, n + '개'));
      el.appendChild(h('div', { class: 'g-body center' }, score, word, grid));
      function make() {
        const ink = r.pick(COLORS);
        let txt = r.pick(COLORS); if (r() < 0.75) while (txt === ink) txt = r.pick(COLORS);
        word.textContent = txt.n; word.style.color = ink.c;
        const opts = r.shuffle(COLORS.filter(c => c !== ink)).slice(0, 3).concat([ink]);
        grid.innerHTML = '';
        r.shuffle(opts).forEach(c => {
          const b = h('button', { class: 'opt color' }, h('i', { style: { background: c.c } }), c.n);
          b.addEventListener('pointerdown', e => {
            e.preventDefault(); if (lock || g.ended) return;
            if (c === ink) { n++; score.textContent = '글자 "색깔"을 고르세요 · ' + n + '개'; ctx.report(n); U.sfx.ok(); make(); }
            else { U.sfx.bad(); U.vibrate(80); b.classList.add('wrong'); lock = true; setTimeout(() => { lock = false; make(); }, 700); }
          });
          grid.appendChild(b);
        });
      }
      make();
      return { stop: g.finish };
    },
  });

  /* 6. 따부스 두더지 */
  GAMES.push({
    id: 'mole', name: '따부스 두더지', emoji: '🔨', color: 'var(--yellow)', sec: 20, live: 'count', unit: '점',
    rules: ['튀어나오는 따부스를 잡으세요 (+1)', '💣 폭탄을 누르면 −2', '모두 같은 순서로 나와요'],
    play(el, ctx) {
      const r = ctx.rng;
      const sec = this.sec;
      // 같은 판이면 같은 출현 순서
      const plan = []; let t = 600;
      while (t < sec * 1000 - 500) {
        plan.push({ t, cell: r.int(0, 8), life: 700 + r() * 500, bomb: r() < 0.15 });
        t += 380 + r() * 420;
      }
      let n = 0;
      const sc = h('div', { class: 'g-hint' }, '0점');
      const holes = Array.from({ length: 9 }, () => h('div', { class: 'hole' }));
      const board = h('div', { class: 'mole-board' }, holes);
      const g = timed(el, ctx, '따부스 두더지', sec, () => { timers.forEach(clearTimeout); ctx.done(n, n + '점'); });
      el.appendChild(h('div', { class: 'g-body center' }, sc, board));
      const timers = [];
      plan.forEach(p => {
        timers.push(setTimeout(() => {
          if (g.ended) return;
          const hole = holes[p.cell];
          if (hole.firstChild) return;
          const m = h('button', { class: 'mole' + (p.bomb ? ' bomb' : '') }, p.bomb ? '💣' : h('img', { src: 'img/logo-mark.png', alt: '' }));
          let hit = false;
          m.addEventListener('pointerdown', e => {
            e.preventDefault(); if (hit || g.ended) return; hit = true;
            n += p.bomb ? -2 : 1;
            sc.textContent = n + '점'; ctx.report(Math.max(0, n));
            p.bomb ? (U.sfx.bad(), U.vibrate(120)) : U.sfx.pop();
            m.classList.add('hit'); setTimeout(() => m.remove(), 180);
          });
          hole.appendChild(m);
          timers.push(setTimeout(() => m.remove(), p.life));
        }, p.t));
      });
      return { stop: g.finish };
    },
  });

  /* 7. 숫자 사냥 */
  GAMES.push({
    id: 'numbers', name: '숫자 사냥', emoji: '🔢', color: 'var(--mint)', sec: 40, live: 'steps', steps: 16,
    rules: ['1부터 16까지 순서대로 빠르게 누르세요', '가장 빨리 끝낸 사람이 1등'],
    play(el, ctx) {
      const nums = ctx.rng.shuffle(Array.from({ length: 16 }, (_, i) => i + 1));
      let next = 1; const t0 = performance.now();
      const hint = h('div', { class: 'g-hint big' }, '찾을 숫자: 1');
      const grid = h('div', { class: 'num-grid' });
      const g = timed(el, ctx, '숫자 사냥', this.sec, () => {
        if (next > 16) return;
        ctx.done((next - 1) * 100000 - 99999, (next - 1) + '개');
      });
      nums.forEach(v => {
        const b = h('button', { class: 'num' }, v);
        b.addEventListener('pointerdown', e => {
          e.preventDefault(); if (g.ended) return;
          if (v === next) {
            b.classList.add('got'); U.sfx.ok(); ctx.report(next); next++;
            if (next > 16) {
              const ms = performance.now() - t0;
              hint.textContent = `완료! ${(ms / 1000).toFixed(2)}초`;
              ctx.done(1600000 - Math.round(ms), (ms / 1000).toFixed(2) + '초');
              g.finish();
            } else hint.textContent = '찾을 숫자: ' + next;
          } else { U.sfx.bad(); b.classList.add('wrong'); setTimeout(() => b.classList.remove('wrong'), 250); }
        });
        grid.appendChild(b);
      });
      el.appendChild(h('div', { class: 'g-body center' }, hint, grid));
      return { stop: g.finish };
    },
  });

  /* 8. 같은 그림 찾기 (짝 맞추기) */
  GAMES.push({
    id: 'pairs', name: '같은 그림 찾기', emoji: '🃏', color: 'var(--yellow)', sec: 60, live: 'steps', steps: 6,
    rules: ['처음 3초 동안 카드 12장이 모두 보여요. 잘 외워 두세요!', '카드 두 장을 뒤집어 같은 그림끼리 짝을 맞추세요', '6쌍을 가장 빨리 찾은 사람이 1등'],
    play(el, ctx) {
      const icons = ['🏠', '🏢', '🔑', '💰', '🏦', '📄'];
      const deck = ctx.rng.shuffle(icons.concat(icons));
      let open = [], matched = 0, lock = true;
      const t0 = performance.now();
      const hint = h('div', { class: 'g-hint big' }, '잘 외워 두세요! 👀');
      const grid = h('div', { class: 'pair-grid' });
      const g = timed(el, ctx, '같은 그림 찾기', this.sec, () => {
        if (matched < 6) ctx.done(matched * 100000 - 99999, matched + '쌍');
      });
      const cards = deck.map((ic, i) => {
        const c = h('button', { class: 'pcard open' }, h('span', { class: 'back' }, h('img', { src: 'img/logo-mark.png', alt: '' })), h('span', { class: 'face' }, ic));
        c.addEventListener('pointerdown', e => {
          e.preventDefault();
          if (lock || g.ended || c.classList.contains('open')) return;
          c.classList.add('open'); open.push(i); U.sfx.pop();
          if (open.length < 2) return;
          const [a, b] = open; open = [];
          if (deck[a] === deck[b]) {
            matched++; cards[a].classList.add('done'); cards[b].classList.add('done');
            U.sfx.ok(); ctx.report(matched);
            hint.textContent = `짝 ${matched} / 6`;
            if (matched === 6) {
              const ms = performance.now() - t0;
              hint.textContent = `완료! ${(ms / 1000).toFixed(2)}초`;
              ctx.done(1000000 - Math.round(ms), (ms / 1000).toFixed(2) + '초');
              g.finish();
            }
          } else {
            lock = true; U.sfx.bad();
            setTimeout(() => { cards[a].classList.remove('open'); cards[b].classList.remove('open'); lock = false; }, 650);
          }
        });
        grid.append(c);
        return c;
      });
      el.appendChild(h('div', { class: 'g-body center' }, hint, grid));
      // 처음 3초 공개 후 모두 뒤집기
      setTimeout(() => {
        if (g.ended) return;
        cards.forEach(c => c.classList.remove('open'));
        lock = false; hint.textContent = '짝 0 / 6';
      }, 3000);
      return { stop: g.finish };
    },
  });

  /* 9. 오타 찾기 */
  const TYPOS = [
    ['아파트', '아파드'], ['청약', '청악'], ['월세', '윌세'], ['매매', '메매'], ['분양', '분앙'],
    ['잔금', '잔급'], ['등기', '둥기'], ['역세권', '역세귄'], ['재건축', '재견축'], ['따부스', '따부수'],
    ['부동산', '부둥산'], ['계약금', '게약금'], ['중도금', '중도굼'], ['전세', '젼세'],
  ];
  GAMES.push({
    id: 'typo', name: '오타 찾기', emoji: '🔍', color: 'var(--mint)', sec: 20, live: 'count', unit: '개',
    rules: ['같은 단어들 사이에 숨은 오타 하나를 찾아 터치!', '찾을수록 칸이 많아져요', '틀리면 잠깐 멈춰요'],
    example() {
      return h('div', { class: 'game-example' }, h('div', { class: 'ex-title' }, '예시'),
        h('div', { class: 'ex-typo' }, ['청약', '청약', '청약', '청악', '청약', '청약'].map(w => h('span', { class: w === '청악' ? 'odd' : '' }, w))),
        h('div', { class: 'ex-ans' }, '정답 → ', h('b', null, '청악')));
    },
    play(el, ctx) {
      const r = ctx.rng;
      const SIZES = [[3, 3], [4, 3], [4, 4], [4, 5], [5, 5]]; // [열, 행]
      let n = 0, lock = false;
      const hint = h('div', { class: 'g-hint' }, '다른 글자 하나를 찾아 터치! · 0개');
      const grid = h('div', { class: 'typo-grid' });
      const g = timed(el, ctx, '오타 찾기', this.sec, () => ctx.done(n, n + '개'));
      el.appendChild(h('div', { class: 'g-body center' }, hint, grid));
      function make() {
        const [cols, rows] = SIZES[Math.min(n, SIZES.length - 1)];
        const total = cols * rows;
        const [ok, bad] = r.pick(TYPOS);
        const odd = r.int(0, total - 1);
        grid.innerHTML = '';
        grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        grid.className = 'typo-grid c' + cols;
        for (let i = 0; i < total; i++) {
          const b = h('button', { class: 'tw' }, i === odd ? bad : ok);
          b.addEventListener('pointerdown', e => {
            e.preventDefault(); if (lock || g.ended) return;
            if (i === odd) { n++; hint.textContent = '다른 글자 하나를 찾아 터치! · ' + n + '개'; ctx.report(n); U.sfx.ok(); make(); }
            else { U.sfx.bad(); U.vibrate(80); b.classList.add('wrong'); lock = true; setTimeout(() => { lock = false; b.classList.remove('wrong'); }, 600); }
          });
          grid.append(b);
        }
      }
      make();
      return { stop: g.finish };
    },
  });

  /* 10. 더 넓은 집 고르기 (㎡ ↔ 평) */
  const PY = 3.3058;
  GAMES.push({
    id: 'area', name: '더 넓은 집 고르기', emoji: '📐', color: 'var(--pink)', sec: 20, live: 'count', unit: '개',
    rules: ['두 집 중 더 넓은 쪽을 고르세요', '둘 다 공급면적 기준이에요 (전용면적 아님)', '㎡와 평이 섞여 나와요 · 1평 ≈ 3.3㎡', '틀리면 잠깐 멈춰요'],
    example() {
      return h('div', { class: 'game-example' }, h('div', { class: 'ex-title' }, '예시'),
        h('div', { class: 'ex-area' }, h('span', null, h('small', null, '공급면적'), '84㎡'), h('em', null, 'vs'), h('span', { class: 'ans' }, h('small', null, '공급면적'), '30평')),
        h('div', { class: 'ex-ans' }, '30평 = 약 99㎡ → 정답 ', h('b', null, '30평')));
    },
    play(el, ctx) {
      const r = ctx.rng;
      let n = 0, lock = false;
      const hint = h('div', { class: 'g-hint' }, '공급면적이 더 넓은 집은? · 1평 ≈ 3.3㎡ · 0개');
      const row = h('div', { class: 'area-row' });
      const g = timed(el, ctx, '더 넓은 집 고르기', this.sec, () => ctx.done(n, n + '개'));
      el.appendChild(h('div', { class: 'g-body center' }, hint, row));
      function make() {
        const m2 = r.int(33, 135);
        const sign = r() < 0.5 ? -1 : 1;
        const p = Math.max(5, Math.round(m2 / PY * (1 + sign * (0.1 + r() * 0.22))));
        const a = { label: m2 + '㎡', size: m2 }, b = { label: p + '평', size: p * PY };
        const opts = r() < 0.5 ? [a, b] : [b, a];
        const win = a.size > b.size ? a : b;
        row.innerHTML = '';
        opts.forEach((o, k) => {
          const btn = h('button', { class: 'area-btn c' + k }, h('span', { class: 'house' }, '🏠'), h('small', { class: 'area-kind' }, '공급면적'), h('b', null, o.label));
          btn.addEventListener('pointerdown', e => {
            e.preventDefault(); if (lock || g.ended) return;
            if (o === win) { n++; hint.textContent = '공급면적이 더 넓은 집은? · 1평 ≈ 3.3㎡ · ' + n + '개'; ctx.report(n); U.sfx.ok(); make(); }
            else { U.sfx.bad(); U.vibrate(80); btn.classList.add('wrong'); lock = true; setTimeout(() => { lock = false; make(); }, 700); }
          });
          row.append(btn);
          if (k === 0) row.append(h('div', { class: 'area-vs' }, 'VS'));
        });
      }
      make();
      return { stop: g.finish };
    },
  });

  /* 11. 타이밍 맞히기 */
  GAMES.push({
    id: 'timing', name: '타이밍 맞히기', emoji: '🎯', color: 'var(--yellow)', sec: 45, live: 'steps', steps: 5,
    rules: ['좌우로 움직이는 막대가 노란 칸 한가운데 올 때 터치!', '5번 도전, 한가운데에 가까울수록 높은 점수 (최대 100점)', '갈수록 빨라져요'],
    play(el, ctx) {
      const r = ctx.rng;
      const R = 5;
      const speeds = [55, 70, 85, 100, 120];                 // 초당 막대 폭의 %
      const centers = Array.from({ length: R }, () => 20 + r() * 60);
      const top = topBar(el, '타이밍 맞히기', 0);
      const info = h('div', { class: 'g-hint big' }, `1 / ${R} · 0점`);
      const zone = h('i', { class: 'tm-zone' });
      const mark = h('i', { class: 'tm-mark' });
      const bar = h('div', { class: 'tm-bar' }, zone, h('i', { class: 'tm-center' }), mark);
      const fb = h('div', { class: 'tm-fb' }, '');
      const btn = h('button', { class: 'big-round pink tm-btn' }, 'STOP');
      el.appendChild(h('div', { class: 'g-body center' }, info, bar, fb, btn));
      let round = 0, total = 0, t0 = 0, raf, waiting = false, finished = false, tm;
      const pos = () => {
        const d = ((performance.now() - t0) / 1000) * speeds[round] % 200; // 0→100→0 왕복
        return d <= 100 ? d : 200 - d;
      };
      function start() {
        if (round >= R) return finish();
        const c = centers[round];
        zone.style.left = (c - 8) + '%'; bar.querySelector('.tm-center').style.left = c + '%';
        info.textContent = `${round + 1} / ${R} · ${total}점`;
        fb.textContent = ''; btn.disabled = false; waiting = true;
        t0 = performance.now();
        const loop = () => {
          mark.style.left = pos() + '%';
          if (performance.now() - t0 > 7000) return hit(true); // 7초 안에 안 누르면 0점
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      }
      function hit(timeout) {
        if (!waiting || finished) return; waiting = false; cancelAnimationFrame(raf);
        const p = pos(); mark.style.left = p + '%';
        const err = Math.abs(p - centers[round]);
        const pts = timeout ? 0 : Math.max(0, Math.round(100 - err * 5));
        total += pts; round++; ctx.report(round);
        fb.textContent = timeout ? '시간 초과! 0점' : pts >= 95 ? `완벽해요! +${pts}점 🎯` : `+${pts}점`;
        fb.className = 'tm-fb ' + (pts >= 80 ? 'good' : pts >= 40 ? 'mid' : 'bad');
        pts >= 40 ? U.sfx.ok() : U.sfx.bad();
        btn.disabled = true;
        tm = setTimeout(start, 1100);
      }
      function finish() {
        if (finished) return; finished = true; cancelAnimationFrame(raf); clearTimeout(tm);
        btn.disabled = true; top.text('완료');
        info.textContent = `총 ${total}점`;
        ctx.done(total, total + '점');
      }
      btn.addEventListener('pointerdown', e => { e.preventDefault(); hit(false); });
      start();
      return { stop: finish };
    },
  });

  /* 12. 부동산 OX 퀴즈 (항상 마지막) */
  // 2030 부린이도 풀 수 있는 기초 상식
  const OX = [
    ['전세는 보증금을 맡기고, 매달 월세 없이 사는 방식이다.', true, '계약이 끝나면 보증금을 돌려받아요.'],
    ['집을 살 때 내는 세금을 "취득세"라고 한다.', true, '집을 취득(구입)할 때 내요.'],
    ['집을 팔아 차익이 생겼을 때 내는 세금은 "취득세"다.', false, '팔 때는 "양도소득세"예요.'],
    ['"청약"은 새로 짓는 아파트를 분양받기 위해 신청하는 것이다.', true, '청약통장으로 신청해요.'],
    ['청약통장은 한 사람이 여러 개 만들 수 있다.', false, '주택청약종합저축은 1인 1계좌만 가능해요.'],
    ['이사한 뒤 새 주소로 주민등록을 옮기는 것을 "전입신고"라고 한다.', true, '세입자라면 꼭 챙겨야 해요.'],
    ['"매매"는 집을 빌리는 것이고, "임대"는 집을 사고파는 것이다.', false, '반대예요. 매매는 사고팔기, 임대는 빌려주기!'],
    ['공인중개사에게 내는 수수료를 "중개보수(복비)"라고 한다.', true, '흔히 복비라고 불러요.'],
    ['"역세권"은 지하철역이 가까운 지역을 말한다.', true, '역에서 걸어갈 수 있는 거리의 지역이에요.'],
    ['집값을 나눠 낼 때 "잔금"을 가장 먼저 낸다.', false, '계약금 → 중도금 → 잔금 순서예요. 잔금은 마지막!'],
    ['등기부등본을 보면 그 집의 주인이 누구인지 확인할 수 있다.', true, '소유자와 대출(근저당)까지 볼 수 있어요.'],
    ['전세 계약 전에는 등기부등본을 확인하지 않아도 된다.', false, '꼭 확인해야 해요! 집주인과 대출 여부를 봐야 해요.'],
    ['"월세"는 계약이 끝나면 모두 돌려받는 돈이다.', false, '돌려받는 건 보증금이에요. 월세는 매달 내는 사용료!'],
    ['"재건축"은 낡은 아파트를 허물고 새로 짓는 것이다.', true, '오래된 아파트를 새 아파트로 다시 지어요.'],
    ['아파트 "전용면적"에는 계단·엘리베이터 같은 공용 공간이 포함된다.', false, '전용면적은 우리 집만 쓰는 공간이에요. 공용 공간은 빠져요.'],
    ['"갭투자"는 매매가와 전세가의 차이만큼 내 돈을 넣어 집을 사는 방식이다.', true, '그 차이(갭)만큼만 내 돈이 들어가요.'],
    ['"LTV"는 집값 대비 대출받을 수 있는 금액의 비율이다.', true, 'LTV 70%라면 집값의 70%까지 대출받을 수 있다는 뜻이에요.'],
  ];
  GAMES.push({
    id: 'ox', name: '부동산 OX 퀴즈', emoji: '🏠', color: 'var(--pink)', sec: 60, live: 'steps', steps: 6,
    rules: ['부동산 기초 상식 6문제, 문제당 6초', 'O 또는 X를 고르세요', '"빨리"보다 정답이 더 중요!', '맞힌 개수가 같으면 빨리 고른 사람이 이겨요'],
    play(el, ctx) {
      const Q = ctx.rng.shuffle(OX).slice(0, 6);
      const per = 6;
      let i = 0, correct = 0, bonus = 0, answered = false, tStart = 0, tm, raf, finished = false;
      const top = topBar(el, '부동산 OX 퀴즈', per);
      const num = h('div', { class: 'g-hint' });
      const qt = h('div', { class: 'ox-q' });
      const fb = h('div', { class: 'ox-fb' });
      const bO = h('button', { class: 'ox-btn o' }, 'O');
      const bX = h('button', { class: 'ox-btn x' }, 'X');
      el.appendChild(h('div', { class: 'g-body center' }, num, qt, h('div', { class: 'ox-row' }, bO, bX), fb));
      function show() {
        if (i >= Q.length) return finish();
        answered = false; fb.textContent = ''; fb.className = 'ox-fb';
        bO.disabled = bX.disabled = false; bO.className = 'ox-btn o'; bX.className = 'ox-btn x';
        num.textContent = `${i + 1} / ${Q.length} · 맞힌 개수 ${correct}`;
        qt.textContent = U.nb(Q[i][0]);
        tStart = performance.now();
        const loop = () => {
          const left = per - (performance.now() - tStart) / 1000;
          top.set(left);
          if (left <= 0) return answer(null);
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      }
      function answer(v) {
        if (answered || finished) return; answered = true; cancelAnimationFrame(raf);
        const q = Q[i]; const ok = v === q[1];
        if (ok) { correct++; bonus += Math.max(0, per * 1000 - (performance.now() - tStart)); U.sfx.ok(); }
        else U.sfx.bad();
        (q[1] ? bO : bX).classList.add('right');
        if (v != null && !ok) (v ? bO : bX).classList.add('wrong');
        bO.disabled = bX.disabled = true;
        fb.className = 'ox-fb ' + (ok ? 'ok' : 'no');
        fb.textContent = U.nb((ok ? '정답! ' : (v == null ? '시간 초과! ' : '땡! ') + `정답은 ${q[1] ? 'O' : 'X'}. `) + q[2]);
        i++; ctx.report(i);
        tm = setTimeout(show, 2200);
      }
      bO.addEventListener('pointerdown', e => { e.preventDefault(); answer(true); });
      bX.addEventListener('pointerdown', e => { e.preventDefault(); answer(false); });
      function finish() {
        if (finished) return; finished = true; clearTimeout(tm); cancelAnimationFrame(raf);
        top.text('완료');
        qt.textContent = `${Q.length}문제 중 ${correct}개 정답!`;
        ctx.done(correct * 100000 + Math.round(bonus / 10), `${correct}/${Q.length}`);
      }
      show();
      return { stop: finish };
    },
  });

  /* 연습 게임: 풍선 터뜨리기 — 처음 오는 사람도 바로 감 잡는 '보이면 터치' 게임 */
  const BALLOON_COLORS = ['#6EC3AD', '#F2C41E', '#E3197D', '#F7DA8B', '#3E9C86'];
  const PRACTICE_GAME = {
    id: 'balloon', name: '풍선 터뜨리기', emoji: '🎈', color: 'var(--mint)', sec: 15, live: 'count', unit: '개', practice: true,
    rules: ['아래에서 떠오르는 풍선을 손가락으로 톡! 터뜨리세요', '하나 터뜨릴 때마다 +1개, 많이 터뜨린 사람이 1등', '연습 게임이라 점수에는 반영되지 않아요'],
    play(el, ctx) {
      const r = ctx.rng;
      const sec = this.sec;
      // 같은 판이면 모든 폰에서 같은 풍선이 같은 위치·순서로 떠오름
      const plan = []; let t = 300;
      while (t < sec * 1000 - 600) {
        plan.push({ t, x: 6 + r() * 70, dur: 2600 + r() * 1200, c: r.pick(BALLOON_COLORS), logo: r() < 0.25, size: 0.9 + r() * 0.3 });
        t += 330 + r() * 300;
      }
      let n = 0;
      const rep = throttled(ctx.report);
      const cnt = h('div', { class: 'g-hint big' }, '0개');
      const sky = h('div', { class: 'balloon-sky' });
      const g = timed(el, ctx, '풍선 터뜨리기', sec, () => { timers.forEach(clearTimeout); ctx.done(n, n + '개'); });
      el.appendChild(h('div', { class: 'g-body' }, cnt, sky));
      const timers = [];
      plan.forEach(b => {
        timers.push(setTimeout(() => {
          if (g.ended) return;
          const el2 = h('button', {
            class: 'balloon' + (b.logo ? ' logo' : ''),
            style: { left: b.x + '%', background: b.c, animationDuration: b.dur + 'ms', '--s': b.size },
          }, b.logo ? h('img', { src: 'img/logo-mark.png', alt: '' }) : null);
          let popped = false;
          el2.addEventListener('pointerdown', e => {
            e.preventDefault(); if (popped || g.ended) return; popped = true;
            n++; cnt.textContent = n + '개'; rep(n); U.sfx.pop(); U.vibrate(15);
            const rect = el2.getBoundingClientRect(), base = sky.getBoundingClientRect();
            const plus = h('span', { class: 'balloon-plus', style: { left: (rect.left - base.left + rect.width / 2) + 'px', top: (rect.top - base.top) + 'px' } }, '+1');
            sky.append(plus); setTimeout(() => plus.remove(), 600);
            el2.classList.add('pop'); setTimeout(() => el2.remove(), 180);
          });
          el2.addEventListener('animationend', () => el2.remove());
          sky.appendChild(el2);
        }, b.t));
      });
      return { stop: g.finish };
    },
  };

  window.GAMES = GAMES;               // 본 게임 12종 (진행 순서, OX 퀴즈가 마지막)
  window.PRACTICE_GAME = PRACTICE_GAME;
  window.GAME = id => id === PRACTICE_GAME.id ? PRACTICE_GAME : GAMES.find(g => g.id === id);
})();
