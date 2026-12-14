(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const store = {
    get(key, fallback) { try { const value = localStorage.getItem(key); return value === null ? fallback : JSON.parse(value); } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Private browsing may disable storage. */ } }
  };

  const screens = $$('.screen');
  let selectedCharacter = 'recep';
  let soundOn = store.get('miniWorldSoundV2', true) !== false;
  let audioContext = null;
  const characters = {
    recep: { name: 'Recep', src: 'assets/recep-kafa.jpeg', fallback: 'assets/recep-yedek.svg' },
    cansu: { name: 'Cansu', src: 'assets/cansu-opucuk.jpeg', fallback: 'assets/cansu-yedek.svg' }
  };

  function soundFx(kind) {
    if (!soundOn) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audioContext ||= new Audio();
      if (audioContext.state === 'suspended') audioContext.resume();
      const now = audioContext.currentTime;
      const patterns = {
        flap: [[690, 420, .09, .08, 'sine'], [350, 530, .04, .07, 'triangle']],
        score: [[520, 790, .10, .12, 'sine'], [780, 1120, .12, .16, 'sine']],
        crash: [[210, 62, .18, .24, 'square'], [150, 48, .20, .26, 'triangle']],
        jump: [[300, 690, .12, .13, 'triangle']],
        collect: [[660, 990, .10, .13, 'sine'], [990, 1320, .13, .18, 'sine']],
        stomp: [[300, 95, .14, .17, 'triangle']],
        level: [[523, 659, .12, .16, 'sine'], [659, 784, .30, .17, 'sine'], [784, 1047, .49, .27, 'sine']],
        start: [[440, 660, .11, .14, 'sine']],
        bonk: [[500, 220, .12, .17, 'triangle']],
        navalHit: [[240, 760, .02, .11, 'triangle'], [440, 960, .10, .18, 'sine']],
        navalMiss: [[500, 250, .02, .22, 'sine']],
        navalSink: [[330, 660, .03, .12, 'sine'], [520, 880, .14, .16, 'sine'], [780, 1040, .29, .2, 'sine']],
        navalVictory: [[440, 554, .02, .14, 'sine'], [554, 698, .15, .14, 'sine'], [698, 880, .28, .24, 'sine']]
      };
      for (const [from, to, delay, duration, type] of patterns[kind] || []) {
        const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
        oscillator.type = type; oscillator.frequency.setValueAtTime(from, now + delay);
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(35, to), now + delay + duration);
        gain.gain.setValueAtTime(.001, now + delay); gain.gain.linearRampToValueAtTime(.12, now + delay + .01);
        gain.gain.exponentialRampToValueAtTime(.001, now + delay + duration);
        oscillator.connect(gain); gain.connect(audioContext.destination);
        oscillator.start(now + delay); oscillator.stop(now + delay + duration + .02);
      }
    } catch { /* Sound remains optional if Web Audio is unavailable. */ }
  }

  function syncSoundButtons() {
    const label = soundOn ? '🔊' : '🔇';
    ['birdSound', 'rescueSound', 'battleshipSound'].forEach(id => {
      const button = $(`#${id}`); if (button) { button.textContent = label; button.setAttribute('aria-label', `${id === 'birdSound' ? 'Kafa Kafaya' : id === 'rescueSound' ? 'Kurtarma oyunu' : 'Amiral Battı'} sesini ${soundOn ? 'kapat' : 'aç'}`); }
    });
    const bonkButton = $('#soundToggle');
    if (bonkButton) { bonkButton.textContent = soundOn ? '🔊 Ses açık' : '🔇 Ses kapalı'; bonkButton.setAttribute('aria-pressed', String(soundOn)); }
    if (!soundOn) {
      if (typeof stopRecordedVoice === 'function') stopRecordedVoice();
      if (bird.deathAudio) { bird.deathAudio.pause(); bird.deathAudio.currentTime = 0; }
    }
  }

  function showScreen(id) {
    screens.forEach(screen => screen.classList.toggle('active', screen.id === id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $$('[data-home]').forEach(button => button.addEventListener('click', () => {
    if (bird.raf) bird.stop(true);
    if (rescue.raf) rescue.stop();
    showScreen('homeScreen');
  }));
  $$('[data-open]').forEach(button => button.addEventListener('click', () => {
    const destination = button.dataset.open;
    if (bird.raf) bird.stop(true);
    if (rescue.raf && destination !== 'rescueScreen') rescue.stop();
    showScreen(destination);
    if (destination === 'bonkScreen') greetCansu();
    if (destination === 'loveStoryScreen') loveStory.enter();
    if (destination === 'battleshipScreen') navalBattle.enter();
  }));

  // Use locally bundled friendly portraits whenever a remote image is unavailable.
  $$('img[data-fallback]').forEach(image => {
    image.addEventListener('error', () => {
      if (image.dataset.didFallback) return;
      image.dataset.didFallback = 'true';
      image.src = image.dataset.fallback;
    });
    if (image.complete && image.naturalWidth === 0) image.dispatchEvent(new Event('error'));
  });

  const bird = {
    canvas: $('#birdCanvas'), ctx: null, width: 360, height: 600, dpr: 0,
    running: false, paused: false, raf: 0, lastTime: 0, state: 'idle',
    x: 101, y: 276, velocity: 0, pipes: [], score: 0, speed: 2.7,
    pipeTimer: 0, bobTime: 0, activeImage: new Image(), deathAudio: null, best: store.get('miniWorldBirdBest', { recep: 0, cansu: 0 }),
    get floor() { return this.height - 42; },
    pipeWidth() { return Math.min(106, 64 + Math.floor(this.score / 3) * 4); },
    gapSize() { return Math.max(104, 164 - this.score * 1.02 - Math.floor(this.score / 5) * 3); },
    get currentBest() { return Number(this.best[selectedCharacter]) || 0; },
    init() {
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.resize();
      window.addEventListener('resize', () => this.resize(), { passive: true });
      this.activeImage.src = characters.recep.src;
      this.activeImage.onerror = () => { this.activeImage.onerror = null; this.activeImage.src = characters.recep.fallback; };
      this.canvas.addEventListener('pointerdown', event => {
        event.preventDefault();
        if (this.state === 'playing') this.flap();
      });
      document.addEventListener('keydown', event => {
        if ((event.code === 'Space' || event.code === 'ArrowUp') && $('#birdGame').classList.contains('hidden') === false) {
          event.preventDefault();
          if (this.state === 'playing') this.flap();
          else if (this.state === 'paused') this.resume();
        }
      });
      $('#startBird').addEventListener('click', () => this.start());
      $('#overlayAction').addEventListener('click', () => {
        if (this.state === 'paused') this.resume();
        else this.start();
      });
      $('#birdAgain').addEventListener('click', () => this.start());
      $('#birdPause').addEventListener('click', () => this.state === 'paused' ? this.resume() : this.pause());
      $$('.character-choice').forEach(button => button.addEventListener('click', () => this.select(button.dataset.character)));
      this.updateBest();
      this.draw();
    },
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (this.dpr === dpr && this.canvas.width) return;
      this.dpr = dpr;
      this.canvas.width = this.width * dpr;
      this.canvas.height = this.height * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    },
    select(name) {
      selectedCharacter = characters[name] ? name : 'recep';
      $$('.character-choice').forEach(button => {
        const active = button.dataset.character === selectedCharacter;
        button.classList.toggle('selected', active);
        button.setAttribute('aria-pressed', String(active));
      });
      $('#selectedName').textContent = characters[selectedCharacter].name;
      this.activeImage = new Image();
      this.activeImage.src = characters[selectedCharacter].src;
      this.activeImage.onerror = () => { this.activeImage.onerror = null; this.activeImage.src = characters[selectedCharacter].fallback; };
      this.updateBest();
      if (this.state !== 'playing') this.draw();
    },
    updateBest() {
      $('#birdBest').textContent = this.currentBest;
      $('#gameBest').textContent = this.currentBest;
    },
    start() {
      if (this.raf) cancelAnimationFrame(this.raf);
      if (this.deathAudio) { this.deathAudio.pause(); this.deathAudio.currentTime = 0; }
      this.y = 276; this.velocity = 0; this.score = 0; this.speed = 2.7; this.pipes = [];
      this.pipeTimer = 0; this.lastTime = 0; this.state = 'playing'; this.running = true; this.paused = false;
      soundFx('start');
      $('#birdGame').classList.remove('hidden');
      $('#startBird').classList.add('hidden');
      $('#birdOverlay').classList.add('hidden');
      $('#birdAgain').classList.add('hidden');
      $('#birdScore').textContent = '0';
      $('#birdPause').textContent = 'Ⅱ';
      this.raf = requestAnimationFrame(time => this.loop(time));
    },
    stop(resetView = false) {
      this.running = false; this.paused = false;
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      if (resetView) {
        this.state = 'idle';
        $('#birdGame').classList.add('hidden');
        $('#startBird').classList.remove('hidden');
        this.draw();
      }
    },
    flap() { this.velocity = -7.1; soundFx('flap'); },
    pause() {
      if (this.state !== 'playing') return;
      this.state = 'paused'; this.running = false;
      if (this.raf) cancelAnimationFrame(this.raf);
      $('#birdPause').textContent = '▶';
      this.overlay('Mola zamanı', 'Hazır olunca devam et. Kanatlarını dinlendir!', 'Devam et');
    },
    resume() {
      if (this.state !== 'paused') return;
      this.state = 'playing'; this.running = true; this.paused = false; this.lastTime = 0;
      $('#birdOverlay').classList.add('hidden'); $('#birdPause').textContent = 'Ⅱ';
      this.raf = requestAnimationFrame(time => this.loop(time));
    },
    overlay(title, text, action) {
      $('#overlayTitle').textContent = title;
      $('#overlayText').textContent = text;
      $('#overlayAction').textContent = action;
      $('#birdOverlay').classList.remove('hidden');
    },
    loop(time) {
      if (!this.running || this.state !== 'playing') return;
      const delta = this.lastTime ? Math.min((time - this.lastTime) / 16.667, 2.2) : 1;
      this.lastTime = time;
      this.update(delta);
      this.draw();
      if (this.state === 'playing') this.raf = requestAnimationFrame(next => this.loop(next));
    },
    update(dt) {
      this.bobTime += dt;
      this.velocity += 0.39 * dt;
      this.y += this.velocity * dt;
      this.speed = Math.min(5.9, 2.7 + this.score * 0.075);
      this.pipeTimer += dt;
      if (this.pipeTimer > 99) {
        this.pipeTimer = 0;
        const gap = Math.max(104, this.gapSize() + (Math.random() - .5) * 12);
        const width = this.pipeWidth();
        const min = 100 + gap / 2;
        const max = this.floor - 62 - gap / 2;
        const center = min + Math.random() * Math.max(1, max - min);
        this.pipes.push({ x: this.width + 14, center, width, gap, scored: false });
      }
      this.pipes.forEach(pipe => {
        pipe.x -= this.speed * dt;
        if (!pipe.scored && pipe.x + pipe.width < this.x) {
          pipe.scored = true; this.score += 1;
          $('#birdScore').textContent = this.score;
          soundFx('score');
          if (this.score > this.currentBest) {
            this.best[selectedCharacter] = this.score;
            store.set('miniWorldBirdBest', this.best);
            this.updateBest();
          }
        }
      });
      this.pipes = this.pipes.filter(pipe => pipe.x > -75);
      const radius = 17;
      if (this.y - radius < 0 || this.y + radius > this.floor) return this.end();
      for (const pipe of this.pipes) {
        const xHit = this.x + radius > pipe.x && this.x - radius < pipe.x + pipe.width;
        if (xHit && (this.y - radius < pipe.center - pipe.gap / 2 || this.y + radius > pipe.center + pipe.gap / 2)) return this.end();
      }
    },
    end() {
      this.state = 'over'; this.running = false;
      soundFx('crash');
      this.playDeathVoice();
      $('#birdPause').textContent = 'Ⅱ';
      this.overlay(this.score ? 'Harika uçuş!' : 'Bir tur daha?', `Skorun ${this.score} · Rekorun ${this.currentBest}.`, 'Yeniden oyna');
      $('#birdAgain').classList.remove('hidden');
    },
    playDeathVoice() {
      if (!soundOn) return;
      try {
        this.deathAudio ||= new Audio('assets/flappy-death.m4a');
        this.deathAudio.pause(); this.deathAudio.currentTime = 0; this.deathAudio.volume = .95;
        const playback = this.deathAudio.play();
        if (playback?.catch) playback.catch(() => {});
      } catch { /* Browser audio support is optional; game over remains playable. */ }
    },
    draw() {
      if (!this.ctx) return;
      const ctx = this.ctx, w = this.width, h = this.height, floor = this.floor;
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#302448'); sky.addColorStop(.67, '#453760'); sky.addColorStop(1, '#5f4774');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff5d2';
      for (let i = 0; i < 19; i++) {
        const x = (i * 71 + 23) % w, y = (i * 97 + 31) % 260, r = i % 4 === 0 ? 1.7 : 1;
        ctx.globalAlpha = .35 + .25 * Math.sin(this.bobTime * .06 + i); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      this.cloud(ctx, 48, 104, .85); this.cloud(ctx, 265, 173, .66); this.cloud(ctx, 189, 69, .47);
      ctx.fillStyle = '#796389';
      ctx.beginPath(); ctx.moveTo(0, floor - 53); ctx.quadraticCurveTo(65, floor - 94, 132, floor - 51); ctx.quadraticCurveTo(244, floor - 106, w, floor - 47); ctx.lineTo(w, floor); ctx.lineTo(0, floor); ctx.fill();
      this.pipes.forEach(pipe => this.drawPipe(ctx, pipe, floor));
      ctx.fillStyle = '#bba3c7'; ctx.fillRect(0, floor, w, 7);
      ctx.fillStyle = '#78618a'; ctx.fillRect(0, floor + 7, w, h - floor - 7);
      ctx.fillStyle = '#9479a4';
      const offset = this.state === 'playing' ? (this.bobTime * this.speed * 1.5) % 28 : 0;
      for (let x = -offset; x < w; x += 28) { ctx.fillRect(x, floor + 16, 14, 3); ctx.fillRect(x + 13, floor + 28, 9, 3); }
      this.drawBird(ctx);
    },
    cloud(ctx, x, y, scale) {
      ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.fillStyle = '#ffffff16';
      ctx.beginPath(); ctx.arc(0, 7, 13, 0, Math.PI * 2); ctx.arc(14, 0, 18, 0, Math.PI * 2); ctx.arc(34, 7, 13, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    },
    drawPipe(ctx, pipe, floor) {
      const gapTop = pipe.center - pipe.gap / 2, gapBottom = pipe.center + pipe.gap / 2, width = pipe.width;
      const cap = Math.min(64, width), gradient = ctx.createLinearGradient(pipe.x, 0, pipe.x + width, 0);
      gradient.addColorStop(0, '#36a98e'); gradient.addColorStop(.22, '#69e0ba'); gradient.addColorStop(.78, '#54d0ab'); gradient.addColorStop(1, '#248a79');
      ctx.fillStyle = gradient; ctx.strokeStyle = '#a8ffe1'; ctx.lineWidth = 2;
      ctx.fillRect(pipe.x + 5, 0, width - 10, gapTop - 20); ctx.strokeRect(pipe.x + 5, -2, width - 10, gapTop - 18);
      ctx.fillRect(pipe.x, gapTop - 25, width, 25); ctx.strokeRect(pipe.x, gapTop - 25, width, 25);
      ctx.fillRect(pipe.x + 5, gapBottom + 20, width - 10, floor - gapBottom - 20); ctx.strokeRect(pipe.x + 5, gapBottom + 20, width - 10, floor - gapBottom - 20);
      ctx.fillRect(pipe.x, gapBottom, width, 25); ctx.strokeRect(pipe.x, gapBottom, width, 25);
      ctx.fillStyle = '#ffffff34'; ctx.fillRect(pipe.x + 12, 0, 5, Math.max(0, gapTop - 27)); ctx.fillRect(pipe.x + 12, gapBottom + 28, 5, Math.max(0, floor - gapBottom - 28));
    },
    drawBird(ctx) {
      const y = this.state === 'playing' ? this.y : this.y + Math.sin(this.bobTime * .04) * 5;
      const tilt = this.state === 'playing' ? Math.max(-.45, Math.min(.6, this.velocity * .055)) : -.08;
      ctx.save(); ctx.translate(this.x, y); ctx.rotate(tilt);
      // Small cartoon body, round wing and beak; portrait is clipped to a circle without distortion.
      ctx.fillStyle = '#ffcb78'; ctx.strokeStyle = '#fff0b3'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, 24, 20, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f19b58'; ctx.beginPath(); ctx.ellipse(-8, 7 + Math.sin(this.bobTime * .3) * 2, 8, 5, -.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fa875f'; ctx.beginPath(); ctx.moveTo(20, -1); ctx.lineTo(33, 4); ctx.lineTo(20, 9); ctx.closePath(); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(-1, -3, 15, 0, Math.PI * 2); ctx.clip();
      if (this.activeImage.complete && this.activeImage.naturalWidth) this.drawCover(ctx, this.activeImage, -16, -18, 30, 30);
      else { ctx.fillStyle = '#bc8b78'; ctx.fillRect(-16, -18, 30, 30); ctx.fillStyle = '#ffe2cf'; ctx.font = 'bold 14px sans-serif'; ctx.fillText(selectedCharacter === 'recep' ? 'R' : 'C', -6, 2); }
      ctx.restore();
      ctx.strokeStyle = '#fff0d3'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(-1, -3, 15, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(12, -10, 5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#2f1a39'; ctx.beginPath(); ctx.arc(13, -10, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },
    drawCover(ctx, image, x, y, width, height) {
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const sw = width / scale, sh = height / scale;
      const sy = Math.max(0, Math.min(image.naturalHeight - sh, image.naturalHeight * .12));
      ctx.drawImage(image, (image.naturalWidth - sw) / 2, sy, sw, sh, x, y, width, height);
    }
  };
  bird.init();
  $('#birdSound').addEventListener('click', () => { soundOn = !soundOn; store.set('miniWorldSoundV2', soundOn); syncSoundButtons(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && bird.state === 'playing') bird.pause();
    if (document.hidden && rescue.phase === 'playing') rescue.pause();
  });

  const greetings = [
    'Cansu geldi! Recep bugün biraz zorlanacak. 😄',
    'Cansu sahnede! Recep, gıdıklanma testine hazır mısın? ✨',
    'Dikkat Recep: Cansu kahkaha modunu açtı! 💜'
  ];
  function greetCansu() { $('#welcomeMessage').textContent = greetings[Math.floor(Math.random() * greetings.length)]; }

  const funnyMessages = [
    'Recep: Ben bunu beklemiyordum! 😳', 'Bu köpük sopa fazla komik! 🫧', 'Recep’in kahkaha kalkanı çatırdıyor! 😄',
    'Cansu puan tablosuna bir yıldız daha ekledi! ⭐', 'Recep kısa bir dans molası istiyor! 🕺', 'Oyun dünyasının en tatlı rekabeti! 💜',
    'Recep: Rövanş hakkımı saklı tutuyorum! 😆', 'Tokmak pamuk kadar yumuşak, kahkaha kocaman! ☁️', 'Kahkaha seviyesi: tavan! 🎉'
  ];
  const bursts = {
    glove: ['POF!', 'BOP!', 'PİNG!', 'ŞAP!'], foam: ['PÜF!', 'FOŞ!', 'PONK!', 'VUP!'], hammer: ['TIK!', 'DONG!', 'TONG!', 'TING!'],
    pillow: ['PFFFT!', 'YUMUŞ!', 'FLOP!', 'PONF!'], bubble: ['BLUP!', 'PLOP!', 'BUL!', 'PIT!'], feather: ['GIDIK!', 'FIS!', 'HİHİ!', 'PIRT!']
  };
  const toolIcons = { glove: '🥊', foam: '🪄', hammer: '🔨', pillow: '🛏️', bubble: '🫧', feather: '🪶' };
  const toolMessages = { glove: 'Lastik el zıplamaya hazır!', foam: 'Yumuşacık köpük sopası hazır!', hammer: 'Oyuncak tokmak: minik bir TIK!', pillow: 'Yastık yumuşacık, kahkaha gürültülü!', bubble: 'Baloncuk makinesi köpürmeye hazır!', feather: 'Gıdık tüyüyle minik bir şaka geliyor!' };
  const particles = ['✦', '★', '♡', '✧', '☁', '💫', '♪'];
  let bonkCount = Math.max(0, Number(store.get('miniWorldBonks', 0)) || 0);
  let selectedTool = 'glove';
  let energy = 100;
  let energyTimer = 0;
  let ringSceneToken = 0;
  let impactLoad = 0;
  let castSide = 'left';
  let loveLinePlayed = false;
  let voicePlayer = null;
  let voiceBusy = false;
  const recordedVoices = {
    funny: [
      { src: 'assets/benidov-kayit-1.m4a', name: 'Kayıt 1' },
      { src: 'assets/benidov-kayit-2.m4a', name: 'Kayıt 2' },
      { src: 'assets/benidov-vurma.m4a', name: 'A vurma acıyor artık' }
    ],
    love: [
      { src: 'assets/benidov-omrum.m4a', name: 'Ömrümmm' },
      { src: 'assets/benidov-yavrum.m4a', name: 'Yavrumm' }
    ]
  };
  const character = $('#character');
  const stage = $('#bonkStage');
  const boxingRing = document.createElement('div');
  boxingRing.classList.add('boxing-ring'); boxingRing.setAttribute('aria-hidden', 'true');
  boxingRing.innerHTML = '<svg viewBox="0 0 560 250" role="presentation"><defs><linearGradient id="ringMat" x2="0" y2="1"><stop stop-color="#cb8ba9"/><stop offset="1" stop-color="#74466c"/></linearGradient><linearGradient id="ringRope" x2="0" y2="1"><stop stop-color="#fff0f6"/><stop offset=".5" stop-color="#e997bf"/><stop offset="1" stop-color="#a95f8e"/></linearGradient></defs><ellipse cx="280" cy="222" rx="249" ry="18" fill="#100d1d" opacity=".6"/><path d="M77 132h406l50 94H27z" fill="#39273f" stroke="#f3b1d1" stroke-width="5"/><path d="M96 145h368l38 67H59z" fill="url(#ringMat)" stroke="#ffe0ed" stroke-opacity=".55" stroke-width="3"/><path d="M180 144 146 212m228-68 37 68" stroke="#f6d5e4" stroke-opacity=".3" stroke-width="3"/><path d="M76 61v133M484 61v133M28 30v174M532 30v174" stroke="#443046" stroke-width="13" stroke-linecap="round"/><path d="M65 78q209 18 430 0M50 111q230 23 460 0M35 146q243 26 490 0" fill="none" stroke="url(#ringRope)" stroke-width="7" stroke-linecap="round"/><path d="M59 65v93m442-93v93M21 35v97m518-97v97" stroke="#ffc8df" stroke-width="17" stroke-linecap="round"/><path d="M59 81h-9m451 0h9M21 48h-9m527 0h9" stroke="#fff1f7" stroke-opacity=".8" stroke-width="3"/></svg>';
  stage.appendChild(boxingRing);
  const ringLabel = document.createElement('span'); ringLabel.id = 'ringLabel'; ringLabel.classList.add('ring-round-label'); ringLabel.textContent = 'RAUNT'; stage.appendChild(ringLabel);
  const castOverlay = document.createElement('svg');
  castOverlay.classList.add('injury-casts'); castOverlay.setAttribute('viewBox', '0 0 140 145'); castOverlay.setAttribute('aria-hidden', 'true');
  castOverlay.innerHTML = '<defs><linearGradient id="gauze" x2="0" y2="1"><stop stop-color="#fffefa"/><stop offset=".48" stop-color="#e9e4dc"/><stop offset="1" stop-color="#cfc9c4"/></linearGradient><linearGradient id="gauzeShade" x2="1" y2="0"><stop stop-color="#827b80"/><stop offset=".3" stop-color="#f7f4ef"/><stop offset=".72" stop-color="#ded9d1"/><stop offset="1" stop-color="#777178"/></linearGradient></defs><g class="cast-arm-left"><path d="M31 78 39 84" stroke="#504955" stroke-width="17" stroke-linecap="round"/><path d="M31 78 39 84" stroke="url(#gauze)" stroke-width="13" stroke-linecap="round"/><path d="M30 81l6-8m-2 12 6-8m-2 12 6-8" stroke="#9d9595" stroke-opacity=".72" stroke-width="1.5"/><path d="M32 79 40 85" stroke="#fff" stroke-opacity=".7" stroke-width="1.4"/></g><g class="cast-arm-right"><path d="M109 84 101 78" stroke="#504955" stroke-width="17" stroke-linecap="round"/><path d="M109 84 101 78" stroke="url(#gauze)" stroke-width="13" stroke-linecap="round"/><path d="M112 81l-6-8m10 4-6-8m10 4-6-8" stroke="#9d9595" stroke-opacity=".72" stroke-width="1.5"/><path d="M110 82 102 76" stroke="#fff" stroke-opacity=".7" stroke-width="1.4"/></g><g class="cast-leg-left"><path d="M43 126 53 116" stroke="#504955" stroke-width="19" stroke-linecap="round"/><path d="M43 126 53 116" stroke="url(#gauzeShade)" stroke-width="15" stroke-linecap="round"/><path d="M41 123l7 6m-4-12 7 6m-4-12 7 6" stroke="#9d9595" stroke-opacity=".72" stroke-width="1.6"/></g><g class="cast-leg-right"><path d="M87 116 97 126" stroke="#504955" stroke-width="19" stroke-linecap="round"/><path d="M87 116 97 126" stroke="url(#gauzeShade)" stroke-width="15" stroke-linecap="round"/><path d="M85 119l7-6m-1 12 7-6m-1 12 7-6" stroke="#9d9595" stroke-opacity=".72" stroke-width="1.6"/></g><g class="cast-hand-left"><path d="M19 65q-8 1-7 8 1 7 10 6l8-7-6-7z" fill="url(#gauze)" stroke="#615965" stroke-width="2"/><path d="m15 69 9 5m-10-1 8 5" stroke="#aaa2a0" stroke-width="1.5"/></g><g class="cast-hand-right"><path d="M121 65q8 1 7 8-1 7-10 6l-8-7 6-7z" fill="url(#gauze)" stroke="#615965" stroke-width="2"/><path d="m125 69-9 5m10-1-8 5" stroke="#aaa2a0" stroke-width="1.5"/></g><g class="cast-foot-left"><path d="M25 128q8-6 17 0l3 8q-9 5-21 1z" fill="url(#gauze)" stroke="#615965" stroke-width="2"/><path d="m29 128 1 10m5-10 1 10m5-8 1 7" stroke="#aaa2a0" stroke-width="1.4"/></g><g class="cast-foot-right"><path d="M95 128q8-6 17 0l3 8q-9 5-21 1z" fill="url(#gauze)" stroke="#615965" stroke-width="2"/><path d="m99 128 1 10m5-10 1 10m5-8 1 7" stroke="#aaa2a0" stroke-width="1.4"/></g>';
  character.appendChild(castOverlay);

  function updateBonkCount() { $('#bonkCount').textContent = bonkCount; }
  function renderEnergy() { $('#energyFill').style.width = `${Math.round(energy)}%`; }
  function renderImpactCasts() {
    character.dataset.castSide = castSide;
    character.classList.toggle('has-arm-cast', impactLoad >= 50);
    character.classList.toggle('has-leg-cast', impactLoad >= 70);
    character.classList.toggle('has-extremity-casts', impactLoad >= 90);
  }
  function recoverImpact() {
    if (impactLoad <= 0) return;
    impactLoad = Math.max(0, impactLoad - .30);
    renderImpactCasts();
  }
  function stopRecordedVoice() {
    if (!voicePlayer) return;
    voicePlayer.pause(); voicePlayer.currentTime = 0; voiceBusy = false;
  }
  function playRecordedVoice(kind) {
    if (!soundOn || (kind === 'love' && loveLinePlayed) || (voiceBusy && kind !== 'love')) return;
    if (voiceBusy && kind === 'love') { voicePlayer.pause(); voiceBusy = false; }
    const choices = recordedVoices[kind];
    const clip = choices[Math.floor(Math.random() * choices.length)];
    try {
      voicePlayer ||= new Audio(); voicePlayer.pause(); voicePlayer.src = clip.src; voicePlayer.preload = 'auto';
      voicePlayer.currentTime = 0; voicePlayer.volume = .9; voiceBusy = true;
      voicePlayer.onended = () => { voiceBusy = false; };
      voicePlayer.onerror = () => { voiceBusy = false; $('#voiceStatus').textContent = `Ses kaydı açılamadı: ${clip.name}`; };
      const playback = voicePlayer.play();
      if (playback?.catch) playback.catch(() => { voiceBusy = false; });
      if (kind === 'love') loveLinePlayed = true;
      $('#voiceStatus').textContent = `🔊 Çalan kayıt: ${clip.name}`;
    } catch {
      voiceBusy = false; $('#voiceStatus').textContent = 'Ses kaydı bu tarayıcıda çalınamadı.';
    }
  }
  updateBonkCount(); renderEnergy();
  $$('.tool').forEach(button => button.addEventListener('click', () => {
    selectedTool = button.dataset.tool;
    $$('.tool').forEach(tool => {
      const active = tool === button;
      tool.classList.toggle('selected', active); tool.setAttribute('aria-pressed', String(active));
    });
    $('#stageMessage').textContent = toolMessages[selectedTool] || 'Dokun da kahkaha başlasın!';
    $('#impactTool').textContent = toolIcons[selectedTool]; stage.dataset.tool = selectedTool;
  }));

  function playPop() {
    if (!soundOn) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audioContext ||= new Audio();
      if (audioContext.state === 'suspended') audioContext.resume();
      const now = audioContext.currentTime;
      const sweep = (from, to, start, length, volume, type = 'sine') => {
        const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
        oscillator.type = type; oscillator.frequency.setValueAtTime(from, now + start);
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, to), now + start + length);
        gain.gain.setValueAtTime(.001, now + start); gain.gain.linearRampToValueAtTime(volume, now + start + .012);
        gain.gain.exponentialRampToValueAtTime(.001, now + start + length);
        oscillator.connect(gain); gain.connect(audioContext.destination);
        oscillator.start(now + start); oscillator.stop(now + start + length + .02);
      };
      const puff = (start, length, volume) => {
        const size = Math.ceil(audioContext.sampleRate * length), buffer = audioContext.createBuffer(1, size, audioContext.sampleRate);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < size; i++) channel[i] = (Math.random() * 2 - 1) * (1 - i / size);
        const source = audioContext.createBufferSource(), gain = audioContext.createGain(); source.buffer = buffer;
        gain.gain.setValueAtTime(volume, now + start); gain.gain.exponentialRampToValueAtTime(.001, now + start + length);
        source.connect(gain); gain.connect(audioContext.destination); source.start(now + start); source.stop(now + start + length);
      };
      if (selectedTool === 'glove') {
        // Rubber chicken squeak + soft cartoon pop.
        sweep(1120, 470, 0, .11, .12, 'sine'); sweep(210, 62, .025, .14, .15, 'triangle'); puff(.018, .045, .08);
      } else if (selectedTool === 'foam') {
        // Fluffy air puff followed by a pair of silly bubble notes.
        puff(0, .18, .12); sweep(520, 760, .04, .12, .1, 'sine'); sweep(760, 390, .15, .17, .09, 'sine');
      } else if (selectedTool === 'hammer') {
        // Toy mallet: a little descending whistle and a springy boing.
        sweep(940, 360, 0, .12, .1, 'sine'); sweep(145, 520, .06, .12, .14, 'triangle');
        sweep(520, 105, .18, .2, .13, 'sine'); sweep(300, 85, .23, .16, .07, 'triangle');
      } else if (selectedTool === 'pillow') {
        puff(0, .2, .16); sweep(260, 180, .05, .23, .1, 'sine'); sweep(420, 280, .12, .19, .08, 'triangle');
      } else if (selectedTool === 'bubble') {
        sweep(430, 820, 0, .12, .11, 'sine'); sweep(650, 1060, .09, .14, .09, 'sine'); sweep(980, 460, .2, .18, .08, 'sine');
      } else {
        puff(0, .13, .07); sweep(1280, 720, .01, .08, .08, 'sine'); sweep(780, 1180, .11, .12, .09, 'triangle'); sweep(1180, 620, .22, .15, .07, 'sine');
      }
    } catch { /* Sound stays optional when audio is unavailable. */ }
  }

  function makeParticles() {
    const layer = $('#particles');
    for (let i = 0; i < 7; i++) {
      const particle = document.createElement('span'); particle.className = 'particle';
      particle.textContent = particles[Math.floor(Math.random() * particles.length)];
      const angle = Math.PI * 2 * i / 7 + Math.random() * .35, distance = 65 + Math.random() * 56;
      particle.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
      particle.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
      particle.style.setProperty('--rot', `${Math.round(Math.random() * 160 - 80)}deg`);
      layer.appendChild(particle); particle.addEventListener('animationend', () => particle.remove(), { once: true });
    }
  }

  function bonk(event) {
    event.preventDefault();
    bonkCount += 1; store.set('miniWorldBonks', bonkCount); updateBonkCount();
    if (impactLoad < 48) castSide = bonkCount % 2 ? 'left' : 'right';
    impactLoad = Math.min(100, impactLoad + 22); renderImpactCasts();
    energy = Math.max(12, energy - 5); renderEnergy();
    character.classList.remove('bonked'); void character.offsetWidth; character.classList.add('bonked');
    character.classList.toggle('cartoon-bruised', energy <= 60);
    character.classList.toggle('expression-crying', energy <= 35);
    const ringMilestone = bonkCount % 10 === 0 || bonkCount % 25 === 0;
    if (ringMilestone) {
      character.classList.remove('ring-entry'); stage.classList.remove('boxing-round', 'stage-party'); void character.offsetWidth;
      character.classList.add('ring-entry'); stage.classList.add('boxing-round', 'stage-party');
      ringLabel.textContent = `RAUNT ${Math.ceil(bonkCount / 10)} · RINGDE!`;
      const token = ++ringSceneToken;
      window.setTimeout(() => { if (token === ringSceneToken) { character.classList.remove('ring-entry'); stage.classList.remove('boxing-round', 'stage-party'); } }, 2400);
    }
    const burst = $('#comicBurst'); burst.innerHTML = `<span>${bursts[selectedTool][Math.floor(Math.random() * bursts[selectedTool].length)]}</span>`;
    burst.classList.remove('show'); void burst.offsetWidth; burst.classList.add('show');
    const toolVisual = $('#impactTool'); toolVisual.classList.remove('tool-swing'); void toolVisual.offsetWidth; toolVisual.classList.add('tool-swing');
    makeParticles(); playPop();
    if (navigator.vibrate) navigator.vibrate(24);
    const milestone = ringMilestone ? `${bonkCount}. dokunuş! Ring zili çaldı, Recep ringde!` : funnyMessages[Math.floor(Math.random() * funnyMessages.length)];
    if (energy <= 20) {
      $('#stageMessage').textContent = 'Recep: Cansu, seni seviyorum! 💜';
      playRecordedVoice('love');
    } else {
      $('#stageMessage').textContent = milestone;
      if (Math.random() <= .5) playRecordedVoice('funny');
    }
  }
  stage.addEventListener('pointerdown', bonk);
  character.addEventListener('animationend', event => { if (event.animationName.startsWith('bonk')) character.classList.remove('bonked'); });
  $('#soundToggle').addEventListener('click', event => {
    soundOn = !soundOn; store.set('miniWorldSoundV2', soundOn);
    if (!soundOn) stopRecordedVoice();
    syncSoundButtons();
  });
  syncSoundButtons();
  $('#resetBonk').addEventListener('click', () => {
    bonkCount = 0; store.set('miniWorldBonks', bonkCount); updateBonkCount(); energy = 100; impactLoad = 0; loveLinePlayed = false; stopRecordedVoice(); renderEnergy(); renderImpactCasts();
    character.classList.remove('cartoon-bruised', 'expression-crying', 'ring-entry');
    stage.classList.remove('boxing-round', 'stage-party');
    ringSceneToken++;
    $('#stageMessage').textContent = 'Sayaç sıfırlandı! Yeni kahkahalara hazırız.';
    $('#comicBurst').classList.remove('show'); $('#particles').replaceChildren();
  });

  const platformLevels = [
    { name: 'Gül Bahçesi', title: 'Bölüm 1 · Gül Bahçesi', icon: '🌷', story: 'Cansu pikniğe giderken gizemli bir mektup buldu! Rüzgâr onu Gül Bahçesi’nin öte yanına uçurdu. Recep, üç kayıp kalbi toplayıp Cansu’ya yetişmeli.', sky: ['#91d7ee', '#e8c5fa'], hill: '#8a76bf', ground: '#5eaf72', width: 1580, finish: 1480,
      platforms: [[0,400,290,80],[370,400,320,80],[760,400,300,80],[1130,400,450,80],[150,326,125,18],[455,300,140,18],[625,350,90,18],[840,292,150,18],[1040,340,120,18],[1260,292,110,18]],
      hearts: [[210,290],[520,263],[1010,302]], hazards: [{x:535,min:430,max:650,speed:1.25},{x:900,min:810,max:1030,speed:1.5}], checkpoint: 760 },
    { name: 'Pamuk Bulutlar', title: 'Bölüm 2 · Pamuk Bulutlar', icon: '☁️', story: 'Gül Bahçesi’nden gelen izler gökyüzündeki Pamuk Bulutlar’a çıkıyor. Cansu, bulut treninin son durağında bekliyor. Zıpla, yıldız kalpleri topla ve pofuduk jellerin arasından geç!', sky: ['#8caff4', '#f4c9e8'], hill: '#7775bd', ground: '#6aa7c9', width: 1770, finish: 1660,
      platforms: [[0,400,245,80],[330,400,330,80],[755,400,285,80],[1130,400,260,80],[1450,400,320,80],[110,326,130,18],[385,306,145,18],[565,350,120,18],[790,292,145,18],[1000,338,130,18],[1190,288,145,18],[1400,340,120,18],[1530,288,115,18]],
      hearts: [[175,292],[850,257],[1330,252]], hazards: [{x:440,min:350,max:620,speed:1.65},{x:915,min:790,max:1020,speed:1.8},{x:1510,min:1470,max:1610,speed:1.4}], checkpoint: 1130 },
    { name: 'Ay Işığı Şatosu', title: 'Bölüm 3 · Ay Işığı Şatosu', icon: '🌙', story: 'Son iz, Ay Işığı Şatosu’nun tepesindeki kalbe ait! Recep en yüksek kuleye tırmanmalı. Bu bölümde bolca zıpla; Cansu ile büyük buluşma çok yakın!', sky: ['#35285d', '#a46ea8'], hill: '#594676', ground: '#92649c', width: 2030, finish: 1915,
      platforms: [[0,400,280,80],[380,400,300,80],[780,400,320,80],[1200,400,310,80],[1600,400,430,80],[150,330,130,18],[405,292,145,18],[590,345,125,18],[810,296,145,18],[990,338,130,18],[1220,285,145,18],[1400,335,125,18],[1630,285,135,18],[1800,330,110,18]],
      hearts: [[220,294],[920,258],[1700,247]], hazards: [{x:465,min:390,max:625,speed:1.9},{x:920,min:820,max:1060,speed:2.05},{x:1680,min:1610,max:1830,speed:2.1}], checkpoint: 1200 }
  ];
  const platformScenes = [
    [
      { speaker: 'ANLATICI', text: 'Bir bahar sabahı Cansu’nun piknik mektubunu rüzgâr alıp Gül Bahçesi’ne uçurdu.' },
      { speaker: 'CANSU', text: 'Recep! Mektubum ve üç sihirli kalp bahçeye dağıldı. Bana ulaşabilir misin?' },
      { speaker: 'RECEP', text: 'Geliyorum Cansu! Zıplayıp kalpleri toplayacağım. Şu pofuduk jeller de kim?' }
    ],
    [
      { speaker: 'ANLATICI', text: 'Son kalp, ikiliyi pamuk bulutların üstündeki eski bulut trenine götürdü.' },
      { speaker: 'CANSU', text: 'Bulut peronundayım! Jeller her zıpladığında yolumuzu kesiyor, dikkat et!' },
      { speaker: 'RECEP', text: 'Merak etme! Zamanlamamı ayarlayıp üstlerinden hoplayacağım.' }
    ],
    [
      { speaker: 'ANLATICI', text: 'Tren, ay ışığıyla parlayan şatonun önünde durdu. Son üç kalp kulede saklıydı.' },
      { speaker: 'CANSU', text: 'Recep, oradasın! En üst platformda buluşalım. Sana inanıyorum!' },
      { speaker: 'RECEP', text: 'Bu son zıplayışlar sana, Cansu! Birlikte her macerayı aşarız!' }
    ]
  ];
  const finaleScene = [
    { speaker: 'CANSU', text: 'Başardın Recep! Üç bölüm boyunca kalpleri ve cesaretini topladın.' },
    { speaker: 'RECEP', text: 'Seni bulmak için her buluta, her platforma zıplardım. Seni seviyorum!' },
    { speaker: 'ANLATICI', text: 'Ve böylece iki kahraman gün batımında eve döndü. Macera tamamlandı!' }
  ];
  const checkpointScenes = [
    [
      { speaker: 'CANSU', text: 'Bahçenin yarısını geçtin! Son kalp çeşmenin yanındaki platformda.' },
      { speaker: 'RECEP', text: 'Jellerin hoplama ritmini çözdüm. Biraz daha zıplayıp sana geliyorum!' }
    ],
    [
      { speaker: 'CANSU', text: 'Bulut peronuna ulaştın! Son kalp trenin hemen ilerisinde parlıyor.' },
      { speaker: 'RECEP', text: 'Bulutlar sallansa da yolumdan dönmem. Buluşmaya az kaldı!' }
    ],
    [
      { speaker: 'CANSU', text: 'Şatonun son kulesindeyim! Birlikte gün batımını izleyeceğiz.' },
      { speaker: 'RECEP', text: 'Son kalbi alıp geliyorum. Bu maceranın en güzel ödülü sensin!' }
    ]
  ];

  const rescue = {
    canvas: $('#platformCanvas'), ctx: null, width: 800, height: 450, dpr: 0, raf: 0, lastTime: 0,
    levelIndex: 0, phase: 'intro', running: false, camera: 0, score: 0, lives: 3, collected: new Set(), sceneIndex: 0, sceneLines: [], storyHeading: '',
    player: { x: 54, y: 330, w: 38, h: 58, vy: 0, face: 1, grounded: false, invulnerable: 0 },
    input: { dir: 0, tapDir: 0, tapFrames: 0, dirStartedAt: 0, keyStartedAt: 0, pointerId: null, jump: false }, hazards: [], messageTimer: 0, checkpointSceneSeen: false, checkpointDialogue: [],
    get level() { return platformLevels[this.levelIndex]; },
    init() {
      this.ctx = this.canvas.getContext('2d', { alpha: false }); this.resize();
      window.addEventListener('resize', () => this.resize(), { passive: true });
      this.canvas.addEventListener('pointerdown', event => { if (this.phase === 'playing') { event.preventDefault(); this.jump(); } });
      document.addEventListener('keydown', event => this.keyDown(event));
      document.addEventListener('keyup', event => this.keyUp(event));
      document.addEventListener('pointerup', event => this.endPointerMove(event));
      document.addEventListener('pointercancel', event => this.endPointerMove(event, true));
      $$('[data-platform-dir]').forEach(button => {
        const setDirection = event => {
          event.preventDefault();
          if (this.input.pointerId !== null) return;
          this.input.pointerId = event.pointerId ?? -1;
          this.input.dirStartedAt = performance.now(); this.input.tapFrames = 0;
          this.input.dir = Number(button.dataset.platformDir);
          try { if (event.pointerId !== undefined) button.setPointerCapture(event.pointerId); } catch { /* Touch capture is an optional browser enhancement. */ }
        };
        button.addEventListener('pointerdown', setDirection);
        button.addEventListener('pointerup', event => this.endPointerMove(event));
        button.addEventListener('pointercancel', event => this.endPointerMove(event, true));
      });
      $('#jumpButton').addEventListener('pointerdown', event => { event.preventDefault(); this.jump(); });
      $('#platformAction').addEventListener('click', () => this.action());
      $('#resetRescue').addEventListener('click', () => this.resetLevel());
      $('#rescueSound').addEventListener('click', () => { soundOn = !soundOn; store.set('miniWorldSoundV2', soundOn); syncSoundButtons(); });
      this.setStory(); this.updateHud(); this.draw();
    },
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (this.dpr === dpr && this.canvas.width) return;
      this.dpr = dpr; this.canvas.width = this.width * dpr; this.canvas.height = this.height * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); this.draw();
    },
    keyDown(event) {
      if (!$('#rescueScreen').classList.contains('active')) return;
      const key = event.key.toLowerCase();
      if (['arrowleft','a'].includes(key)) { event.preventDefault(); if (!event.repeat) this.input.keyStartedAt = performance.now(); this.input.dir = -1; }
      else if (['arrowright','d'].includes(key)) { event.preventDefault(); if (!event.repeat) this.input.keyStartedAt = performance.now(); this.input.dir = 1; }
      else if (['arrowup','w',' '].includes(key)) { event.preventDefault(); this.jump(); }
      else if (key === 'escape' && this.phase === 'playing') this.pause();
    },
    keyUp(event) {
      if (['arrowleft','arrowright','a','d'].includes(event.key.toLowerCase())) {
        const direction = this.input.dir; this.input.dir = 0;
        if (direction && performance.now() - this.input.keyStartedAt < 220) { this.input.tapDir = direction; this.input.tapFrames = 34; }
      }
    },
    endPointerMove(event, cancelled = false) {
      if (this.input.pointerId === null) return;
      if (event.pointerId !== undefined && this.input.pointerId !== -1 && event.pointerId !== this.input.pointerId) return;
      const direction = this.input.dir;
      const pressedFor = performance.now() - this.input.dirStartedAt;
      this.input.dir = 0; this.input.pointerId = null;
      if (!cancelled && direction && pressedFor < 220) { this.input.tapDir = direction; this.input.tapFrames = 34; }
    },
    setStory() {
      const final = this.phase === 'win';
      this.sceneLines = final ? finaleScene : platformScenes[this.levelIndex]; this.sceneIndex = 0;
      $('#platformStoryIcon').textContent = final ? '💞' : this.level.icon;
      $('#platformStoryTitle').textContent = final ? 'Mutlu son!' : this.storyHeading || this.level.title;
      this.storyHeading = '';
      $('#platformStoryText').textContent = final ? `Üç bölümü de geçtin! Toplam yıldız puanın: ${this.score}.` : 'Koş, zıpla, üç kalbi bul ve Cansu’ya giden yolu aç. Hikâyeyi düğmeyle ilerlet!';
      this.renderCutscene();
      $('#platformOverlay').classList.remove('hidden');
    },
    renderCutscene() {
      const line = this.sceneLines[this.sceneIndex] || { speaker: 'ANLATICI', text: '' };
      $('#cutsceneSpeaker').textContent = line.speaker;
      $('#cutsceneLine').textContent = line.text;
      $('#recepCutscene').classList.toggle('speaking', line.speaker === 'RECEP' || line.speaker === 'ANLATICI');
      $('#cansuCutscene').classList.toggle('speaking', line.speaker === 'CANSU' || line.speaker === 'ANLATICI');
      $('#cutsceneDots').replaceChildren();
      this.sceneLines.forEach((_, index) => {
        const dot = document.createElement('i'); if (index === this.sceneIndex) dot.classList.add('active');
        $('#cutsceneDots').appendChild(dot);
      });
      const final = this.phase === 'win';
      const step = `${this.sceneIndex + 1}/${this.sceneLines.length}`;
      $('#platformAction').textContent = final ? (this.sceneIndex === this.sceneLines.length - 1 ? 'Yeniden oyna' : `Sonraki · ${step}`) : (this.sceneIndex === this.sceneLines.length - 1 ? 'Bölüme başla!' : `Sonraki · ${step}`);
    },
    action() {
      if (this.phase === 'paused') { this.phase = 'playing'; this.running = true; this.lastTime = 0; $('#platformOverlay').classList.add('hidden'); this.raf = requestAnimationFrame(t => this.loop(t)); return; }
      if (this.sceneIndex < this.sceneLines.length - 1) { this.sceneIndex++; this.renderCutscene(); return; }
      if (this.phase === 'win') { this.levelIndex = 0; this.score = 0; this.lives = 3; this.phase = 'intro'; this.setStory(); return; }
      this.startLevel();
    },
    startLevel() {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.player = { x: 54, y: 330, w: 38, h: 58, vy: 0, face: 1, grounded: false, invulnerable: 0 };
      this.camera = 0; this.collected.clear(); this.input.dir = 0; this.input.tapDir = 0; this.input.tapFrames = 0; this.input.pointerId = null; this.input.jump = false;
      this.hazards = this.level.hazards.map((h, index) => ({...h, dir: 1, alive: true, y: 365, baseY: 365, vy: 0, hopTimer: 36 + index * 29, hopInterval: 112 - this.levelIndex * 16 + index * 8, hue: (index * 35 + this.levelIndex * 24) % 360}));
      this.checkpoint = 0; this.checkpointSceneSeen = false; this.checkpointDialogue = [];
      this.phase = 'playing'; this.running = true; this.lastTime = 0; this.messageTimer = 0;
      $('#platformLevel').textContent = `BÖLÜM ${this.levelIndex + 1} · ${this.level.name}`;
      $('#platformOverlay').classList.add('hidden'); this.updateHud(); soundFx('start');
      this.raf = requestAnimationFrame(t => this.loop(t));
    },
    resetLevel() { this.phase = 'intro'; this.running = false; if (this.raf) cancelAnimationFrame(this.raf); this.setStory(); },
    pause() {
      if (this.phase !== 'playing') return;
      this.phase = 'paused'; this.running = false; if (this.raf) cancelAnimationFrame(this.raf);
      this.input.dir = 0; this.input.tapDir = 0; this.input.tapFrames = 0; this.input.pointerId = null;
      $('#platformStoryIcon').textContent = '⏸️'; $('#platformStoryTitle').textContent = 'Bir nefes molası';
      $('#platformStoryText').textContent = 'Macera seni bekliyor; hazır olunca devam et.';
      this.sceneLines = [{ speaker: 'RECEP', text: 'Cansu, kısa bir nefes molası veriyorum; hemen döneceğim!' }]; this.sceneIndex = 0; this.renderCutscene(); this.setActionText('Devam et');
    },
    setActionText(text) { $('#platformAction').textContent = text; $('#platformOverlay').classList.remove('hidden'); },
    stop() { if (this.phase === 'playing') this.pause(); },
    jump() {
      if (this.phase !== 'playing') return;
      if (this.player.grounded) { this.player.vy = -11.1; this.player.grounded = false; soundFx('jump'); }
    },
    loop(time) {
      if (!this.running || this.phase !== 'playing') return;
      const dt = this.lastTime ? Math.min((time - this.lastTime) / 16.667, 2) : 1; this.lastTime = time;
      this.update(dt); this.draw();
      if (this.phase === 'playing') this.raf = requestAnimationFrame(t => this.loop(t));
    },
    update(dt) {
      const p = this.player, level = this.level, oldBottom = p.y + p.h, wasFalling = p.vy > 1;
      const moveDir = this.input.dir || (this.input.tapFrames > 0 ? this.input.tapDir : 0);
      p.face = moveDir || p.face; p.x = Math.max(0, Math.min(level.width - p.w, p.x + moveDir * 4.4 * dt));
      if (this.input.tapFrames > 0) { this.input.tapFrames = Math.max(0, this.input.tapFrames - dt); if (this.input.tapFrames === 0) this.input.tapDir = 0; }
      p.vy = Math.min(13, p.vy + .53 * dt); p.y += p.vy * dt; p.grounded = false;
      for (const [x,y,w] of level.platforms) {
        if (p.vy >= 0 && oldBottom <= y + 2 && p.y + p.h >= y && p.x + p.w > x && p.x < x + w) {
          p.y = y - p.h; p.vy = 0; p.grounded = true;
        }
      }
      if (p.invulnerable > 0) p.invulnerable -= dt;
      if (this.messageTimer > 0) this.messageTimer -= dt;
      if (this.messageTimer <= 0 && this.checkpointDialogue.length) {
        const line = this.checkpointDialogue.shift(); this.say(`${line.speaker}: ${line.text}`);
      }
      if (p.y > this.height + 90) this.loseLife('Recep kısa yoldan aşağı indi! Kontrol sende, tekrar deneyelim.');
      this.level.hearts.forEach((heart, index) => {
        if (this.collected.has(index)) return;
        if (Math.abs((p.x + p.w/2) - heart[0]) < 31 && Math.abs((p.y + p.h/2) - heart[1]) < 40) {
          this.collected.add(index); this.score += 100; soundFx('collect'); this.updateHud();
          this.say(this.collected.size === 3 ? 'Üç kalp tamam! Cansu’ya giden yolu açtın! 💜' : 'Bir kalp daha! Pırıltı bonusu +100 ✨');
        }
      });
      this.hazards.forEach(h => {
        if (!h.alive) return;
        h.x += h.dir * (h.speed + this.levelIndex * .22 + this.collected.size * .08) * dt;
        if (h.x < h.min || h.x > h.max) h.dir *= -1;
        h.hopTimer -= dt;
        if (h.hopTimer <= 0 && h.vy === 0) { h.vy = -(6.1 + this.levelIndex * .8 + (h.hue % 3) * .28); h.hopTimer = h.hopInterval; }
        h.vy = Math.min(9, h.vy + .34 * dt); h.y += h.vy * dt;
        if (h.y > h.baseY) { h.y = h.baseY; h.vy = 0; }
        const hTop = h.y - 15, hBottom = h.y + 15;
        const hit = p.x < h.x + 32 && p.x + p.w > h.x && p.y < hBottom && p.y + p.h > hTop;
        if (hit && wasFalling && oldBottom <= hTop + 9) { h.alive = false; p.y = hTop - p.h; p.vy = -7.2; this.score += 150; soundFx('stomp'); this.updateHud(); this.say('Pof! Jel zıplama tahtası oldu! +150'); }
        else if (hit && p.invulnerable <= 0) this.loseLife('Amanın, jel gıdıkladı! Recep biraz geriye savruldu.');
      });
      const checkpoint = level.checkpoint || 0;
      if (checkpoint && p.x > checkpoint) {
        this.checkpoint = checkpoint;
        // Never stop the physics mid-jump: wait until the player lands before showing dialogue.
        if (!this.checkpointSceneSeen && p.grounded) {
          this.checkpointSceneSeen = true; this.checkpointDialogue = [...checkpointScenes[this.levelIndex]];
          const line = this.checkpointDialogue.shift(); this.say(`${line.speaker}: ${line.text}`);
        }
      }
      if (p.x + p.w > level.finish) {
        if (this.collected.size >= 3) { if (p.grounded) this.completeLevel(); }
        else if (this.messageTimer <= 0) this.say(`Cansu’ya ulaşmak için ${3 - this.collected.size} kalp daha bul!`);
      }
      this.camera = Math.max(0, Math.min(level.width - this.width, p.x - this.width * .36));
    },
    loseLife(message) {
      this.lives--; soundFx('crash'); this.player.x = Math.max(40, (this.checkpoint || 0) + 28); this.player.y = 315; this.player.vy = 0; this.player.invulnerable = 90;
      if (this.lives <= 0) { this.lives = 3; this.score = Math.max(0, this.score - 100); this.collected.clear(); this.hazards.forEach(h => h.alive = true); message = 'Üç şansını da kullandın! Bölüm başına dönüp yeniden deneyelim.'; }
      this.say(message); this.updateHud();
    },
    say(message) { $('#platformMessage').textContent = message; this.messageTimer = 110; },
    updateHud() {
      $('#platformLevel').textContent = `BÖLÜM ${this.levelIndex + 1} · ${this.level.name}`;
      $('#rescueHearts').textContent = `${this.collected.size}/3`; $('#rescueScore').textContent = this.score; $('#rescueLives').textContent = this.lives;
    },
    completeLevel() {
      soundFx('level'); this.running = false; if (this.raf) cancelAnimationFrame(this.raf);
      const completedName = this.level.name;
      const next = this.levelIndex + 1;
      if (next >= platformLevels.length) { this.phase = 'win'; store.set('miniWorldRescueProgress', platformLevels.length); this.setStory(); return; }
      this.levelIndex = next; this.phase = 'intro'; store.set('miniWorldRescueProgress', this.levelIndex);
      this.collected.clear(); this.updateHud();
      this.storyHeading = `Bölüm ${next} · ${completedName} tamamlandı!`;
      this.setStory();
    },
    draw() {
      if (!this.ctx) return;
      const ctx = this.ctx, level = this.level, cam = this.camera, w = this.width, h = this.height;
      const sky = ctx.createLinearGradient(0,0,0,h); sky.addColorStop(0,level.sky[0]); sky.addColorStop(1,level.sky[1]); ctx.fillStyle = sky; ctx.fillRect(0,0,w,h);
      // Parallax hills and friendly clouds keep the platform world colorful and readable.
      ctx.fillStyle = `${level.hill}66`;
      for (let i=0;i<5;i++){const x=((i*235-cam*.2)%(w+260))-90;ctx.beginPath();ctx.ellipse(x,350,145,75,0,Math.PI,Math.PI*2);ctx.fill();}
      ctx.fillStyle = '#ffffff86';
      for(let i=0;i<6;i++){const x=((i*187-cam*.12)%(w+180))-50,y=70+(i%3)*39;ctx.beginPath();ctx.arc(x,y,17,0,Math.PI*2);ctx.arc(x+21,y-9,22,0,Math.PI*2);ctx.arc(x+45,y,16,0,Math.PI*2);ctx.fill();}
      for (const [x,y,pw,ph] of level.platforms) {
        const sx=x-cam;if(sx> w||sx+pw<0)continue;
        ctx.fillStyle=level.ground;ctx.fillRect(sx,y,pw,ph);ctx.fillStyle='#ffffff55';ctx.fillRect(sx,y,pw,7);
        ctx.fillStyle='#3b805b66';for(let xx=sx+12;xx<sx+pw;xx+=32)ctx.fillRect(xx,y+18,6,4);
      }
      level.hearts.forEach((heart,i)=>{if(this.collected.has(i))return;const x=heart[0]-cam,y=heart[1]+Math.sin(performance.now()*.004+i)*4;if(x<-30||x>w+30)return;ctx.fillStyle='#ff65b3';ctx.font='bold 29px sans-serif';ctx.textAlign='center';ctx.fillText('♥',x,y);ctx.textAlign='left';});
      this.hazards.forEach(hazard=>{if(!hazard.alive)return;const x=hazard.x-cam,y=hazard.y??365;if(x<-50||x>w+50)return;const squish=hazard.vy===0?1:Math.max(.78,1-Math.abs(hazard.vy)*.018);ctx.fillStyle=`hsl(${hazard.hue??115} 48% 70%)`;ctx.beginPath();ctx.ellipse(x+16,y,18*squish,15/squish,0,Math.PI,0);ctx.lineTo(x+34,y+15/squish);ctx.quadraticCurveTo(x+16,y+20/squish,x-2,y+15/squish);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x+11,y+1,4,0,Math.PI*2);ctx.arc(x+23,y+1,4,0,Math.PI*2);ctx.fill();ctx.fillStyle='#33425d';ctx.beginPath();ctx.arc(x+12,y+2,1.5,0,Math.PI*2);ctx.arc(x+24,y+2,1.5,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#f8f2ff';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(x+9,y-12);ctx.quadraticCurveTo(x+4,y-22,x+8,y-25);ctx.moveTo(x+23,y-12);ctx.quadraticCurveTo(x+28,y-23,x+25,y-26);ctx.stroke();});
      this.drawHero(ctx,cam);
      const goalX=level.finish-cam;
      if(goalX>-90&&goalX<w+50){ctx.fillStyle='#f7c6e5';ctx.fillRect(goalX+5,300,5,100);ctx.fillStyle='#f58ac8';ctx.beginPath();ctx.moveTo(goalX+10,302);ctx.lineTo(goalX+75,318);ctx.lineTo(goalX+10,338);ctx.fill();ctx.save();ctx.beginPath();ctx.arc(goalX+98,346,29,0,Math.PI*2);ctx.clip();this.drawPortrait(ctx,characters.cansu.src,goalX+69,317,58);ctx.restore();ctx.strokeStyle='#ffe4f5';ctx.lineWidth=3;ctx.beginPath();ctx.arc(goalX+98,346,29,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#fff';ctx.font='bold 12px sans-serif';ctx.fillText('CANSU!',goalX+65,291);}
    },
    drawPortrait(ctx,src,x,y,size) {
      const image = this.cansuImage;
      if(image?.complete&&image.naturalWidth){const crop=Math.min(image.naturalWidth,image.naturalHeight);ctx.drawImage(image,(image.naturalWidth-crop)/2,(image.naturalHeight-crop)*.12,crop,crop,x,y,size,size);}
      else {ctx.fillStyle='#d998b3';ctx.fillRect(x,y,size,size);ctx.fillStyle='#fff';ctx.font='bold 18px sans-serif';ctx.fillText('C',x+size*.4,y+size*.65);}
    },
    drawHero(ctx,cam) {
      const p=this.player,x=p.x-cam,y=p.y;
      if(p.invulnerable>0&&Math.floor(p.invulnerable/6)%2===0)return;
      ctx.save();ctx.fillStyle='#40325d';ctx.fillRect(x+8,y+32,24,25);
      ctx.strokeStyle='#fff0cb';ctx.lineWidth=5;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x+10,y+39);ctx.lineTo(x+3,y+48);ctx.moveTo(x+30,y+39);ctx.lineTo(x+36,y+47);ctx.moveTo(x+14,y+53);ctx.lineTo(x+8,y+59);ctx.moveTo(x+27,y+53);ctx.lineTo(x+33,y+59);ctx.stroke();
      ctx.beginPath();ctx.arc(x+19,y+14,20,0,Math.PI*2);ctx.clip();
      const image=this.heroImage;if(image?.complete&&image.naturalWidth){const size=Math.min(image.naturalWidth,image.naturalHeight);ctx.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)*.12,size,size,x-1,y-6,40,40);}else{ctx.fillStyle='#c58c79';ctx.fillRect(x-1,y-6,40,40);}
      ctx.restore();ctx.strokeStyle='#ffd5e9';ctx.lineWidth=2.4;ctx.beginPath();ctx.arc(x+19,y+14,20,0,Math.PI*2);ctx.stroke();
    }
  };
  rescue.heroImage = new Image(); rescue.heroImage.src = characters.recep.src; rescue.heroImage.onerror = () => { rescue.heroImage.onerror = null; rescue.heroImage.src = characters.recep.fallback; };
  rescue.cansuImage = new Image(); rescue.cansuImage.src = characters.cansu.src; rescue.cansuImage.onerror = () => { rescue.cansuImage.onerror = null; rescue.cansuImage.src = characters.cansu.fallback; };
  rescue.init();
  window.setInterval(() => {
    if (energy < 100) { energy = Math.min(100, energy + 1.4); if (energy >= 70) loveLinePlayed = false; renderEnergy(); }
    recoverImpact();
  }, 150);

  const coupleQuestions = [
    ['Boş bir pazar gününde en çok hangisini seçer?', 'Evde film gecesi', 'Sahil yürüyüşü', 'Birlikte oyun oynamak'],
    ['Küçük bir sürpriz olarak hangisi daha çok hoşuna gider?', 'El yazısıyla bir not', 'Sevdiği bir atıştırmalık', 'Birlikte mini gezi'],
    ['Tatlı menüsünden hangisini seçme ihtimali yüksek?', 'Çikolatalı pasta', 'Dondurma', 'Waffle'],
    ['Uzun bir akşamı güzelleştirmek için hangisi yeter?', 'Güzel bir sohbet', 'Komik bir film', 'Müzik ve dans'],
    ['Yolculuk müziği için hangisini açar?', 'Neşeli pop şarkıları', 'Sakin akustik parçalar', 'Eski favoriler'],
    ['Yeni bir şehirde ilk nereye bakmak ister?', 'Yerel bir kafe', 'Manzaralı bir yer', 'Tatlıcı veya fırın'],
    ['Yağmurlu bir günde en çok ne yapmak ister?', 'Battaniye altında film', 'Birlikte yemek yapmak', 'Yağmurda kısa yürüyüş'],
    ['Kahvaltıda hangisini seçer?', 'Peynirli omlet', 'Meyve ve yoğurt', 'Sıcak poğaça'],
    ['Pikniğe giderken çantaya ilk ne koyar?', 'Meyve ve atıştırmalık', 'Kahve veya çay', 'Bir oyun destesi'],
    ['Bir tatil için hangisi ona daha çekici gelir?', 'Deniz kenarında dinlenmek', 'Doğada yürümek', 'Küçük şehirleri keşfetmek'],
    ['Birlikte yemek yaparken hangi görevi alır?', 'Malzemeleri hazırlamak', 'Tarifi yönetmek', 'Tadına bakıp yorum yapmak'],
    ['Kafede içecek seçerken hangisine yönelir?', 'Sütlü kahve', 'Soğuk meyveli içecek', 'Çay'],
    ['İki kişilik oyun gecesinde hangisini seçer?', 'Kart oyunu', 'Bilmece veya bulmaca', 'Hareketli bir yarışma'],
    ['Fotoğraf çekerken en çok hangi kareyi sever?', 'Doğal bir gülüş', 'Güzel bir manzara', 'Komik bir poz'],
    ['Çiçek kokularından hangisini daha çok beğenir?', 'Gül', 'Lavanta', 'Yasemin'],
    ['Film gecesinde hangi tür daha çok ilgisini çeker?', 'Komedi', 'Macera', 'Animasyon'],
    ['Film izlerken hangi atıştırmalık eşlik etsin?', 'Patlamış mısır', 'Çikolata', 'Cips'],
    ['Lunaparkta ilk hangi oyuncağa biner?', 'Dönme dolap', 'Atlı karınca', 'Hızlı tren'],
    ['Bir geziden hatıra olarak ne saklar?', 'Bir fotoğraf', 'Küçük bir bilet veya kart', 'Oradan alınmış ufak bir eşya'],
    ['Akşam yürüyüşünde hangi rota hoşuna gider?', 'Işıklarla dolu sokaklar', 'Sahil yolu', 'Sessiz bir park'],
    ['Konaklama yeri seçerken ilk neye bakar?', 'Güzel manzara', 'Rahat yatak ve oda', 'Merkeze yakınlık'],
    ['Bir saat boş vakti olsa ne yapmak ister?', 'Müzik dinlemek', 'Bir şeyler çizmek veya yazmak', 'Kısa bir yürüyüş'],
    ['Sabah güne başlarken hangisi iyi gelir?', 'Bir fincan kahve', 'Güzel bir mesaj', 'Biraz daha uyumak'],
    ['Beklenmedik bir hediye olarak hangisini seçer?', 'Kitap', 'Küçük bir aksesuar', 'Sevdiği bir yiyecek'],
    ['Doğum gününde hangi plan daha çok hoşuna gider?', 'Yakın arkadaşlarla buluşmak', 'Sakin bir akşam', 'Küçük bir sürpriz gezi'],
    ['Hediye paketinde hangisine daha çok sevinir?', 'El yazısı not', 'Renkli kurdele', 'Komik bir çizim'],
    ['Sahil günü için yanına ne alır?', 'Güneş gözlüğü', 'Kitap veya dergi', 'Top ya da uçurtma'],
    ['Doğa yürüyüşünde en çok neyi fark eder?', 'Güzel manzaraları', 'Kuş seslerini', 'Yol üzerindeki ilginç şeyleri'],
    ['Birlikte dans etseniz hangi müzik çalsın?', 'Hareketli pop', 'Yavaş bir şarkı', 'Eski bir dans parçası'],
    ['Birlikte yeni bir hobiye başlasanız hangisini dener?', 'Seramik veya resim', 'Yeni tarifler denemek', 'Fotoğraf çekmek'],
    ['Hafta sonu kaçamağında hangisini tercih eder?', 'Sahil kasabası', 'Orman evi', 'Tarihi bir kent'],
    ['Soğuk akşamda hangi rahatlık daha güzel?', 'Yumuşak battaniye', 'Sıcak içecek', 'Kalın çoraplar'],
    ['Ortak çalma listesine hangi şarkılar girsin?', 'Dans ettirenler', 'Sakin ve romantik olanlar', 'İkinizin eski favorileri'],
    ['Küçük bir randevuda nereye gitmek ister?', 'Yeni açılan kafe', 'Kitapçı ve kahve', 'Sahil veya park'],
    ['Gece acıkınca hangisini seçer?', 'Tost', 'Meyveli yoğurt', 'Tatlı bir atıştırmalık'],
    ['Birlikte gezilecek kapalı mekân hangisi?', 'Sanat galerisi', 'Akvaryum', 'Kitapçı'],
    ['Yol tarifi karışırsa nasıl davranır?', 'Haritaya bakar', 'Birine sorar', 'Bunu yeni bir keşfe çevirir'],
    ['Birlikte hangi yeni beceriyi öğrenmek ister?', 'Bir dans figürü', 'Yeni bir yemek tarifi', 'Birkaç yabancı kelime'],
    ['Evdeki küçük bir köşeyi nasıl düzenler?', 'Rahat minderler ekler', 'Fotoğraf ve anılar asar', 'Bitkilerle renklendirir'],
    ['Moralini yükselten iltifat hangisi?', 'Gülüşüyle ilgili olan', 'Emek verdiği bir şeyle ilgili olan', 'Kişiliğiyle ilgili olan'],
    ['Birlikte güzel anı hatırlarken neyi anlatmayı seçer?', 'İlk buluşmadan komik bir an', 'Birlikte gidilen bir yer', 'İkinizin küçük bir şakası'],
    ['Dinlenmek için hangisini tercih eder?', 'Sessiz bir oda', 'Açık havada oturmak', 'Müzik açıp uzanmak'],
    ['Sürpriz bir gezi teklifinde ne duymayı ister?', 'Nereye gittiğimiz belli olsun', 'Yol boyunca öğrenelim', 'Önce güzel bir ipucu ver'],
    ['Odaya hangi bitkiyi koymayı seçer?', 'Sukulent', 'Papatya', 'Küçük bir sarmaşık'],
    ['Birlikte kullanacağınız renk hangisi olsun?', 'Gül kurusu', 'Gece moru', 'Deniz mavisi'],
    ['Bir hikâyenin kahramanı olsa hangi rolü seçer?', 'Cesur kâşif', 'Komik yardımcı', 'Gizem çözen dedektif'],
    ['Hafta sonu için küçük bir meydan okuma seçse?', 'Yeni bir tatlı denemek', 'Birlikte 10 bin adım atmak', 'Telefonları bırakıp sohbet etmek'],
    ['Hava birden değişse hangi planı seçer?', 'İçeride oyun gecesi', 'Şemsiyeyle kısa yürüyüş', 'Sıcak bir içecek molası'],
    ['Günün sonunda hangi küçük ritüel iyi gelir?', 'Günün en güzel anını anlatmak', 'Birlikte müzik dinlemek', 'Yarın için minik plan yapmak'],
    ['Bir mevsimi birlikte uzatabilse hangisini seçer?', 'İlkbahar çiçekleri', 'Yaz akşamları', 'Kışın battaniye keyfi']
  ].map(([text, ...options]) => ({ text, options }));
  const dateScenes = [
    { scene: 'beach', title: 'Gün batımında sahil', text: 'Sahil boyunca gün batımı başlıyor. İlk ne yapalım?', options: [{ label: 'Yan yana oturup manzarayı izleyelim', style: 'cozy' }, { label: 'Kıyıda yeni bir yer keşfedelim', style: 'adventure' }, { label: 'Birbirimize komik bir anımızı anlatalım', style: 'memories' }] },
    { scene: 'fairground', title: 'Işıl ışıl lunapark', text: 'Lunaparkın ışıkları yanıyor. Sıradaki planımız?', options: [{ label: 'Dönme dolapta sakin bir tur', style: 'cozy' }, { label: 'En hızlı oyuncağa birlikte binmek', style: 'adventure' }, { label: 'Fotoğraf kabininde komik pozlar', style: 'memories' }] },
    { scene: 'starlight', title: 'Yıldızların altında', text: 'Gecenin sonunda gökyüzü yıldızlarla dolu. Bu anı nasıl tamamlayalım?', options: [{ label: 'Sessizce yıldızları seyredelim', style: 'cozy' }, { label: 'Gece yürüyüşüne çıkalım', style: 'adventure' }, { label: 'Birbirimize güzel bir dilek söyleyelim', style: 'memories' }] }
  ];
  const dateCoupleFigures = `<g class="date-couple">
    <ellipse cx="457" cy="393" rx="63" ry="12" fill="#11101c" opacity=".38" filter="url(#softShadow)"/>
    <path d="m431 356-5 44h17l10-42m23-2 7 44h17l-3-48" fill="#29253a" stroke="#151522" stroke-width="3" stroke-linejoin="round"/>
    <path d="M420 320q14-13 31-2l12 43q-24 14-49-1z" fill="url(#recepCoat)" stroke="#35253a" stroke-width="3"/>
    <path d="M476 318q16-11 31 3l10 40q-23 15-48 0z" fill="url(#cansuCoat)" stroke="#35253a" stroke-width="3"/>
    <path d="m425 326 24 33m52-35-32 34" fill="none" stroke="#e5a8bd" stroke-width="9" stroke-linecap="round"/>
    <path d="M461 357q7 6 13 0" fill="none" stroke="#ffd9cb" stroke-width="6" stroke-linecap="round"/>
    <path d="M425 398h21m43 0h22" stroke="#221b2d" stroke-width="6" stroke-linecap="round"/>
    <circle cx="438" cy="297" r="18" fill="#f1c4ae" stroke="#ffe3d6" stroke-width="3"/>
    <image href="assets/recep-kafa.jpeg" x="420" y="279" width="36" height="36" preserveAspectRatio="xMidYMid slice" clip-path="url(#recepFace)"/>
    <path d="M420 292q2-22 20-18 14 2 16 17-10-7-18-10-7 8-18 11z" fill="#30232d" opacity=".88"/>
    <circle cx="492" cy="297" r="18" fill="#f1c4ae" stroke="#ffe3d6" stroke-width="3"/>
    <image href="assets/cansu-opucuk.jpeg" x="474" y="279" width="36" height="36" preserveAspectRatio="xMidYMid slice" clip-path="url(#cansuFace)"/>
    <path d="M474 295q0-23 19-22 19 0 20 23-7-7-11-17-14 14-28 16z" fill="#211b24" opacity=".78"/>
    <path d="M425 326q5 15 18 23m64-23q-5 15-18 23" fill="none" stroke="#f7c9d3" stroke-width="4" stroke-linecap="round"/>
  </g>`;
  const dateWorldDefs = `<defs>
    <linearGradient id="dateSky" x2="0" y2="1"><stop stop-color="#494464"/><stop offset=".62" stop-color="#d58491"/><stop offset="1" stop-color="#f3b789"/></linearGradient>
    <linearGradient id="dateGround" x2="0" y2="1"><stop stop-color="#947170"/><stop offset="1" stop-color="#47384a"/></linearGradient>
    <linearGradient id="dateWater" x2="0" y2="1"><stop stop-color="#536a87"/><stop offset="1" stop-color="#263a59"/></linearGradient>
    <linearGradient id="recepCoat" x2="1" y2="1"><stop stop-color="#71908b"/><stop offset="1" stop-color="#394e5e"/></linearGradient>
    <linearGradient id="cansuCoat" x2="1" y2="1"><stop stop-color="#db8da9"/><stop offset="1" stop-color="#89516f"/></linearGradient>
    <radialGradient id="sceneGlow"><stop stop-color="#ffd9a1" stop-opacity=".54"/><stop offset="1" stop-color="#ffd9a1" stop-opacity="0"/></radialGradient>
    <filter id="softShadow" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation="9"/></filter>
    <clipPath id="recepFace"><circle cx="438" cy="297" r="16"/></clipPath>
    <clipPath id="cansuFace"><circle cx="492" cy="297" r="16"/></clipPath>
  </defs>`;
  const dateWorldMarkup = {
    beach: `<svg class="date-illustration" viewBox="0 0 900 440" role="img" aria-label="Recep ve Cansu birlikte gün batımında sahilde">${dateWorldDefs}
      <rect width="900" height="440" fill="url(#dateSky)"/>
      <circle cx="690" cy="142" r="92" fill="url(#sceneGlow)"/><circle cx="690" cy="142" r="43" fill="#ffd9a2"/>
      <path d="M0 185q90-22 175 0t175 0 175 0 175 0 200 0v108H0z" fill="url(#dateWater)"/>
      <path d="M0 209q74-12 146 0t145 0 145 0 145 0 145 0 174 0M0 241q65-9 136 0t141 0 142 0 142 0 142 0 197 0" fill="none" stroke="#d8c5d1" stroke-opacity=".45" stroke-width="4" class="sea-waves"/>
      <path d="M0 270q118-23 245 6t240-2 212 5 203-12v173H0z" fill="#d6a586"/>
      <path d="M0 315q162-38 294-4t260 0 346-14v143H0z" fill="#c28d77" opacity=".76"/>
      <path d="M0 359q140-31 288-7t282-4 330-7v99H0z" fill="#a77b70" opacity=".55"/>
      <g class="beach-palm">
        <path d="M131 289q31-68 13-190 34 69 3 195z" fill="#684653"/><path d="M145 105q-95-34-112-5 65-6 109 31-79-7-91 17 63-15 102 2-51 9-62 39 52-34 67-41 12 59 50 71-29-48-27-82 38 35 77 35-51-39-69-69 51 17 81 4-68-15-107-43-27-18-48-13z" fill="#54604f"/>
        <path d="M146 112 79 74m67 41-54 36m51-36-6-63m18 67 53-45m-43 55 82 6" stroke="#9ca37b" stroke-opacity=".44" stroke-width="4"/>
      </g>
      <g class="beach-umbrella"><path d="M192 296h102l-51-82z" fill="#f0c0a4"/><path d="m243 214 51 82h-51z" fill="#b96876"/><path d="M243 295v67" stroke="#614452" stroke-width="5"/><path d="M190 298q52-20 105 0" fill="none" stroke="#f6d7bd" stroke-width="4"/></g>
      <path d="M0 382 900 340v100H0z" fill="url(#dateGround)" opacity=".34"/>
      <path d="M130 440 407 371h114L763 440" fill="#e8c0a1" opacity=".26"/>
      <g fill="#fff0da" opacity=".7"><circle cx="344" cy="250" r="3"/><circle cx="550" cy="235" r="2"/><circle cx="610" cy="268" r="3"/><circle cx="271" cy="320" r="2"/></g>
      ${dateCoupleFigures}
      <rect width="900" height="440" fill="url(#sceneGlow)" opacity=".12"/>
    </svg>`,
    fairground: `<svg class="date-illustration" viewBox="0 0 900 440" role="img" aria-label="Recep ve Cansu ışıklı bir lunaparkta">${dateWorldDefs}
      <rect width="900" height="440" fill="#26243f"/><path d="M0 0h900v278q-190-26-350 0T0 274z" fill="url(#dateSky)"/>
      <circle cx="163" cy="84" r="2.5" fill="#fff0d6"/><circle cx="264" cy="136" r="2" fill="#fff0d6"/><circle cx="367" cy="71" r="2.5" fill="#fff0d6"/><circle cx="540" cy="111" r="2" fill="#fff0d6"/><circle cx="826" cy="68" r="2.5" fill="#fff0d6"/>
      <path d="M0 281h900v159H0z" fill="url(#dateGround)"/><path d="M0 301q170-31 342 5t303-2 255-8v25q-208 30-382 0t-300 0-218 6z" fill="#776074"/>
      <g class="fairground-booth"><path d="M76 236h171v93H76z" fill="#574259" stroke="#d5a4aa" stroke-width="5"/><path d="M64 237h194l-17-41H81z" fill="#cc6c8d"/><path d="M80 229h161l-8-20H89z" fill="#f0b976"/><path d="M93 271h135v58H93z" fill="#2b273a"/><path d="M106 285h109m-109 17h109" stroke="#f4d8bd" stroke-width="4" opacity=".7"/><circle cx="114" cy="252" r="4" fill="#fff1bd"/><circle cx="158" cy="252" r="4" fill="#fff1bd"/><circle cx="203" cy="252" r="4" fill="#fff1bd"/></g>
      <g class="ferris-support"><path d="m698 210-90 171m90-171 91 171" stroke="#c6a7bf" stroke-width="12"/><path d="M642 381h112" stroke="#d6b4c9" stroke-width="11" stroke-linecap="round"/></g>
      <g class="ferris-wheel"><circle cx="698" cy="204" r="127" fill="#3a3451" stroke="#f3b8cf" stroke-width="10"/><circle cx="698" cy="204" r="111" fill="none" stroke="#d9a9be" stroke-width="5"/>
        <path d="M698 77v254m-127-127h254M608 114l180 180M788 114 608 294m-37-90 127-127 127 127-127 127z" fill="none" stroke="#d9bad0" stroke-opacity=".8" stroke-width="4"/>
        <g class="wheel-cabins"><path d="M685 67h26v29h-26z"/><path d="M783 106h27v29h-27z"/><path d="M820 191h28v29h-28z"/><path d="M785 276h27v29h-27z"/><path d="M685 310h26v29h-26z"/><path d="M584 276h27v29h-27z"/><path d="M548 191h28v29h-28z"/><path d="M585 106h27v29h-27z"/></g>
        <circle cx="698" cy="204" r="16" fill="#f8d4a4" stroke="#fff0d0" stroke-width="5"/>
      </g>
      <g class="fair-lights" fill="#ffe5a6"><path d="M278 75q90 54 181 0t180 0" fill="none" stroke="#bd90a7" stroke-width="4"/><circle cx="300" cy="91" r="7"/><circle cx="349" cy="108" r="7"/><circle cx="399" cy="104" r="7"/><circle cx="450" cy="79" r="7"/><circle cx="503" cy="65" r="7"/><circle cx="553" cy="78" r="7"/><circle cx="605" cy="96" r="7"/></g>
      <path d="M0 397 380 328h125l395 112H0z" fill="#c58c83" opacity=".32"/><path d="m221 440 213-94m245 94-211-94" stroke="#f0c9ad" stroke-opacity=".36" stroke-width="5"/>
      ${dateCoupleFigures}
    </svg>`,
    starlight: `<svg class="date-illustration" viewBox="0 0 900 440" role="img" aria-label="Recep ve Cansu yıldızlı gecede birlikte">${dateWorldDefs}
      <rect width="900" height="440" fill="#20233c"/><path d="M0 0h900v278q-170-54-330 0T0 271z" fill="#343653"/>
      <circle cx="705" cy="109" r="55" fill="#f4e6cc"/><circle cx="729" cy="91" r="54" fill="#343653"/>
      <g class="night-stars" fill="#f7ebce"><circle cx="90" cy="73" r="3"/><circle cx="170" cy="132" r="2"/><circle cx="251" cy="63" r="3"/><circle cx="347" cy="112" r="2"/><circle cx="465" cy="69" r="3"/><circle cx="557" cy="147" r="2"/><circle cx="630" cy="55" r="2"/><circle cx="817" cy="179" r="3"/><path d="m378 48 5 12 12 5-12 5-5 12-5-12-12-5 12-5zm-244 98 4 9 9 4-9 4-4 9-4-9-9-4 9-4z"/></g>
      <path d="M0 279q159-96 313 1 165-115 304 0 145-88 283-10v170H0z" fill="#34394a"/><path d="M0 321q158-92 306 4 178-119 312-3 142-72 282 1v117H0z" fill="#252f3a"/>
      <path d="M0 390q171-47 312-28 133 17 235-3 163-31 353 14v67H0z" fill="#36404a"/>
      <path d="M317 440q49-39 109-92 30-27 42-66 13 39 44 66 59 52 106 92z" fill="#9c7c86"/><path d="M364 440q45-45 94-91m111 91q-47-46-94-91" stroke="#d9b3ae" stroke-opacity=".4" stroke-width="4"/>
      <g class="night-tree"><path d="M112 355q21-76 12-203 34 69 13 203z" fill="#352e38"/><path d="M119 207q-78-51-91-23 55 2 91 34-59-4-67 23 54-16 77-5 27-38 75-41-48-24-83 10 0-48 34-71-58 20-36 73z" fill="#343e40"/><path d="M786 359q-26-89-15-203-35 73-8 205z" fill="#302a37"/><path d="M787 212q80-55 96-27-58 2-94 38 64-8 70 21-56-12-78-2-29-35-76-42 50-20 84 15-3-49-36-68 58 16 34 65z" fill="#374341"/></g>
      <g class="fireflies" fill="#ffd98d"><circle cx="276" cy="314" r="5"/><circle cx="633" cy="296" r="4"/><circle cx="343" cy="263" r="3"/><circle cx="568" cy="342" r="4"/></g>
      <g class="night-bench"><path d="M272 320h90v12h-90zm5 18h80v10h-80z" fill="#8d6871"/><path d="M283 348v21m68-21v21" stroke="#483842" stroke-width="7"/><path d="M279 314v-27q0-11 10-11h56q10 0 10 11v27" fill="none" stroke="#a27880" stroke-width="6"/></g>
      ${dateCoupleFigures}
    </svg>`
  };
  const coupleEndings = {
    cozy: { icon: '🧸', title: 'Sıcacık bir hikâye', text: 'Sizin en güzel maceranız; sakin anları, uzun sohbetleri ve yan yana olmayı paylaşmak.' },
    adventure: { icon: '✨', title: 'Bitmeyen keşif', text: 'Birlikte yeni yerler görmeye, bol bol gülmeye ve her köşede başka bir anı bulmaya hazırsınız.' },
    memories: { icon: '💌', title: 'Anı koleksiyonu', text: 'Sizin hikâyeniz küçük sürprizler, tatlı şakalar ve tekrar tekrar anlatacağınız anlarla dolu.' }
  };
  const coupleSymbols = ['🌙', '🌷', '☕', '🍓', '🎵', '💌'];
  const roomParts = [
    { key: 'theme', title: 'Önce duvarın havasını seçin', choices: [{ label: 'Gül kurusu', value: 'rose' }, { label: 'Gece moru', value: 'night' }, { label: 'Deniz camı', value: 'sea' }] },
    { key: 'seat', title: 'Odanın rahat köşesine ne koyalım?', choices: [{ label: 'Yumuşak koltuk', value: 'sofa' }, { label: 'Pencere kenarı puf', value: 'pouf' }, { label: 'Birlikte uzanmalık sedir', value: 'daybed' }] },
    { key: 'light', title: 'Akşam ışığı nasıl olsun?', choices: [{ label: 'Sıcacık lambader', value: 'floor-lamp' }, { label: 'Minik mum ışıkları', value: 'candles' }, { label: 'Yıldızlı ışık zinciri', value: 'fairy-lights' }] },
    { key: 'rug', title: 'Zemine hangi dokunuş yakışır?', choices: [{ label: 'İşlemeli halı', value: 'ornate' }, { label: 'Ay ışığı kilimi', value: 'crescent' }, { label: 'Yuvarlak desenli halı', value: 'round' }] },
    { key: 'plant', title: 'Son olarak hangi bitkiyi ekleyelim?', choices: [{ label: 'Yapraklı salon bitkisi', value: 'leafy' }, { label: 'Papatyalar', value: 'daisies' }, { label: 'Gül dalları', value: 'roses' }] }
  ];
  const loveProfile = store.get('miniWorldCoupleStory', { best: 0, plays: 0 });
  const loveStory = {
    phase: 'intro', score: 0, quizDeck: [], questionPoolSize: coupleQuestions.length, quizIndex: 0, selfAnswer: null, guessAnswer: null, quizCorrect: false, quizSkipped: false,
    memoryCards: [], memorySelected: [], memoryNeedsHide: false, memoryPairsFound: 0,
    speedPlayer: 0, speedCount: 0, speedStartedAt: 0, speedResults: [], dateIndex: 0,
    dateStyles: { cozy: 0, adventure: 0, memories: 0 }, lastDateStyle: null, roomStep: 0, roomDesign: {}, saved: false,
    get content() { return $('#loveContent'); },
    init() { this.render(); },
    enter() { this.render(); },
    button(label, action, options = {}) {
      const button = document.createElement('button'); button.type = 'button';
      button.classList.add(options.memory ? 'love-memory-card' : 'love-choice');
      if (options.variant) button.classList.add(options.variant);
      if (options.index !== undefined) button.dataset.index = String(options.index);
      if (options.room) {
        button.classList.add('room-choice');
        button.dataset.roomKey = options.room.key;
        button.dataset.roomValue = options.room.value;
      }
      if (options.dateStyle) {
        button.classList.add('date-choice');
        button.dataset.dateMood = options.dateStyle;
      }
      button.textContent = label; button.addEventListener('click', action); this.content.appendChild(button); return button;
    },
    note(text, className = 'love-note') {
      const note = document.createElement('p'); note.classList.add(className); note.textContent = text; this.content.appendChild(note); return note;
    },
    setScene(icon, title, text, chapter) {
      const iconNode = $('#loveSceneIcon');
      if (icon === 'room-scene') {
        iconNode.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 22 24 7l18 15v20H6z" fill="#39263f" stroke="#ffd4e9" stroke-width="2" stroke-linejoin="round"/><path d="M12 24h10v10H12zm14 0h10v10H26zM20 42V29h8v13" fill="#f49aca" stroke="#ffe5f3" stroke-width="1.5"/><path d="M14 9h20" stroke="#ffc7df" stroke-width="2" stroke-linecap="round"/></svg>';
      } else if (icon === 'date-scene') {
        iconNode.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" fill="#56334f" stroke="#ffd4e9" stroke-width="2"/><path d="M8 30q8-8 16 0t16 0v7H8z" fill="#a7698b"/><path d="M13 18q11-8 22 0" fill="none" stroke="#ffe5c3" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="17" r="4" fill="#ffe5c3"/></svg>';
      } else iconNode.textContent = icon;
      $('#loveSceneTitle').textContent = title;
      $('#loveSceneText').textContent = text; $('#loveChapterLabel').textContent = chapter;
      $('#loveScore').textContent = this.score; $('#loveBest').textContent = Number(loveProfile.best) || 0;
      this.content.classList.remove('room-options', 'date-options', 'date-ending');
      this.content.replaceChildren();
    },
    startQuiz() {
      const deck = [...coupleQuestions];
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      this.quizDeck = deck.slice(0, 10); this.quizIndex = 0; this.selfAnswer = null; this.guessAnswer = null;
      this.quizCorrect = false; this.quizSkipped = false; this.phase = 'quiz-self'; this.render();
    },
    render() {
      const respondent = this.quizIndex % 2 === 0 ? 'Recep' : 'Cansu';
      const guesser = respondent === 'Recep' ? 'Cansu' : 'Recep';
      if (this.phase === 'intro') {
        this.setScene('💌', 'İki Kalp, Tek Macera', 'Bir sahil yürüyüşüyle başlayan ortak hikâyenizde tahmin edin, eşleştirin ve randevu planınızı seçin. Telefonu sırayla birbirinize verin.', 'BAŞLANGIÇ');
        this.note('Oyun tek telefonda, sırayla oynanır. Cevaplarınız kaydedilmez; yalnızca en yüksek puan saklanır.');
        this.button('Maceraya başla', () => this.startQuiz());
      } else if (this.phase === 'quiz-self') {
        const item = this.quizDeck[this.quizIndex];
        this.setScene('👀', 'Beni ne kadar tanıyorsun?', `Sıra ${respondent}'te. Kendin için içinden bir cevap seç; partnerin cevabı görmeden tahmin edecek.`, `1. BÖLÜM · ${this.quizIndex + 1}/${this.quizDeck.length}`);
        $('#loveChapterLabel').textContent = `1. BÖLÜM · ${this.quizIndex + 1}/10`;
        $('#loveSceneText').textContent = `${respondent}, ${item.text}`;
        item.options.forEach((option, index) => this.button(option, () => { this.selfAnswer = index; this.phase = 'quiz-pass'; this.render(); }));
        this.button('Bu soruyu pas geç', () => this.skipQuestion(), { variant: 'secondary' });
      } else if (this.phase === 'quiz-pass') {
        this.setScene('🔄', 'Telefonu ver', `${respondent} cevabını seçti ve gizlendi. Şimdi telefonu ${guesser}'e verin; cevap görünmeden tahmin etsin.`, `1. BÖLÜM · ${this.quizIndex + 1}/10`);
        this.note('Cevap, tahmin tamamlanana kadar ekranda gösterilmez.');
        this.button(`${guesser} tahmin etsin`, () => { this.phase = 'quiz-guess'; this.render(); });
      } else if (this.phase === 'quiz-guess') {
        const item = this.quizDeck[this.quizIndex];
        this.setScene('🔍', 'Sence ne seçti?', `${guesser}, ${respondent} için bir tahmin yap: ${item.text}`, `1. BÖLÜM · ${this.quizIndex + 1}/10`);
        item.options.forEach((option, index) => this.button(option, () => this.guessQuestion(index)));
        this.button('Tahmini pas geç', () => { this.quizSkipped = true; this.phase = 'quiz-result'; this.render(); }, { variant: 'secondary' });
      } else if (this.phase === 'quiz-result') {
        const item = this.quizDeck[this.quizIndex];
        const correct = this.quizCorrect;
        this.setScene(correct ? '💞' : '💬', correct ? 'Aynı frekanstasınız!' : 'İşte cevabı!', correct ? `${guesser} doğru tahmin etti: ${item.options[this.selfAnswer]}. +10 kalp puanı!` : this.quizSkipped ? `${respondent} şunu seçmişti: ${item.options[this.selfAnswer]}. Pas geçmek de serbest!` : `${respondent} şunu seçmişti: ${item.options[this.selfAnswer]}. Birbirinizi tanımak için güzel bir ipucu.`, `1. BÖLÜM · ${this.quizIndex + 1}/10`);
        this.button(this.quizIndex + 1 === this.quizDeck.length ? 'Hafıza oyununa geç' : 'Sıradaki soru', () => this.nextQuestion());
      } else if (this.phase === 'memory') {
        this.setScene('🧠', 'Tatlı anıları eşleştir', 'Aynı simgeleri bulmak için kartlara dokunun. Bütün çiftleri ortaya çıkarın!', '2. BÖLÜM · HAFIZA');
        this.note(this.memoryNeedsHide ? 'Kartlar farklı. Kapatıp yeniden deneyin.' : `Bulunan çift: ${this.memoryPairsFound}/6`);
        const grid = document.createElement('div'); grid.classList.add('love-memory-grid'); this.content.appendChild(grid);
        this.memoryCards.forEach((card, index) => {
          const button = document.createElement('button'); button.type = 'button'; button.classList.add('love-memory-card');
          if (card.revealed || card.matched) button.classList.add('open'); if (card.matched) button.classList.add('matched');
          button.setAttribute('aria-label', card.matched || card.revealed ? `Açık kart: ${card.emoji}` : `Kapalı kart ${index + 1}`);
          button.textContent = card.matched || card.revealed ? card.emoji : '♡';
          button.disabled = card.matched || card.revealed || this.memoryNeedsHide;
          button.addEventListener('click', () => this.pickMemory(index)); grid.appendChild(button);
        });
        if (this.memoryNeedsHide) this.button('Kartları kapat', () => this.hideMemoryCards(), { variant: 'secondary' });
      } else if (this.phase === 'memory-result') {
        this.setScene('💗', 'Hafıza tamamlandı!', 'Altı kalp çiftini buldunuz. Şimdi kalp dokunma yarışında sırayla deneyin.', '2. BÖLÜM · TAMAMLANDI');
        this.button('Kalp yarışına geç', () => this.startSpeed());
      } else if (this.phase === 'speed-ready') {
        const player = this.speedPlayer === 0 ? 'Recep' : 'Cansu';
        this.setScene('💓', 'Kalp ritmi', `Sıra ${player}'te. Hazır olunca başla düğmesine dokun; ardından 10 kalbe olabildiğince hızlı dokun.`, '3. BÖLÜM · KALP RİTMİ');
        this.button(`${player} başlasın`, () => this.startSpeedRun());
      } else if (this.phase === 'speed-playing') {
        const player = this.speedPlayer === 0 ? 'Recep' : 'Cansu';
        this.setScene('💓', `${player}, kalpleri yakala!`, 'On dokunuşu tamamla. Süreniz sonrasında gösterilecek.', '3. BÖLÜM · KALP RİTMİ');
        const count = document.createElement('p'); count.classList.add('love-tap-count'); count.textContent = `${this.speedCount}/10`; this.content.appendChild(count);
        const button = document.createElement('button'); button.type = 'button'; button.classList.add('love-tap-button'); button.textContent = 'DOKUN 💗'; button.setAttribute('aria-label', 'Kalbe dokun'); button.addEventListener('click', () => this.tapSpeed()); this.content.appendChild(button);
      } else if (this.phase === 'speed-result') {
        const player = this.speedPlayer === 0 ? 'Recep' : 'Cansu';
        this.setScene('⏱️', `${player} tamamladı!`, `On kalbe ${this.speedResults[this.speedPlayer].toFixed(1)} saniyede dokundu.`, '3. BÖLÜM · SONUÇ');
        this.button(this.speedPlayer === 0 ? 'Telefonu Cansu’ya ver' : 'İkinizin sonucunu gör', () => {
          if (this.speedPlayer === 0) { this.speedPlayer = 1; this.phase = 'speed-ready'; }
          else this.showSpeedSummary();
          this.render();
        });
      } else if (this.phase === 'speed-summary') {
        const [recepTime, cansuTime] = this.speedResults;
        const result = Math.abs(recepTime - cansuTime) < .05 ? 'Berabere! Kalp ritminiz aynı.' : `${recepTime < cansuTime ? 'Recep' : 'Cansu'} bu tur biraz daha hızlıydı.`;
        this.setScene('🏁', 'İkiniz de kazandınız', `${result} Takım çalışması bonusu: +${this.speedBonus} puan.`, '3. BÖLÜM · TAMAMLANDI');
        this.button('Ortak odanızı tasarlayın', () => this.startRoom());
      } else if (this.phase === 'room-design') {
        const part = roomParts[this.roomStep], player = this.roomStep % 2 === 0 ? 'Recep' : 'Cansu';
        this.setScene('room-scene', 'Birlikte hayalinizdeki odayı kurun', `Sıra ${player}'te · ${part.title}`, `4. BÖLÜM · ${this.roomStep + 1}/${roomParts.length}`);
        this.addRoomVisual();
        this.content.classList.add('room-options');
        part.choices.forEach(choice => this.button(choice.label, () => this.chooseRoom(part.key, choice.value), { room: { key: part.key, value: choice.value } }));
      } else if (this.phase === 'room-result') {
        this.setScene('room-scene', 'Ortak odanız hazır!', 'Seçtiğiniz renkleri, mobilyaları ve ışıkları bir araya getirdik. Tasarımınıza bakın; şimdi randevu hikâyenizin finalini seçin.', '4. BÖLÜM · TAMAMLANDI');
        this.addRoomVisual();
        this.button('Randevu hikâyesine geç', () => { this.phase = 'story-choice'; this.dateIndex = 0; this.render(); });
      } else if (this.phase === 'story-choice') {
        const scene = dateScenes[this.dateIndex];
        this.setScene('date-scene', scene.title, scene.text, `5. BÖLÜM · ${this.dateIndex + 1}/${dateScenes.length}`);
        this.addDateVisual(scene);
        this.content.classList.add('date-options');
        scene.options.forEach(option => this.button(option.label, () => this.chooseDate(option.style), { dateStyle: option.style }));
      } else if (this.phase === 'ending') {
        const ending = coupleEndings[this.bestStyle()];
        if (!this.saved) {
          this.saved = true; loveProfile.plays = (Number(loveProfile.plays) || 0) + 1;
          loveProfile.best = Math.max(Number(loveProfile.best) || 0, this.score); store.set('miniWorldCoupleStory', loveProfile);
        }
        this.setScene('date-scene', ending.title, ending.text, 'HİKÂYENİZ TAMAMLANDI');
        this.addDateVisual(dateScenes[dateScenes.length - 1], true);
        this.content.classList.add('date-ending');
        this.note(`Ortak skorunuz: ${this.score} · Tamamlanan macera: ${loveProfile.plays}`);
        this.button('Hikâyeyi yeniden oyna', () => this.newRun());
      }
    },
    skipQuestion() {
      if (this.phase === 'quiz-self') { this.nextQuestion(); return; }
      this.quizSkipped = true; this.quizCorrect = false; this.phase = 'quiz-result'; this.render();
    },
    guessQuestion(index) {
      this.guessAnswer = index; this.quizCorrect = index === this.selfAnswer; this.quizSkipped = false;
      if (this.quizCorrect) this.score += 10; this.phase = 'quiz-result'; this.render();
    },
    nextQuestion() {
      this.quizIndex++; this.selfAnswer = null; this.guessAnswer = null; this.quizSkipped = false;
      if (this.quizIndex >= this.quizDeck.length) this.startMemory();
      else { this.phase = 'quiz-self'; this.render(); }
    },
    startMemory() {
      const deck = coupleSymbols.flatMap((emoji, pair) => [{ emoji, pair, revealed: false, matched: false }, { emoji, pair, revealed: false, matched: false }]);
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      this.memoryCards = deck; this.memorySelected = []; this.memoryNeedsHide = false; this.memoryPairsFound = 0; this.phase = 'memory'; this.render();
    },
    pickMemory(index) {
      if (this.memoryNeedsHide) return;
      const card = this.memoryCards[index]; if (!card || card.revealed || card.matched) return;
      card.revealed = true; this.memorySelected.push(index);
      if (this.memorySelected.length === 2) {
        const [first, second] = this.memorySelected.map(item => this.memoryCards[item]);
        if (first.pair === second.pair) {
          first.matched = true; second.matched = true; this.memoryPairsFound++; this.score += 5; this.memorySelected = [];
          if (this.memoryPairsFound === coupleSymbols.length) this.phase = 'memory-result';
        } else this.memoryNeedsHide = true;
      }
      this.render();
    },
    hideMemoryCards() {
      this.memorySelected.forEach(index => { this.memoryCards[index].revealed = false; });
      this.memorySelected = []; this.memoryNeedsHide = false; this.render();
    },
    startSpeed() { this.speedPlayer = 0; this.speedResults = []; this.speedBonus = 0; this.phase = 'speed-ready'; this.render(); },
    startSpeedRun() { this.speedCount = 0; this.speedStartedAt = performance.now(); this.phase = 'speed-playing'; this.render(); },
    tapSpeed() {
      if (this.phase !== 'speed-playing') return;
      this.speedCount++;
      if (this.speedCount >= 10) {
        this.speedResults[this.speedPlayer] = Math.max(.1, (performance.now() - this.speedStartedAt) / 1000);
        this.phase = 'speed-result';
      }
      this.render();
    },
    showSpeedSummary() {
      const [recepTime, cansuTime] = this.speedResults;
      this.speedBonus = 10;
      this.score += this.speedBonus; this.phase = 'speed-summary';
    },
    startRoom() { this.roomStep = 0; this.roomDesign = {}; this.phase = 'room-design'; this.render(); },
    addRoomVisual() {
      const room = document.createElement('div');
      room.classList.add('room-stage', 'room-scene');
      room.dataset.theme = this.roomDesign.theme || 'night';
      room.dataset.seat = this.roomDesign.seat || 'sofa';
      room.dataset.light = this.roomDesign.light || 'floor-lamp';
      room.dataset.rug = this.roomDesign.rug || 'ornate';
      room.dataset.plant = this.roomDesign.plant || 'leafy';
      room.setAttribute('role', 'img');
      room.setAttribute('aria-label', 'Seçimlerinize göre düzenlenen romantik ve ayrıntılı oda görünümü');
      room.innerHTML = `<svg class="room-illustration" viewBox="0 0 900 480" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="roomWall" x2="0" y2="1"><stop stop-color="#544367"/><stop offset="1" stop-color="#34283e"/></linearGradient>
          <linearGradient id="roomFloor" x2="0" y2="1"><stop stop-color="#986f68"/><stop offset="1" stop-color="#59434c"/></linearGradient>
          <linearGradient id="windowSky" x2="0" y2="1"><stop stop-color="#253452"/><stop offset=".56" stop-color="#86627f"/><stop offset="1" stop-color="#e2a28f"/></linearGradient>
          <linearGradient id="glassGlow" x2="1" y2="1"><stop stop-color="#d4d9ff" stop-opacity=".05"/><stop offset="1" stop-color="#ffe5b0" stop-opacity=".42"/></linearGradient>
          <linearGradient id="sofaFabric" x2="0" y2="1"><stop stop-color="#c783a0"/><stop offset="1" stop-color="#784965"/></linearGradient>
          <linearGradient id="lampGlow" x2="0" y2="1"><stop stop-color="#ffe7ae" stop-opacity=".52"/><stop offset="1" stop-color="#ffc777" stop-opacity="0"/></linearGradient>
          <radialGradient id="roomWarmth"><stop stop-color="#ffc982" stop-opacity=".26"/><stop offset="1" stop-color="#ffc982" stop-opacity="0"/></radialGradient>
          <filter id="softShadow" x="-40%" y="-60%" width="180%" height="220%"><feGaussianBlur stdDeviation="12"/></filter>
          <filter id="lampBlur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="17"/></filter>
          <pattern id="floorLines" width="110" height="44" patternUnits="userSpaceOnUse"><path d="M0 43H110M55 0v43" stroke="#f1c5aa" stroke-opacity=".16" stroke-width="2"/><path d="M0 2H110" stroke="#241c28" stroke-opacity=".2" stroke-width="2"/></pattern>
        </defs>
        <rect width="900" height="480" fill="#211a29"/>
        <path class="room-wall" d="M25 22H875V353H25z" fill="url(#roomWall)"/>
        <path d="M25 22h18v331H25zM857 22h18v331h-18z" fill="#201a28" opacity=".45"/>
        <path class="wall-light" d="M39 36h822v309H39z" fill="url(#roomWarmth)"/>
        <path d="M25 350h850v18H25z" fill="#d2a18e" opacity=".6"/>
        <path class="room-floor" d="M0 367 900 367 900 480H0z" fill="url(#roomFloor)"/>
        <path d="M0 367 900 367 900 480H0z" fill="url(#floorLines)" opacity=".85"/>
        <path d="M0 369H900" stroke="#f9d6ba" stroke-opacity=".44" stroke-width="4"/>
        <g class="window">
          <rect x="82" y="72" width="211" height="229" rx="7" fill="#2a2234" stroke="#ddc8c6" stroke-width="11"/>
          <rect x="94" y="84" width="187" height="205" fill="url(#windowSky)"/>
          <path d="M95 225 Q140 196 188 220T281 214V289H95z" fill="#65566e" opacity=".66"/>
          <path d="M95 243 Q147 214 201 241T281 229V289H95z" fill="#b77988" opacity=".58"/>
          <circle cx="239" cy="126" r="20" fill="#ffe8c1" opacity=".94"/>
          <circle cx="247" cy="120" r="20" fill="#514663" opacity=".72"/>
          <g class="window-stars" fill="#fff0d6"><circle cx="132" cy="120" r="2.5"/><circle cx="179" cy="151" r="2"/><circle cx="119" cy="183" r="1.8"/><circle cx="211" cy="185" r="2.2"/></g>
          <path d="M187 84v205M94 187h187" stroke="#e8d4d2" stroke-width="8" opacity=".92"/>
          <path d="M99 87 177 87 99 199z" fill="url(#glassGlow)"/>
          <path class="curtain" d="M70 63q31 8 38 35l-8 216q-21-23-39-17zM296 63q-31 8-38 35l8 216q21-23 39-17z" fill="#6e405e"/>
          <path d="M79 79q20 54 13 210M290 78q-21 55-12 210" fill="none" stroke="#d48ea9" stroke-opacity=".45" stroke-width="8"/>
          <path d="M66 64h235" stroke="#d9c4c1" stroke-width="7" stroke-linecap="round"/>
        </g>
        <g class="wall-frame">
          <rect x="662" y="71" width="126" height="111" rx="4" fill="#372735" stroke="#dfc1ac" stroke-width="9"/>
          <rect x="673" y="82" width="104" height="89" fill="#796080"/>
          <path d="M674 150q20-31 39-11t25-13q19-28 39 4v41H674z" fill="#ce8b9d"/>
          <circle cx="725" cy="113" r="17" fill="#ffd9b8" opacity=".9"/>
          <path d="M705 164q20-25 40 0" fill="none" stroke="#ffe5d8" stroke-width="3"/>
        </g>
        <g class="floor-lamp">
          <ellipse cx="786" cy="207" rx="76" ry="115" fill="url(#lampGlow)" filter="url(#lampBlur)"/>
          <path d="M787 255v112m-30 0h60" fill="none" stroke="#d9b5a3" stroke-width="8" stroke-linecap="round"/>
          <path d="m754 116 66 0-12 91q-21 18-42 0z" fill="#e8c8a8"/>
          <path d="M760 129h54" stroke="#fff1cf" stroke-opacity=".62" stroke-width="5"/>
          <ellipse cx="787" cy="207" rx="24" ry="5" fill="#ffd694" opacity=".75"/>
        </g>
        <g class="fairy-lights" fill="#ffe5a6" stroke="#ffcf88" stroke-width="2">
          <path d="M339 55q45 45 90 0t90 0 90 0 90 0" fill="none" stroke="#aa7899" stroke-width="4"/>
          <circle class="bulb b1" cx="354" cy="70" r="8"/><circle class="bulb b2" cx="393" cy="78" r="8"/><circle class="bulb b3" cx="430" cy="69" r="8"/><circle class="bulb b1" cx="472" cy="61" r="8"/><circle class="bulb b2" cx="519" cy="68" r="8"/><circle class="bulb b3" cx="563" cy="76" r="8"/><circle class="bulb b1" cx="607" cy="67" r="8"/><circle class="bulb b2" cx="652" cy="61" r="8"/><circle class="bulb b3" cx="695" cy="69" r="8"/>
        </g>
        <g class="candle-set">
          <ellipse cx="729" cy="343" rx="61" ry="16" fill="#211a25" opacity=".25"/>
          <path d="M684 309h14v32h-14zM705 300h16v41h-16zM732 311h13v30h-13z" fill="#f4d8bd"/>
          <path d="M691 306q-8-13 0-20 8 8 0 20m22-4q-9-15 0-23 9 9 0 23m25 8q-7-12 0-18 8 8 0 18" fill="#ffd375"/>
          <circle cx="691" cy="309" r="20" fill="#ffc96e" opacity=".17" filter="url(#lampBlur)"/>
        </g>
        <g class="seat-sofa">
          <ellipse cx="510" cy="409" rx="202" ry="24" fill="#201927" opacity=".56" filter="url(#softShadow)"/>
          <path d="M358 317q0-38 39-38h222q39 0 39 38v72H358z" fill="url(#sofaFabric)"/>
          <path d="M344 326q-22 0-22 25v40q0 20 23 20h34v-89zm328 0q22 0 22 25v40q0 20-23 20h-34v-89z" fill="#8b5875"/>
          <path d="M370 346q0-18 20-18h73q20 0 20 18v62h-113zm126 0q0-18 20-18h73q20 0 20 18v62H496z" fill="#c889a3"/>
          <path d="M380 354v48m126-48v48m-131-78q1-24 27-24h205q26 0 27 24" fill="none" stroke="#f2c4d0" stroke-opacity=".46" stroke-width="4"/>
          <path d="M355 387h303v20H355z" fill="#69435c"/>
          <path d="m374 403-4 29h18l7-29m247 0 4 29h-18l-7-29" fill="#4a3545"/>
          <path d="M456 333q15-18 32 0-2 23-16 29-15-8-16-29m91 0q15-18 32 0-2 23-16 29-15-8-16-29" fill="#e8c0cb" opacity=".6"/>
        </g>
        <g class="seat-pouf">
          <ellipse cx="508" cy="408" rx="136" ry="22" fill="#201927" opacity=".54" filter="url(#softShadow)"/>
          <path d="M391 354q10-46 117-46t117 46l-14 51q-14 30-103 30t-103-30z" fill="url(#sofaFabric)"/>
          <ellipse cx="508" cy="355" rx="117" ry="36" fill="#d296ab"/>
          <ellipse cx="508" cy="358" rx="92" ry="23" fill="#e0adc0"/>
          <path d="M408 379q100 25 200 0M432 401v20m151-20v20" fill="none" stroke="#84546d" stroke-width="5"/>
          <path d="M465 351q16-14 31 0m20 0q16-14 31 0" fill="none" stroke="#f8dce0" stroke-width="4" stroke-linecap="round"/>
        </g>
        <g class="seat-daybed">
          <ellipse cx="510" cy="408" rx="202" ry="24" fill="#201927" opacity=".56" filter="url(#softShadow)"/>
          <path d="M346 324q0-33 33-33h275q33 0 33 33v73H346z" fill="#9a687f"/>
          <path d="M360 339h312v57H360z" fill="#c58a9d"/>
          <path d="M369 332q0-17 19-17h91q17 0 17 17v31h-127zm140 0q0-17 19-17h91q17 0 17 17v31H509z" fill="#efd3d4"/>
          <path d="M351 372h328v20H351zM367 393v34m294-34v34" fill="none" stroke="#725065" stroke-width="8"/>
          <path d="M388 340q21 0 47 21m102-21q21 0 47 21" fill="none" stroke="#fff1e7" stroke-opacity=".55" stroke-width="4"/>
        </g>
        <g class="rug rug-ornate">
          <ellipse cx="500" cy="427" rx="252" ry="35" fill="#6f455f" stroke="#dca0b2" stroke-width="6"/>
          <ellipse cx="500" cy="427" rx="229" ry="25" fill="none" stroke="#f1c7c4" stroke-opacity=".7" stroke-width="3"/>
          <path d="M500 406q16 21 0 42-16-21 0-42m-77 9q20 1 26 13-20 1-26-13m154 0q-20 1-26 13 20 1 26-13" fill="#edc3c4" opacity=".7"/>
        </g>
        <g class="rug rug-round">
          <ellipse cx="500" cy="429" rx="205" ry="33" fill="#8c596d" stroke="#ecc2c5" stroke-width="5"/>
          <ellipse cx="500" cy="429" rx="177" ry="22" fill="none" stroke="#e9bdc3" stroke-width="3" stroke-dasharray="8 7"/>
          <path d="M500 412v34m-18-17h36m-31-12 26 24m0-24-26 24" stroke="#e9bdc3" stroke-opacity=".7" stroke-width="3"/>
        </g>
        <g class="rug rug-crescent">
          <ellipse cx="500" cy="429" rx="211" ry="33" fill="#4e506e" stroke="#d1c4e7" stroke-width="5"/>
          <path d="M490 406a23 23 0 1 0 23 36 19 19 0 1 1-23-36z" fill="#f6e6bb"/>
          <circle cx="536" cy="419" r="4" fill="#f8e9c6"/><circle cx="556" cy="433" r="3" fill="#f8e9c6"/>
        </g>
        <g class="plant plant-leafy">
          <path d="M289 366h65l-7 61q-26 13-52 0z" fill="#b87c7d"/><path d="M285 365h73v12h-73z" fill="#e4b5a0"/>
          <path d="M322 365v-83m0 57q-37-5-40-43 33-4 40 43m0-24q36-8 40-42-34-2-40 42m0-1q-24-28-18-52 29 9 18 52m1-28q28-31 52-19-10 30-52 34" fill="none" stroke="#829b75" stroke-width="8" stroke-linecap="round"/>
          <path d="M316 350q-20-19-17-42m30 20q17-23 27-28m-29-8q-9-24-5-35" fill="none" stroke="#b3c48a" stroke-width="3"/>
        </g>
        <g class="plant plant-daisies">
          <path d="M289 366h65l-7 61q-26 13-52 0z" fill="#b87c7d"/><path d="M285 365h73v12h-73z" fill="#e4b5a0"/>
          <path d="M304 371v-60m22 58v-79m19 80v-57" stroke="#72936b" stroke-width="5"/>
          <g fill="#fff0d5"><circle cx="304" cy="304" r="8"/><circle cx="295" cy="311" r="8"/><circle cx="313" cy="311" r="8"/><circle cx="304" cy="319" r="8"/><circle cx="326" cy="284" r="8"/><circle cx="317" cy="291" r="8"/><circle cx="335" cy="291" r="8"/><circle cx="326" cy="299" r="8"/><circle cx="345" cy="307" r="8"/><circle cx="336" cy="314" r="8"/><circle cx="354" cy="314" r="8"/><circle cx="345" cy="322" r="8"/></g>
          <g fill="#e7ad60"><circle cx="304" cy="311" r="4"/><circle cx="326" cy="291" r="4"/><circle cx="345" cy="314" r="4"/></g>
        </g>
        <g class="plant plant-roses">
          <path d="M289 366h65l-7 61q-26 13-52 0z" fill="#b87c7d"/><path d="M285 365h73v12h-73z" fill="#e4b5a0"/>
          <path d="M305 369v-62m20 65v-78m21 78v-62" stroke="#6c8d67" stroke-width="5"/>
          <g fill="#c85e86"><circle cx="305" cy="301" r="9"/><circle cx="325" cy="284" r="10"/><circle cx="346" cy="302" r="9"/></g>
          <g fill="#f5b5c4"><circle cx="302" cy="299" r="4"/><circle cx="327" cy="282" r="4"/><circle cx="343" cy="300" r="4"/></g>
          <path d="M305 336q-20-16-22 0 15 8 22 0m20-16q19-18 23-3-10 14-23 3m19 33q-17-16-22-2 10 13 22 2" fill="#83a478"/>
        </g>
        <g class="side-table">
          <path d="M704 355h81l-8 11h-65z" fill="#d5aa93"/><path d="M713 366v36m63-36v36" stroke="#856354" stroke-width="7"/>
          <path d="M725 333h25l-3 20h-19z" fill="#d5e4dd" opacity=".72"/><path d="M728 338h18" stroke="#fff" stroke-opacity=".7" stroke-width="3"/>
          <path d="M759 343q13-9 19 0" fill="none" stroke="#dba6a6" stroke-width="4"/>
        </g>
      </svg>`;
      this.content.appendChild(room);
    },
    addDateVisual(scene, ending = false) {
      const world = document.createElement('div');
      world.classList.add('date-world');
      world.dataset.scene = scene.scene;
      world.dataset.mood = ending ? this.bestStyle() : this.lastDateStyle || 'cozy';
      world.dataset.step = ending ? 'final' : String(this.dateIndex + 1);
      world.innerHTML = dateWorldMarkup[scene.scene] || dateWorldMarkup.beach;
      const title = document.createElement('span');
      title.className = 'date-scene-label';
      title.textContent = ending ? 'BİRLİKTE YAZDIĞINIZ SON SAHNE' : `SAHNE ${this.dateIndex + 1} · ${scene.title.toLocaleUpperCase('tr-TR')}`;
      world.appendChild(title);
      this.content.appendChild(world);
    },
    chooseRoom(key, value) {
      this.roomDesign[key] = value; this.score += 3; this.roomStep++;
      if (this.roomStep >= roomParts.length) this.phase = 'room-result';
      this.render();
    },
    chooseDate(style) {
      this.dateStyles[style]++; this.lastDateStyle = style; this.score += 2; this.dateIndex++;
      if (this.dateIndex >= dateScenes.length) this.phase = 'ending'; this.render();
    },
    bestStyle() {
      return Object.keys(this.dateStyles).sort((a, b) => this.dateStyles[b] - this.dateStyles[a])[0];
    },
    newRun() {
      this.phase = 'intro'; this.score = 0; this.quizDeck = []; this.quizIndex = 0; this.selfAnswer = null; this.guessAnswer = null;
      this.quizCorrect = false; this.quizSkipped = false; this.memoryCards = []; this.memorySelected = [];
      this.memoryNeedsHide = false; this.memoryPairsFound = 0; this.speedPlayer = 0; this.speedResults = [];
      this.dateIndex = 0; this.dateStyles = { cozy: 0, adventure: 0, memories: 0 }; this.lastDateStyle = null; this.roomStep = 0; this.roomDesign = {}; this.saved = false; this.render();
    }
  };
  loveStory.init();

  const navalShips = [
    { id: 'frigate', name: 'Fırkateyn', length: 4 },
    { id: 'destroyer', name: 'Muhrip', length: 3 },
    { id: 'patrol', name: 'Devriye botu', length: 2 }
  ];
  const navalPlayers = ['Recep', 'Cansu'];
  const navalProfile = store.get('miniWorldBattleship', { recepWins: 0, cansuWins: 0, games: 0 });
  const navalBattle = {
    phase: 'intro', fleets: [[], []], shots: [[], []], placePlayer: 0, turn: 0,
    orientation: 'horizontal', selectedShip: 'frigate', lastShot: null, message: '', saved: false,
    get content() { return $('#battleshipContent'); },
    playerName(index) { return navalPlayers[index] || navalPlayers[0]; },
    enter() { this.render(); },
    makeNode(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.classList.add(...className.split(' '));
      if (text !== undefined) node.textContent = text;
      return node;
    },
    button(label, handler, className = 'naval-button') {
      const button = this.makeNode('button', className, label); button.type = 'button';
      button.addEventListener('click', handler); return button;
    },
    start() {
      this.fleets = [[], []]; this.shots = [[], []]; this.placePlayer = 0; this.turn = 0;
      this.orientation = 'horizontal'; this.selectedShip = 'frigate'; this.lastShot = null;
      this.message = 'İlk gemini seç, ardından tahtada başlangıç karesine dokun.'; this.saved = false;
      this.phase = 'placing'; this.render();
    },
    render() {
      const root = this.content;
      if (!root) return;
      root.replaceChildren();
      root.classList.remove('naval-intro', 'naval-placing', 'naval-handoff-place', 'naval-handoff-start', 'naval-handoff-turn', 'naval-playing', 'naval-shot-result', 'naval-finished');
      root.classList.add(`naval-${this.phase}`);
      if (this.phase === 'intro') this.renderIntro(root);
      else if (this.phase === 'placing') this.renderPlacement(root);
      else if (this.phase === 'handoff-place') this.renderHandoff(root, true);
      else if (this.phase === 'handoff-start') this.renderHandoff(root, false, true);
      else if (this.phase === 'handoff-turn') this.renderHandoff(root, false);
      else if (this.phase === 'playing') this.renderPlaying(root);
      else if (this.phase === 'shot-result') this.renderShotResult(root);
      else if (this.phase === 'finished') this.renderFinished(root);
    },
    renderIntro(root) {
      const card = this.makeNode('article', 'naval-intro-card');
      const art = this.makeNode('div', 'naval-hero-scene');
      art.innerHTML = `<svg viewBox="0 0 900 380" role="img" aria-label="Derin mavi sularda ilerleyen amiral gemisi"><defs><linearGradient id="navalIntroSky" x2="0" y2="1"><stop stop-color="#51405e"/><stop offset=".6" stop-color="#bd7194"/><stop offset="1" stop-color="#264c6b"/></linearGradient><linearGradient id="navalIntroSea" x2="0" y2="1"><stop stop-color="#32738d"/><stop offset="1" stop-color="#132b4c"/></linearGradient><linearGradient id="navalShipMetal" x2="0" y2="1"><stop stop-color="#f0a7c7"/><stop offset="1" stop-color="#834d77"/></linearGradient><filter id="navalGlow"><feGaussianBlur stdDeviation="12"/></filter></defs><rect width="900" height="270" fill="url(#navalIntroSky)"/><circle cx="695" cy="93" r="54" fill="#ffe1b1" opacity=".85"/><circle cx="695" cy="93" r="91" fill="#ffceaa" opacity=".22" filter="url(#navalGlow)"/><path d="M0 238q98-21 196 0t196 0 196 0 196 0 196 0v142H0z" fill="url(#navalIntroSea)"/><path d="M0 266q96-14 192 0t192 0 192 0 192 0 192 0m-850 48q88-12 176 0t176 0 176 0 176 0 176 0" fill="none" stroke="#a7e8ef" stroke-opacity=".42" stroke-width="5"/><path d="M177 225h548l-76 92H267z" fill="url(#navalShipMetal)" stroke="#ffd3e7" stroke-width="6"/><path d="M293 223v-69h255v69m-165-69v-48h102v48m-56-48V80h16v26" fill="#3c3654" stroke="#f4d6e9" stroke-width="6"/><path d="M351 181h39m41 0h39m41 0h39" stroke="#ffc5df" stroke-width="13" stroke-linecap="round"/><path d="M251 336q96-24 192 0t192 0" fill="none" stroke="#9de4e8" stroke-width="7" stroke-linecap="round"/><path d="m655 230 99-72m-12-3 15 3-3 15" fill="none" stroke="#ffe3b7" stroke-width="5" stroke-linecap="round"/></svg>`;
      card.appendChild(art);
      const title = this.makeNode('h2', '', 'Açık denizlerde taktik kapışma'); card.appendChild(title);
      const text = this.makeNode('p', '', 'İkiniz de filonuzu gizlice yerleştirin. Sırayla koordinat seçin; isabetleri takip ederek rakibin tüm gemilerini batırın.'); card.appendChild(text);
      const rules = this.makeNode('div', 'naval-rules');
      [['01', '8 × 8 deniz haritası'], ['02', '3 farklı gemi'], ['03', 'Tek telefonda iki kişi']].forEach(([number, label]) => {
        const item = this.makeNode('div', 'naval-rule'); item.append(this.makeNode('b', '', number), this.makeNode('span', '', label)); rules.appendChild(item);
      });
      card.appendChild(rules);
      const record = this.makeNode('p', 'naval-record', `Galibiyetler · Recep ${Number(navalProfile.recepWins) || 0} — Cansu ${Number(navalProfile.cansuWins) || 0}`); card.appendChild(record);
      card.appendChild(this.button('Filoları kur', () => this.start(), 'naval-button naval-button-primary'));
      root.appendChild(card);
    },
    renderHandoff(root, placement = false, begin = false) {
      const box = this.makeNode('article', 'naval-handoff-card');
      const badge = this.makeNode('div', 'naval-handoff-mark', begin ? '⟡' : '⚓'); box.appendChild(badge);
      let title, text, action;
      if (placement) {
        title = 'Telefonu Cansu’ya ver';
        text = 'Recep filosunu yerleştirdi. Cansu, bu ekran hazır olana kadar Recep’in gemi konumlarını göstermez.';
        action = 'Cansu’nun filosunu kur';
      } else if (begin) {
        title = 'Filolar hazır';
        text = 'İki filo da gizlice yerleştirildi. İlk atış için telefonu Recep’e verin.';
        action = 'Recep başlasın';
      } else {
        title = `Sıra ${this.playerName(this.turn)}’te`;
        text = 'Tahta gizlendi. Telefonu sıradaki oyuncuya verin; hazır olduğunda devam düğmesine bassın.';
        action = `${this.playerName(this.turn)} hazır`;
      }
      box.append(this.makeNode('span', 'naval-kicker', 'DENİZ OPERASYONU'), this.makeNode('h2', '', title), this.makeNode('p', '', text));
      const strip = this.makeNode('div', 'naval-pass-strip');
      [0, 1].forEach(index => {
        const item = this.makeNode('div', `naval-player-chip${(!placement && !begin && index === this.turn) || (placement && index === 1) || (begin && index === 0) ? ' active' : ''}`);
        const img = this.makeNode('img'); img.src = index === 0 ? 'assets/recep-kafa.jpeg' : 'assets/cansu-opucuk.jpeg'; img.alt = '';
        item.append(img, this.makeNode('span', '', this.playerName(index))); strip.appendChild(item);
      });
      box.appendChild(strip);
      box.appendChild(this.button(action, () => {
        if (placement) { this.placePlayer = 1; this.selectedShip = 'frigate'; this.message = 'Cansu’nun filosu. Önce gemiyi seç, ardından tahtada yerleştir.'; this.phase = 'placing'; }
        else if (begin) { this.turn = 0; this.phase = 'playing'; soundFx('start'); }
        else this.phase = 'playing';
        this.render();
      }, 'naval-button naval-button-primary'));
      root.appendChild(box);
    },
    renderPlacement(root) {
      const player = this.placePlayer, placed = this.fleets[player];
      const bar = this.makeNode('div', 'naval-topbar');
      const identity = this.makeNode('div', 'naval-current-player');
      const portrait = this.makeNode('img'); portrait.src = player === 0 ? 'assets/recep-kafa.jpeg' : 'assets/cansu-opucuk.jpeg'; portrait.alt = '';
      identity.append(portrait, this.makeNode('span', '', `${this.playerName(player)} · FİLO KURULUMU`));
      const sound = this.soundButton(); bar.append(identity, sound); root.appendChild(bar);
      const boardCard = this.makeNode('div', 'naval-board-card');
      boardCard.append(this.makeNode('p', 'naval-instruction', this.message || 'Bir gemi seç, yatay/dikey yön belirle ve tahtada başlangıç karesine dokun.'));
      boardCard.appendChild(this.makeBoard(player, 'placement'));
      root.appendChild(boardCard);
      const picker = this.makeNode('div', 'naval-fleet-picker');
      navalShips.forEach(ship => {
        const used = placed.some(item => item.id === ship.id);
        const button = this.button('', () => { this.selectedShip = ship.id; this.message = `${ship.name} seçildi · ${ship.length} kare`; this.render(); }, `naval-ship-choice${this.selectedShip === ship.id ? ' selected' : ''}${used ? ' placed' : ''}`);
        button.disabled = used;
        const mark = this.makeNode('span', 'naval-ship-mark');
        for (let i = 0; i < ship.length; i++) mark.appendChild(this.makeNode('i', ''));
        button.append(mark, this.makeNode('b', '', ship.name), this.makeNode('small', '', used ? 'Yerleştirildi' : `${ship.length} kare`));
        picker.appendChild(button);
      });
      root.appendChild(picker);
      const orientation = this.makeNode('div', 'naval-placement-row');
      orientation.append(this.button(this.orientation === 'horizontal' ? '↔ Yatay seçili' : '↔ Yatay', () => { this.orientation = 'horizontal'; this.render(); }, `naval-button naval-direction${this.orientation === 'horizontal' ? ' selected' : ''}`));
      orientation.append(this.button(this.orientation === 'vertical' ? '↕ Dikey seçili' : '↕ Dikey', () => { this.orientation = 'vertical'; this.render(); }, `naval-button naval-direction${this.orientation === 'vertical' ? ' selected' : ''}`));
      root.appendChild(orientation);
      const controls = this.makeNode('div', 'naval-placement-row naval-placement-actions');
      controls.append(this.button('Rastgele yerleştir', () => { this.randomizeFleet(player); this.message = 'Filo hazır. Gemilerin yerini gözden geçir.'; this.render(); }, 'naval-button naval-button-quiet'));
      controls.append(this.button('Son gemiyi geri al', () => { const removed = this.fleets[player].pop(); if (removed) { this.selectedShip = removed.id; this.message = `${removed.name} geri alındı.`; } this.render(); }, 'naval-button naval-button-quiet'));
      root.appendChild(controls);
      const done = this.button(placed.length === navalShips.length ? 'Filoyu onayla' : `${placed.length}/${navalShips.length} gemi yerleştirildi`, () => this.finishPlacement(), 'naval-button naval-button-primary naval-finish');
      done.disabled = placed.length !== navalShips.length;
      root.appendChild(done);
    },
    makeBoard(player, mode) {
      const board = this.makeNode('div', 'naval-board');
      board.setAttribute('role', 'grid'); board.setAttribute('aria-label', mode === 'placement' ? `${this.playerName(player)} filo yerleşim tahtası` : `${this.playerName(player)} için hedef tahtası`);
      board.appendChild(this.makeNode('span', 'naval-corner'));
      'ABCDEFGH'.split('').forEach(letter => board.appendChild(this.makeNode('span', 'naval-axis naval-axis-letter', letter)));
      for (let row = 0; row < 8; row++) {
        board.appendChild(this.makeNode('span', 'naval-axis naval-axis-number', String(row + 1)));
        for (let column = 0; column < 8; column++) {
          const index = row * 8 + column;
          const cell = this.makeNode('button', 'naval-cell'); cell.type = 'button'; cell.dataset.index = String(index);
          const label = `${'ABCDEFGH'[column]}${row + 1}`;
          if (mode === 'placement') {
            const ship = this.fleets[player].find(item => item.cells.includes(index));
            if (ship) {
              const position = ship.cells.indexOf(index);
              cell.classList.add('naval-has-ship');
              if (position === 0) cell.classList.add('naval-ship-start');
              if (position === ship.cells.length - 1) cell.classList.add('naval-ship-end');
              if (ship.orientation === 'vertical') cell.classList.add('naval-ship-vertical');
              cell.setAttribute('aria-label', `${label}, ${ship.name}`);
            } else cell.setAttribute('aria-label', `${label}, boş deniz karesi`);
            cell.addEventListener('click', () => this.placeShipAt(index));
          } else {
            const shot = this.shots[player].find(item => item.index === index);
            if (shot) {
              cell.disabled = true; cell.classList.add(shot.hit ? 'naval-shot-hit' : 'naval-shot-miss');
              cell.textContent = shot.hit ? '×' : '·';
              cell.setAttribute('aria-label', `${label}, ${shot.hit ? 'isabet' : 'ıskalama'}`);
            } else {
              cell.setAttribute('aria-label', `${label}, hedefe ateş et`);
              cell.addEventListener('click', () => this.fireAt(index));
            }
          }
          board.appendChild(cell);
        }
      }
      return board;
    },
    renderPlaying(root) {
      const hud = this.makeNode('div', 'naval-hud');
      const active = this.makeNode('div', 'naval-turn-chip');
      const portrait = this.makeNode('img'); portrait.src = this.turn === 0 ? 'assets/recep-kafa.jpeg' : 'assets/cansu-opucuk.jpeg'; portrait.alt = '';
      active.append(portrait, this.makeNode('span', '', `SIRA ${this.playerName(this.turn).toLocaleUpperCase('tr-TR')}`));
      const hits = this.shots[this.turn].filter(shot => shot.hit).length;
      const hitScore = this.makeNode('div', 'naval-score-chip'); hitScore.append(this.makeNode('small', '', 'İSABET'), this.makeNode('b', '', String(hits)));
      hud.append(active, hitScore, this.soundButton(), this.button('Yeni oyun', () => this.start(), 'naval-button naval-reset-button'));
      root.appendChild(hud);
      const hint = this.makeNode('div', 'naval-aim-hint');
      hint.append(this.makeNode('b', '', `${this.playerName(this.turn)} hedefte`), this.makeNode('span', '', `· ${this.playerName(1 - this.turn)} filosuna ateş et`));
      root.appendChild(hint);
      const boardCard = this.makeNode('div', 'naval-board-card naval-target-card');
      boardCard.append(this.makeNode('p', 'naval-instruction', 'Rakibin gemileri gizli. Daha önce ateş etmediğin bir kareyi seç.'), this.makeBoard(this.turn, 'target'));
      const legend = this.makeNode('div', 'naval-legend');
      legend.append(this.makeNode('span', 'legend-hit', '× İsabet'), this.makeNode('span', 'legend-miss', '· Iska'), this.makeNode('span', 'legend-open', '○ Bekleyen kare'));
      boardCard.appendChild(legend); root.appendChild(boardCard);
      const tally = this.makeNode('div', 'naval-tally');
      [0, 1].forEach(player => {
        const playerHits = this.shots[player].filter(shot => shot.hit).length;
        const score = this.makeNode('div', `naval-mini-score${player === this.turn ? ' active' : ''}`);
        score.append(this.makeNode('span', '', this.playerName(player)), this.makeNode('b', '', `${playerHits} isabet`)); tally.appendChild(score);
      });
      root.appendChild(tally);
    },
    soundButton() {
      const button = this.button(soundOn ? '🔊' : '🔇', () => { soundOn = !soundOn; store.set('miniWorldSoundV2', soundOn); syncSoundButtons(); }, 'naval-icon-button');
      button.id = 'battleshipSound'; button.setAttribute('aria-label', `Amiral Battı sesini ${soundOn ? 'kapat' : 'aç'}`); button.setAttribute('aria-pressed', String(soundOn)); return button;
    },
    placeShipAt(index) {
      const playerShips = this.fleets[this.placePlayer];
      const template = navalShips.find(ship => ship.id === this.selectedShip && !playerShips.some(item => item.id === ship.id));
      if (!template) { this.message = 'Önce yerleştirilmemiş bir gemi seç.'; this.render(); return; }
      const row = Math.floor(index / 8), column = index % 8, cells = [];
      for (let offset = 0; offset < template.length; offset++) {
        const nextRow = row + (this.orientation === 'vertical' ? offset : 0);
        const nextColumn = column + (this.orientation === 'horizontal' ? offset : 0);
        if (nextRow > 7 || nextColumn > 7) { this.message = 'Bu gemi tahtanın dışına taşıyor. Başka kare veya yön seç.'; this.render(); return; }
        cells.push(nextRow * 8 + nextColumn);
      }
      if (playerShips.some(ship => ship.cells.some(cell => cells.includes(cell)))) { this.message = 'Gemiler üst üste binemez. Başka başlangıç karesi seç.'; this.render(); return; }
      playerShips.push({ ...template, cells, orientation: this.orientation });
      const next = navalShips.find(ship => !playerShips.some(item => item.id === ship.id));
      this.selectedShip = next?.id || null;
      this.message = next ? `${template.name} yerleşti. Şimdi ${next.name} gemisini seç.` : 'Filo tamamlandı. Düzenini kontrol edip onayla.';
      soundFx('collect'); this.render();
    },
    randomizeFleet(player) {
      const result = [], occupied = new Set();
      const placeNext = shipIndex => {
        if (shipIndex === navalShips.length) return true;
        const ship = navalShips[shipIndex], candidates = [];
        for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) {
          for (const orientation of ['horizontal', 'vertical']) {
            const cells = [];
            for (let offset = 0; offset < ship.length; offset++) {
              const nextRow = row + (orientation === 'vertical' ? offset : 0), nextColumn = column + (orientation === 'horizontal' ? offset : 0);
              if (nextRow > 7 || nextColumn > 7) break;
              cells.push(nextRow * 8 + nextColumn);
            }
            if (cells.length === ship.length && cells.every(cell => !occupied.has(cell))) candidates.push({ cells, orientation });
          }
        }
        for (let index = candidates.length - 1; index > 0; index--) { const j = Math.floor(Math.random() * (index + 1)); [candidates[index], candidates[j]] = [candidates[j], candidates[index]]; }
        for (const candidate of candidates) {
          candidate.cells.forEach(cell => occupied.add(cell)); result.push({ ...ship, ...candidate });
          if (placeNext(shipIndex + 1)) return true;
          result.pop(); candidate.cells.forEach(cell => occupied.delete(cell));
        }
        return false;
      };
      if (placeNext(0)) { this.fleets[player] = result; this.selectedShip = null; }
    },
    finishPlacement() {
      if (this.fleets[this.placePlayer].length !== navalShips.length) { this.message = 'Devam etmeden önce üç gemiyi de yerleştir.'; this.render(); return; }
      this.phase = this.placePlayer === 0 ? 'handoff-place' : 'handoff-start'; this.render();
    },
    fireAt(index) {
      if (this.phase !== 'playing' || this.shots[this.turn].some(shot => shot.index === index)) return;
      const target = this.fleets[1 - this.turn].find(ship => ship.cells.includes(index));
      const shot = { index, hit: Boolean(target), shipId: target?.id || '', shipName: target?.name || '', player: this.turn, coordinate: `${'ABCDEFGH'[index % 8]}${Math.floor(index / 8) + 1}` };
      this.shots[this.turn].push(shot); this.lastShot = shot;
      const fired = new Set(this.shots[this.turn].filter(item => item.hit).map(item => item.index));
      if (target) shot.sunk = target.cells.every(cell => fired.has(cell));
      const allFound = this.fleets[1 - this.turn].every(ship => ship.cells.every(cell => fired.has(cell)));
      if (allFound) {
        this.phase = 'finished';
        if (!this.saved) {
          const winnerKey = this.turn === 0 ? 'recepWins' : 'cansuWins';
          navalProfile[winnerKey] = (Number(navalProfile[winnerKey]) || 0) + 1;
          navalProfile.games = (Number(navalProfile.games) || 0) + 1; store.set('miniWorldBattleship', navalProfile); this.saved = true;
        }
        soundFx('navalVictory');
      } else {
        this.phase = 'shot-result'; soundFx(shot.sunk ? 'navalSink' : shot.hit ? 'navalHit' : 'navalMiss');
      }
      this.render();
    },
    renderShotResult(root) {
      const shot = this.lastShot;
      const box = this.makeNode('article', `naval-shot-card${shot?.hit ? ' hit' : ' miss'}`);
      const title = shot?.sunk ? 'Gemi battı!' : shot?.hit ? 'Tam isabet!' : 'Iska!';
      const line = shot?.sunk ? `${this.playerName(shot.player)}, rakibin ${shot.shipName} gemisini batırdı.` : shot?.hit ? `${this.playerName(shot.player)} rakip gemiyi buldu.` : `${this.playerName(shot.player)} açık denize ateş etti.`;
      box.appendChild(this.makeNode('div', 'naval-shot-mark', shot?.hit ? '×' : '·'));
      box.append(this.makeNode('span', 'naval-kicker', `${shot?.coordinate || ''} · ATIŞ SONUCU`), this.makeNode('h2', '', title), this.makeNode('p', '', line));
      const track = this.makeNode('div', 'naval-result-wave'); track.innerHTML = '<span></span><span></span><span></span>'; box.appendChild(track);
      box.appendChild(this.button('Tahtayı gizle ve sırayı ver', () => { this.turn = 1 - this.turn; this.phase = 'handoff-turn'; this.render(); }, 'naval-button naval-button-primary'));
      root.appendChild(box);
    },
    renderFinished(root) {
      const winner = this.turn, box = this.makeNode('article', 'naval-finish-card');
      const portrait = this.makeNode('img', 'naval-winner-photo'); portrait.src = winner === 0 ? 'assets/recep-kafa.jpeg' : 'assets/cansu-opucuk.jpeg'; portrait.alt = `${this.playerName(winner)} portresi`;
      box.append(portrait, this.makeNode('span', 'naval-kicker', 'DENİZLERİN AMİRİ'), this.makeNode('h2', '', `${this.playerName(winner)} kazandı!`), this.makeNode('p', '', 'Rakibin filosundaki bütün gemileri buldun. Rövanşa hazır mısınız?'));
      const stats = this.makeNode('div', 'naval-final-stats');
      stats.append(this.makeNode('span', '', `Recep · ${Number(navalProfile.recepWins) || 0} galibiyet`), this.makeNode('span', '', `Cansu · ${Number(navalProfile.cansuWins) || 0} galibiyet`)); box.appendChild(stats);
      box.append(this.button('Rövanş başlat', () => this.start(), 'naval-button naval-button-primary'), this.button('Ana menüye dön', () => showScreen('homeScreen'), 'naval-button naval-button-quiet'));
      root.appendChild(box);
    }
  };
  navalBattle.render();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}), { once: true });
  }
})();
