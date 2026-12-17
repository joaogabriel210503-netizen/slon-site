/* SLON: o hero guiado por scroll e a página em volta. JavaScript puro, sem build. */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };
  var smoothstep = function (p, e0, e1) { var t = clamp((p - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  /* WhatsApp da SLON, só dígitos, com DDI 55 e DDD. */
  var WHATSAPP = '5575988691743';

  /* As UTMs da página seguem para o link de conversão. A query que o destino já tem fica intacta
     (só se acrescenta ao fim) e chave que ele já traz não é trocada. Sem UTM na página, o link não muda. */
  var UTM_CHAVES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id'];
  function comUtm(url) {
    var pagina = new URLSearchParams(location.search);
    var destino = new URL(url).searchParams;
    var extra = UTM_CHAVES.filter(function (k) { return pagina.get(k) && !destino.has(k); })
      .map(function (k) { return k + '=' + encodeURIComponent(pagina.get(k)); });
    if (!extra.length) return url;
    var i = url.indexOf('#'), antes = i === -1 ? url : url.slice(0, i), fragmento = i === -1 ? '' : url.slice(i);
    return antes + (antes.indexOf('?') === -1 ? '?' : '&') + extra.join('&') + fragmento;
  }

  var reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  var coarse = matchMedia('(pointer: coarse)').matches;

  /* Aba escondida: toda animação pausa */
  document.addEventListener('visibilitychange', function () {
    document.body.classList.toggle('paused', document.hidden);
  });

  /* Navegação */
  var nav = $('#nav');
  var menuBtn = $('.nav-menu');
  menuBtn.addEventListener('click', function () {
    var open = nav.classList.toggle('aberto');
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  $$('.nav-links a').forEach(function (a) {
    a.addEventListener('click', function () {
      nav.classList.remove('aberto');
      menuBtn.setAttribute('aria-expanded', 'false');
    });
  });

  /* Divisão do texto em palavras e caracteres, com semente fixa */
  function splitText(el, mode, seed) {
    var text = el.textContent.trim();
    var r = rng(seed);
    var sr = document.createElement('span');
    sr.className = 'sr';
    sr.textContent = text;
    var vis = document.createElement('span');
    vis.setAttribute('aria-hidden', 'true');
    var words = text.split(' ');
    var total = text.replace(/ /g, '').length;
    var ci = 0;
    words.forEach(function (w, wi) {
      var ws = document.createElement('span');
      ws.className = 'w';
      if (mode === 'chars') {
        for (var i = 0; i < w.length; i++) {
          var c = document.createElement('span');
          c.className = 'c';
          c.textContent = w[i];
          c.style.setProperty('--th', (ci / total * 0.5 + r() * 0.06).toFixed(3));
          c.style.setProperty('--jx', (18 + r() * 30).toFixed(1) + 'px');
          ws.appendChild(c);
          ci++;
        }
      } else {
        ws.textContent = w;
        ws.style.setProperty('--th', (wi / words.length * 0.5).toFixed(3));
      }
      vis.appendChild(ws);
      if (wi < words.length - 1) vis.appendChild(document.createTextNode(' '));
    });
    el.textContent = '';
    el.appendChild(sr);
    el.appendChild(vis);
  }

  /* O hero de scrub */
  var hero = $('#topo');
  var palco = $('#palco');
  var video = $('#hero-video');
  var poster = $('#poster');
  var ringEl = $('.ring');
  var cue = $('.cue');
  var bandEls = $$('.band');
  var bands = bandEls.map(function (el, i) {
    return { el: el, a: +el.dataset.a, b: +el.dataset.b, first: i === 0, last: i === bandEls.length - 1, ramp: el.dataset.ramp ? +el.dataset.ramp : 0, op: -1, k: -1, on: false };
  });
  splitText($('.band-2 .t-hero'), 'words', 5);
  splitText($('.band-3 .t-hero'), 'chars', 7);
  splitText($('.band-4 .t-hero'), 'words', 9);
  splitText($('.band-5 .t-hero'), 'chars', 13);
  splitText($('.band-6 .t-assenta'), 'words', 11);

  /* Os portões do hero estático. Precisam bater exatamente com a media query do CSS.
     Celular em pé e janela de desktop em retrato recebem o scrub; celular deitado (sem altura para
     a jornada) e movimento reduzido recebem o hero estático. */
  var GATES = [
    '(orientation: landscape) and (pointer: coarse) and (max-height: 560px)',
    '(prefers-reduced-motion: reduce)'
  ];
  /* Celular e toque recebem a cópia leve (960px); o resto, a de 1728px. Tamanhos fixados como recuo
     para o anel de carregamento quando o servidor não manda Content-Length. */
  var LEVE = matchMedia('(max-width: 640px), (pointer: coarse)').matches;
  var VIDEO_URL = LEVE ? 'assets/hero-scrub-m.mp4' : 'assets/hero-scrub.mp4';
  var VIDEO_BYTES = LEVE ? 5834215 : 11501393;
  /* O pôster segue a mesma escolha (cópia -m de 960px), em WebP com o .jpg de recuo; o preload do
     index.html pede este mesmo arquivo. */
  var POSTER = LEVE ? 'assets/hero-poster-m' : 'assets/hero-poster';

  var rafId = null, heroOnScreen = true, loadK = 0, scrubOn = false, heroInit = false, cueOff = false;

  /* A marca no menu: o clipe do elefante, desenhado num canvas com o fundo azul recortado por
     luminância. Toca sozinha ao abrir a página, do início (LOGO_T.inicio) ao fim (LOGO_T.fim), no
     tempo original do vídeo, sem relação com o scroll. Completo, fica estático assentado. */
  var LOGO_T = { inicio: 0.5, fim: 5.05 };
  var logoVideo = $('#logo-video');
  var logoCanvas = $('#logo-canvas');
  var logoCtx = logoCanvas.getContext('2d', { willReadFrequently: true });
  var logoReady = false, logoBusy = false, logoPending = null, logoT = -1, logoDrawn = false;
  var logoRaf = null, logoStarted = false;
  function logoDims() {
    var r = logoCanvas.getBoundingClientRect();
    var dpr = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2);
    var w = Math.max(1, Math.round((r.width || 186) * dpr)), h = Math.max(1, Math.round((r.height || 150) * dpr));
    if (logoCanvas.width !== w || logoCanvas.height !== h) { logoCanvas.width = w; logoCanvas.height = h; }
  }
  function logoFalha() {
    logoReady = false;
    nav.classList.remove('marca-viva');
    nav.classList.add('marca-estatica');
  }
  function drawLogo() {
    if (!logoReady || logoVideo.readyState < 2) return;
    try {
      var w = logoCanvas.width, h = logoCanvas.height;
      logoCtx.drawImage(logoVideo, 0, 0, w, h);
      var img = logoCtx.getImageData(0, 0, w, h), d = img.data;
      for (var i = 0; i < d.length; i += 4) {
        var a = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 - 42) / 70;
        d[i + 3] = a <= 0 ? 0 : a >= 1 ? 255 : (a * 255) | 0;
      }
      logoCtx.putImageData(img, 0, 0);
      if (!logoDrawn) { logoDrawn = true; nav.classList.add('marca-viva'); }
    } catch (_) { logoFalha(); }
  }
  logoVideo.addEventListener('seeked', function () {
    logoBusy = false;
    drawLogo();
    if (logoPending !== null) { var t = logoPending; logoPending = null; seekLogo(t); return; }
    if (!logoStarted) { logoStarted = true; playLogo(); }
  });
  logoVideo.addEventListener('error', function () { logoBusy = false; logoPending = null; logoFalha(); });
  logoVideo.addEventListener('loadedmetadata', function () {
    logoReady = true;
    logoDims();
    logoT = LOGO_T.inicio;
    seekLogo(LOGO_T.inicio);
  }, { once: true });
  addEventListener('resize', function () { if (logoReady) { logoDims(); drawLogo(); } });
  function logoFim() {
    if (logoRaf !== null) { cancelAnimationFrame(logoRaf); logoRaf = null; }
    logoVideo.pause();
    logoT = Math.min(LOGO_T.fim, logoVideo.duration - 0.05);
    seekLogo(logoT);
    nav.classList.add('marca-assentada');
  }
  function logoTick() {
    drawLogo();
    if (logoVideo.paused || logoVideo.ended || logoVideo.currentTime >= LOGO_T.fim) { logoFim(); return; }
    logoRaf = requestAnimationFrame(logoTick);
  }
  /* Toca sozinha ao carregar; se o autoplay mudo for bloqueado, assenta direto no quadro final. */
  function playLogo() {
    logoVideo.playbackRate = 1.35;
    var p = logoVideo.play();
    if (p && p.then) p.catch(logoFim);
    logoRaf = requestAnimationFrame(logoTick);
  }
  /* O clipe da marca (menos de 1 MB) chega inteiro como Blob, para buscar quadros na hora mesmo
     numa aba em segundo plano; se a busca falhar, o arquivo entra direto. */
  function loadLogo() {
    fetch('assets/logo-scrub.mp4').then(function (res) {
      if (!res.ok) throw new Error('logo ' + res.status);
      return res.blob();
    }).then(function (blob) {
      logoVideo.src = URL.createObjectURL(blob);
      logoVideo.load();
    }).catch(function () {
      logoVideo.src = 'assets/logo-scrub.mp4';
      logoVideo.load();
    });
  }
  function seekLogo(t) {
    if (!logoReady || !logoVideo.duration) return;
    if (logoBusy) { logoPending = t; return; }
    logoBusy = true;
    logoVideo.currentTime = t;
  }
  /* O hero tem 100vh a mais no fim, em que o quadro final fica parado enquanto a primeira seção sobe
     por cima; esse trecho não entra no progresso do vídeo. */
  function heroProgress() {
    var range = hero.offsetHeight - 2 * innerHeight;
    if (range <= 0) return 0;
    return clamp(-hero.getBoundingClientRect().top / range, 0, 1);
  }

  var seekBusy = false, pendingTime = null;
  function requestSeek(t) {
    if (!video.duration || !isFinite(t)) return;
    if (seekBusy) { pendingTime = t; return; }
    seekBusy = true;
    video.currentTime = t;
  }
  video.addEventListener('seeked', function () {
    seekBusy = false;
    if (pendingTime !== null) { var t = pendingTime; pendingTime = null; requestSeek(t); }
  });
  /* Se o Blob falhar (busca bloqueada, ou o navegador recusar a URL de blob), tenta o arquivo direto
     uma vez; só depois disso a página assume o hero estático. */
  var directTried = false;
  function tryDirect() {
    if (directTried) { failVideo(); return; }
    directTried = true;
    seekBusy = false; pendingTime = null;
    ringEl.style.setProperty('--ld', 0);
    video.preload = 'auto';
    video.src = VIDEO_URL;
    video.load();
  }
  video.addEventListener('error', function () { seekBusy = false; pendingTime = null; tryDirect(); });
  var warmed = false;
  video.addEventListener('canplay', function () {
    palco.classList.add('video-ready');
    if (!warmed) {
      warmed = true;
      /* Aquece o decodificador: um play e pause em vídeo mudo é permitido sem toque e faz o celular
         desenhar o quadro buscado em vez de ficar preto. */
      var p = video.play();
      if (p && p.then) p.then(function () { if (!tocando) { video.pause(); if (!trans) requestSeek(fabricaP(BREAKS[idx]) * video.duration); } }).catch(function () {});
      else video.pause();
    }
    /* 'canplay' pode disparar de novo durante uma transição em andamento (depois de um seek, o
       vídeo passa por 'seeking' e reavalia); nesse caso quem manda no quadro é o tick() — se esse
       reseek aqui também mandasse, puxava direto pro frame final e brigava com o easing. */
    if (!tocando && !trans) requestSeek(fabricaP(BREAKS[idx]) * video.duration);
  });

  /* Progresso do hero (0 a 1). A marca no menu e as legendas seguem o mesmo progresso. */
  function fabricaP(p) { return p; }

  function updateCaptions(p) {
    var pf = p;
    bands.forEach(function (b, i) {
      var f = Math.min(0.02, (b.b - b.a) / 3);
      var op = (b.first ? smoothstep(pf, 0, 0.015) : smoothstep(pf, b.a, b.a + f)) * (b.last ? 1 : 1 - smoothstep(pf, b.b - f, b.b));
      if (!b.first && pf < b.a) op = 0;
      if (!b.last && pf > b.b) op = 0;
      var ramp = b.ramp || Math.min(0.025, (b.b - b.a) * 0.35);
      var k = clamp((pf - b.a) / ramp, 0, 1);
      if (i === 0 && pf > 0) k = Math.max(k, loadK);
      if (Math.abs(op - b.op) > 0.004 || (op === 0 && b.op !== 0) || (op === 1 && b.op !== 1)) { b.op = op; b.el.style.opacity = op.toFixed(3); }
      if (Math.abs(k - b.k) > 0.008 || (k === 1 && b.k !== 1) || (k === 0 && b.k !== 0)) { b.k = k; b.el.style.setProperty('--k', k.toFixed(3)); }
      var on = op > 0.02;
      if (on !== b.on) { b.on = on; b.el.classList.toggle('on', on); }
    });
    var off = p > 0.03;
    if (off !== cueOff) { cueOff = off; cue.classList.toggle('off', off); }
  }

  /* Busca quadro a quadro sempre, mesmo rolando rápido. Tocar acelerado (até 3x) pra "ganhar" da
     rolagem rápida parecia mais fluido, mas o quadro ali é o que o próprio vídeo tem de borrão de
     movimento tocando rápido — pior que simplesmente saltar pro quadro nítido certo. */
  var tocando = false;
  function driveVideo(t) {
    if (!video.duration) return;
    if (tocando || !video.paused) { tocando = false; video.pause(); }
    if (Math.abs(t - video.currentTime) > 0.001) requestSeek(t);
  }

  /* Cada legenda trava num frame fixo do vídeo (o meio do trecho a/b da banda). Qualquer gesto de
     scroll — fraco ou forte, não importa a força — anda exatamente 1 passo entre esses frames
     fixos, nunca mais que isso. A transição é uma caminhada com easing (vídeo, legenda e scroll
     da página, todos juntos), nunca um corte seco nem um scrub contínuo. Enquanto ela roda, novo
     scroll fica travado (senão uma rolagem forte pularia mais de 1 legenda). */
  var BREAKS = [0].concat(bands.map(function (b) { return (b.a + b.b) / 2; }), [1]);
  var idx = 0, trans = null;
  var TRANS_MS = 560, LOCK_MS = 220, lockUntil = 0;
  function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function travado() { return !!trans || performance.now() < lockUntil; }
  function podeAvancar(descendo) { return descendo ? idx < BREAKS.length - 1 : idx > 0; }
  function syncIdx(force) {
    var p = heroProgress(), melhor = 0, dist = Infinity;
    for (var i = 0; i < BREAKS.length; i++) { var d = Math.abs(BREAKS[i] - p); if (d < dist) { dist = d; melhor = i; } }
    if (!force && melhor === idx) return;
    idx = melhor;
    driveVideo(fabricaP(BREAKS[idx]) * video.duration);
    updateCaptions(BREAKS[idx]);
  }
  function stepTo(novoIdx) {
    if (trans || novoIdx === idx) return;
    var fromP = BREAKS[idx], toP = BREAKS[novoIdx];
    var range = hero.offsetHeight - 2 * innerHeight;
    var toY = hero.getBoundingClientRect().top + scrollY + toP * range;
    idx = novoIdx;
    trans = { fromP: fromP, toP: toP, fromY: scrollY, toY: toY, t0: performance.now() };
    if (rafId === null) rafId = requestAnimationFrame(tick);
  }
  function tick(now) {
    if (!trans) { rafId = null; return; }
    var t = clamp((now - trans.t0) / TRANS_MS, 0, 1), e = easeInOutCubic(t);
    var p = trans.fromP + (trans.toP - trans.fromP) * e;
    /* behavior:'instant' pra não somar com o scroll-behavior:smooth do <html> — cada quadro já
       traz o próprio easing, um smooth por cima só deixaria a caminhada mole/atrasada. */
    scrollTo({ top: Math.round(trans.fromY + (trans.toY - trans.fromY) * e), left: 0, behavior: 'instant' });
    driveVideo(fabricaP(p) * video.duration);
    updateCaptions(p);
    if (t >= 1) { trans = null; lockUntil = performance.now() + LOCK_MS; }
    rafId = trans ? requestAnimationFrame(tick) : null;
  }
  /* Rede de segurança pra scroll que não passa pelo wheel/touch abaixo (barra de rolagem, teclado):
     sem isso o vídeo ficaria preso no idx antigo. Não anima, só reassenta no frame fixo mais perto. */
  function onNativeScroll() {
    if (trans || !scrubOn || !heroOnScreen) return;
    syncIdx(false);
  }
  addEventListener('scroll', onNativeScroll, { passive: true });
  function heroWheel(e) {
    if (!scrubOn || !heroOnScreen) return;
    if (travado()) { e.preventDefault(); return; }
    if (Math.abs(e.deltaY) < 1) return;
    var descendo = e.deltaY > 0;
    if (!podeAvancar(descendo)) return;   /* antes da 1ª legenda ou depois da última: scroll normal */
    e.preventDefault();
    stepTo(idx + (descendo ? 1 : -1));
  }
  addEventListener('wheel', heroWheel, { passive: false });
  var touchY0 = null, touchUsado = false;
  function heroTouchStart(e) {
    touchY0 = (scrubOn && heroOnScreen) ? e.touches[0].clientY : null;
    touchUsado = false;
  }
  function heroTouchMove(e) {
    if (touchY0 === null) return;
    if (travado() || touchUsado) { e.preventDefault(); return; }
    var dy = touchY0 - e.touches[0].clientY;
    if (Math.abs(dy) < 12) return;
    var descendo = dy > 0;
    if (!podeAvancar(descendo)) { touchY0 = null; return; }
    e.preventDefault();
    touchUsado = true;
    stepTo(idx + (descendo ? 1 : -1));
  }
  function heroTouchEnd() { touchY0 = null; touchUsado = false; }
  addEventListener('touchstart', heroTouchStart, { passive: true });
  addEventListener('touchmove', heroTouchMove, { passive: false });
  addEventListener('touchend', heroTouchEnd, { passive: true });
  addEventListener('touchcancel', heroTouchEnd, { passive: true });
  new IntersectionObserver(function (es) {
    heroOnScreen = es[0].isIntersecting;
    if (heroOnScreen && scrubOn) syncIdx(false);
    if (!heroOnScreen && !video.paused) { tocando = false; video.pause(); }
  }, { threshold: 0 }).observe(hero);
  /* O fundo embaçado do menu segue o scroll puro, à parte do scrub do hero: cobre também o trecho em
     que a próxima seção já sobe por cima do fim do hero (#sinais com margin-top negativo), onde o
     hero ainda conta como "na tela" para o observer acima mas o conteúdo novo já precisa passar atrás. */
  function updateNavSolid() { nav.classList.toggle('solid', scrollY > 4); }
  addEventListener('scroll', updateNavSolid, { passive: true });
  updateNavSolid();

  function failVideo() {
    if (palco.classList.contains('video-failed')) return;
    palco.classList.add('video-failed');
  }

  async function loadHeroBlob() {
    var ctrl = new AbortController();
    var watchdog = setTimeout(function () { ctrl.abort(); }, 20000);
    var res = await fetch(VIDEO_URL, { priority: 'low', signal: ctrl.signal });
    if (!res.ok || !res.body) throw new Error('video ' + res.status);
    var total = Number(res.headers.get('Content-Length')) || VIDEO_BYTES;
    var reader = res.body.getReader();
    var chunks = [];
    var got = 0, lastRing = 0;
    for (;;) {
      var chunk = await reader.read();
      if (chunk.done) break;
      clearTimeout(watchdog);
      watchdog = setTimeout(function () { ctrl.abort(); }, 20000);
      chunks.push(chunk.value);
      got += chunk.value.length;
      var frac = Math.min(1, got / total);
      var now = performance.now();
      if (now - lastRing > 100 || frac === 1) {
        lastRing = now;
        ringEl.style.setProperty('--ld', Math.round(126 * (1 - frac)));
      }
    }
    clearTimeout(watchdog);
    ringEl.style.setProperty('--ld', 0);
    video.preload = 'auto';
    video.src = URL.createObjectURL(new Blob(chunks, { type: 'video/mp4' }));
    video.load();
  }

  function initHeroOnce() {
    if (heroInit) return;
    heroInit = true;
    poster.style.backgroundImage = "url('" + POSTER + ".webp')";
    loadLogo();
    /* O vídeo (5,6 MB no celular) só baixa com o pôster já pronto e depois do primeiro gesto de
       rolagem com o hero por perto: quem abre e sai sem rolar não paga o download. */
    var started = false, posterPronto = false, gesto = false;
    function startBlobFetch() {
      if (started || !posterPronto || !gesto) return;
      started = true;
      loadHeroBlob().catch(tryDirect);
    }
    function posterChegou() { posterPronto = true; startBlobFetch(); }
    var GESTOS = ['scroll', 'wheel', 'touchstart'];
    function onGesto() {
      /* Hero estático, ou hero longe (entrada por âncora no meio da página): espera o próximo gesto */
      if (!scrubOn || hero.getBoundingClientRect().bottom < -innerHeight) return;
      GESTOS.forEach(function (ev) { removeEventListener(ev, onGesto); });
      gesto = true;
      startBlobFetch();
    }
    GESTOS.forEach(function (ev) { addEventListener(ev, onGesto, { passive: true }); });
    var img = new Image();
    img.onload = posterChegou;
    img.onerror = function () { poster.style.backgroundImage = "url('" + POSTER + ".jpg')"; posterChegou(); };   /* navegador sem WebP */
    img.src = POSTER + '.webp';
    setTimeout(posterChegou, 4000);
    var t0 = performance.now() + 250;
    (function ramp(now) {
      var x = clamp((now - t0) / 1400, 0, 1);
      loadK = x * x * (3 - 2 * x);
      updateCaptions(BREAKS[idx]);
      if (x < 1) requestAnimationFrame(ramp);
    })(performance.now());
  }

  function enableScrub() {
    if (scrubOn) return;
    scrubOn = true;
    nav.classList.remove('marca-estatica');
    initHeroOnce();
    bands.forEach(function (b) { b.op = -1; b.k = -1; b.on = false; });
    syncIdx(true);
  }
  function disableScrub() {
    if (!scrubOn) return;
    scrubOn = false;
    trans = null;
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    if (!video.paused) { tocando = false; video.pause(); }
  }
  function applyHeroMode() {
    if (GATES.some(function (q) { return matchMedia(q).matches; })) {
      disableScrub();
      nav.classList.add('marca-estatica');   /* sem scrub, a assinatura fica parada no menu */
    } else enableScrub();
  }
  var MQLS = GATES.map(function (q) { return matchMedia(q); });
  MQLS.forEach(function (m) { m.addEventListener('change', applyHeroMode); });
  applyHeroMode();

  /* Entradas por seção (uma vez, quando a seção chega na tela) */
  var secs = $$('.sec, .rodape');
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var s = e.target;
      if (e.isIntersecting && !s.classList.contains('in')) {
        s.classList.add('in');
        setTimeout(function () { s.classList.add('pronta'); }, 1500);
      }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  secs.forEach(function (s) { io.observe(s); });

  /* A pilha: cada seção prende no topo, ou pelo pé quando é mais alta que a tela (--stick negativo),
     e a seguinte sobe por cima. Uma seção coberta pela seguinte conta como fora da tela: seu campo de
     pontos pausa e seus sinais param de piscar. */
  var pilha = $$('.sec');
  var rodape = $('.rodape');
  var mainEl = $('#main');
  var fluxoTop = [];   /* posição de cada seção no documento, ignorando o sticky */
  var stickPx = [];    /* o --stick de cada seção (0, ou negativo quando mais alta que a tela) */
  function ajustaPilha() {
    pilha.forEach(function (s, i) {
      var stick = Math.min(0, innerHeight - s.offsetHeight);
      stickPx[i] = stick;
      s.style.setProperty('--stick', Math.round(stick) + 'px');
    });
    var acc = mainEl.getBoundingClientRect().top + scrollY;
    fluxoTop = [];
    Array.prototype.forEach.call(mainEl.children, function (el) {
      var cs = getComputedStyle(el);
      var top = acc + (parseFloat(cs.marginTop) || 0);
      var i = pilha.indexOf(el);
      if (i !== -1) fluxoTop[i] = top;
      acc = top + el.offsetHeight + (parseFloat(cs.marginBottom) || 0);
    });
  }
  var cobertos = [];
  function cobertura() {
    var h = innerHeight;
    pilha.forEach(function (s, i) {
      var r = s.getBoundingClientRect();
      var prox = i + 1 < pilha.length ? pilha[i + 1].getBoundingClientRect().top : (rodape ? rodape.getBoundingClientRect().top : Infinity);
      var visivel = r.top < h && r.bottom > 0 && prox > 0;
      if (cobertos[i] !== visivel) {
        cobertos[i] = visivel;
        s.classList.toggle('vivo', visivel);
        var c = campoDe(s);
        if (c) { c.visivel = visivel; campoAtualiza(c); }
      }
    });
  }
  var cobRaf = null;
  function agendaCobertura() { if (cobRaf === null) cobRaf = requestAnimationFrame(function () { cobRaf = null; cobertura(); }); }
  addEventListener('scroll', agendaCobertura, { passive: true });
  var pilhaTimer = null;
  addEventListener('resize', function () { clearTimeout(pilhaTimer); pilhaTimer = setTimeout(function () { ajustaPilha(); cobertura(); }, 120); });
  if (window.ResizeObserver) {
    var roPilha = new ResizeObserver(function () { ajustaPilha(); agendaCobertura(); });
    pilha.forEach(function (s) { roPilha.observe(s); });
  }
  ajustaPilha();

  /* Os cinco sinais: o visitante marca, o produto aparece, a escolha segue para o WhatsApp */
  var sinaisBtns = $$('.sinal-btn');
  var sinaisVazio = $('#sinais-vazio');
  var sinaisLista = $('#sinais-lista');
  var sinaisResumo = $('#sinais-resumo');
  var sinaisConta = $('#sinais-conta');
  var formSinais = $('#form-sinais');
  var formSinaisLinha = $('#form-sinais-linha');
  var formSinaisTxt = $('#form-sinais-txt');
  function atualizaSinais() {
    var on = sinaisBtns.filter(function (b) { return b.classList.contains('on'); });
    var ids = on.map(function (b) { return b.dataset.id; });
    var nomes = on.map(function (b) { return b.dataset.produto; });
    $$('.produto', sinaisLista).forEach(function (li) { li.hidden = ids.indexOf(li.dataset.for) === -1; });
    sinaisVazio.hidden = on.length > 0;
    sinaisLista.hidden = on.length === 0;
    sinaisResumo.hidden = on.length === 0;
    sinaisConta.textContent = on.length === 1 ? '1 sinal marcado.' : on.length + ' sinais marcados.';
    formSinais.value = nomes.join(', ');
    formSinaisTxt.textContent = nomes.join(', ');
    formSinaisLinha.hidden = on.length === 0;
  }
  sinaisBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var on = b.getAttribute('aria-checked') !== 'true';
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.classList.toggle('on', on);
      atualizaSinais();
    });
  });

  /* Segure para acender a fábrica */
  var seg = $('#segurar');
  var planta = $('.planta');
  var leitura = $('#planta-leitura');
  var dica = $('#segurar-dica');
  var bens = $$('.beneficio');
  var hp = 0, holding = false, done = false, hraf = null, hlast = 0, lastP = -1, lastLabel = '', lastLabelAt = 0;
  function renderP(now) {
    if (Math.abs(hp - lastP) >= 0.004 || hp === 0 || hp === 1) {
      lastP = hp;
      planta.style.setProperty('--p', hp.toFixed(3));
      seg.style.setProperty('--p', hp.toFixed(3));
      bens.forEach(function (b) {
        var on = hp >= +b.dataset.limiar - 0.001;
        if (on !== b.classList.contains('on')) b.classList.toggle('on', on);
      });
    }
    var txt = Math.round(hp * 100) + '% aceso';
    if (now - lastLabelAt > 100 && txt !== lastLabel) {
      lastLabel = txt; lastLabelAt = now;
      dica.textContent = txt;
      leitura.textContent = txt;
    }
  }
  function hloop(now) {
    var dt = Math.min(64, now - (hlast || now));
    hlast = now;
    if (holding) hp = Math.min(1, hp + dt / 2200);
    else if (!done) hp = Math.max(0, hp - dt / 1500);
    if (hp >= 1 && !done) {
      done = true;
      seg.classList.add('feito');
      $('.segurar-txt', seg).textContent = 'Acesa';
      seg.setAttribute('aria-pressed', 'true');
    }
    renderP(now);
    var keep = (holding && hp < 1) || (!holding && !done && hp > 0);
    if (keep) hraf = requestAnimationFrame(hloop);
    else { hraf = null; hlast = 0; }
  }
  function start() { if (hraf === null) hraf = requestAnimationFrame(hloop); }
  seg.addEventListener('pointerdown', function (e) {
    if (done) return;
    e.preventDefault();
    try { seg.setPointerCapture(e.pointerId); } catch (_) {}
    holding = true;
    start();
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    seg.addEventListener(ev, function () { holding = false; start(); });
  });
  seg.addEventListener('keydown', function (e) {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !done) { e.preventDefault(); holding = true; start(); }
  });
  seg.addEventListener('keyup', function (e) {
    if (e.key === ' ' || e.key === 'Enter') { holding = false; start(); }
  });
  seg.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  seg.addEventListener('click', function (e) { e.preventDefault(); });
  function pinPlanta() {
    hp = 1; done = true; holding = false;
    seg.classList.add('feito');
    $('.segurar-txt', seg).textContent = 'Acesa';
    seg.setAttribute('aria-pressed', 'true');
    lastLabelAt = 0;
    renderP(performance.now() + 1000);
  }
  if (reduceMQ.matches) pinPlanta();

  /* Formulário: a mensagem vai para o WhatsApp da SLON */
  var form = $('#form-pegada');
  var sucesso = $('#sucesso');
  var erro = $('.erro', form);
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var faltam = [];
    $$('[required]', form).forEach(function (i) {
      var ok = i.value.trim().length > 0;
      i.setAttribute('aria-invalid', ok ? 'false' : 'true');
      if (!ok) faltam.push(i);
    });
    if (faltam.length) {
      erro.textContent = 'Falta preencher: ' + faltam.map(function (i) { return i.closest('label').firstChild.textContent.trim(); }).join(', ') + '.';
      faltam[0].focus();
      return;
    }
    erro.textContent = '';
    var d = function (n) { return form.elements[n].value.trim(); };
    var msg = 'Olá, SLON. Quero agendar uma visita presencial.\nNome: ' + d('nome') + '\nEmpresa: ' + d('empresa') + '\nCidade e estado: ' + d('cidade') + '\nWhatsApp: ' + d('whatsapp') + '\nO que o ERP não controla hoje: ' + (d('hoje') || '(não preenchido)');
    if (d('sinais')) msg += '\nSinais que reconheci no site: ' + d('sinais');
    var url = comUtm('https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(msg));
    $('#sucesso-link').href = url;
    window.open(url, '_blank', 'noopener');
    form.hidden = true;
    sucesso.hidden = false;
    sucesso.focus();
  });

  /* Rodapé: link direto pro WhatsApp, com UTM da página */
  var rodapeWpp = $('#rodape-whatsapp');
  if (rodapeWpp) {
    rodapeWpp.href = comUtm('https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent('Olá, SLON. Quero aplicar IA no meu negócio.'));
  }

  /* O campo de pontos em toda seção depois do vídeo, monocromático com a cor da seção.
     Só a seção perto da tela tem o campo montado; só a visível roda. */
  var PALETAS = {
    claro: { colors: ['#002247', '#1C3A5E', '#4E5E73'], bg: '#F5F5F3' },
    papel: { colors: ['#002247', '#1C3A5E', '#4E5E73'], bg: '#FBFBFA' },
    azul:  { colors: ['#E4E6E9', '#8EA2BA', '#0056A6'], bg: '#001B3A' }
  };
  var campos = $$('.sec[data-campo]').map(function (sec) {
    return { sec: sec, host: $('.campo', sec), inst: null, perto: false, visivel: false };
  });
  function campoOpts(tipo) {
    var p = PALETAS[tipo] || PALETAS.azul;
    return { colors: p.colors, bg: p.bg, density: coarse ? 120 : 200, dotSize: 95, speed: 14, cameraDistance: 200, ring: { push: 50, width: 9, radius: 12, turbulence: 100 }, dprCap: coarse ? 1.5 : 2 };
  }
  function campoAtualiza(c) {
    if (!window.mountRingField || !c.host) return;
    if (c.perto && !c.inst) c.inst = mountRingField(c.host, campoOpts(c.sec.dataset.campo));
    if (!c.perto && c.inst) { c.inst.destroy(); c.inst = null; }
    if (!c.inst) return;
    if (reduceMQ.matches) { c.inst.pause(); c.inst.drawOnce(); }
    else if (c.visivel && !document.hidden) c.inst.resume();
    else c.inst.pause();
  }
  function campoDe(el) { for (var i = 0; i < campos.length; i++) if (campos[i].sec === el) return campos[i]; return null; }
  var ioPerto = new IntersectionObserver(function (es) {
    es.forEach(function (e) { var c = campoDe(e.target); if (c) { c.perto = e.isIntersecting; campoAtualiza(c); } });
  }, { rootMargin: '80% 0px 80% 0px' });
  campos.forEach(function (c) { ioPerto.observe(c.sec); });
  document.addEventListener('visibilitychange', function () { campos.forEach(campoAtualiza); });
  cobertura();

  /* Movimento reduzido ligado ao vivo: tudo no estado final; desligado: o scrub volta pelo portão */
  reduceMQ.addEventListener('change', function (e) {
    if (e.matches) {
      secs.forEach(function (s) { s.classList.add('in', 'pronta'); });
      pinPlanta();
    }
    campos.forEach(campoAtualiza);
  });
})();
