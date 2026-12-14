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
        bonk: [[500, 220, .12, .17, 'triangle']]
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
    ['birdSound', 'rescueSound'].forEach(id => {
      const button = $(`#${id}`); if (button) { button.textContent = label; button.setAttribute('aria-label', `${id === 'birdSound' ? 'Kafa Kafaya' : 'Kurtarma oyunu'} sesini ${soundOn ? 'kapat' : 'aç'}`); }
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
  const bursts = { glove: ['POF!', 'BOP!', 'PİNG!', 'ŞAP!'], foam: ['PÜF!', 'FOŞ!', 'PONK!', 'VUP!'], hammer: ['TIK!', 'DONG!', 'TONG!', 'TING!'] };
  const particles = ['✦', '★', '♡', '✧', '☁', '💫', '♪'];
  let bonkCount = Math.max(0, Number(store.get('miniWorldBonks', 0)) || 0);
  let selectedTool = 'glove';
  let energy = 100;
  let energyTimer = 0;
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

  function updateBonkCount() { $('#bonkCount').textContent = bonkCount; }
  function renderEnergy() { $('#energyFill').style.width = `${Math.round(energy)}%`; }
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
    $('#stageMessage').textContent = selectedTool === 'foam' ? 'Yumuşacık köpük sopası hazır!' : selectedTool === 'hammer' ? 'Oyuncak tokmak: minik bir TIK!' : 'Dokun da kahkaha başlasın!';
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
      } else {
        // Toy mallet: a little descending whistle and a springy boing.
        sweep(940, 360, 0, .12, .1, 'sine'); sweep(145, 520, .06, .12, .14, 'triangle');
        sweep(520, 105, .18, .2, .13, 'sine'); sweep(300, 85, .23, .16, .07, 'triangle');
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
    energy = Math.max(12, energy - 5); renderEnergy();
    character.classList.remove('bonked'); void character.offsetWidth; character.classList.add('bonked');
    if (bonkCount % 10 === 0 || bonkCount % 25 === 0) {
      character.classList.remove('celebrating'); stage.classList.remove('stage-party'); void character.offsetWidth;
      character.classList.add('celebrating'); stage.classList.add('stage-party');
      window.setTimeout(() => { character.classList.remove('celebrating'); stage.classList.remove('stage-party'); }, 850);
    }
    const burst = $('#comicBurst'); burst.innerHTML = `<span>${bursts[selectedTool][Math.floor(Math.random() * bursts[selectedTool].length)]}</span> <span class="emoji">${selectedTool === 'glove' ? '🥊' : selectedTool === 'foam' ? '🫧' : '🔨'}</span>`;
    burst.classList.remove('show'); void burst.offsetWidth; burst.classList.add('show');
    makeParticles(); playPop();
    if (navigator.vibrate) navigator.vibrate(24);
    const milestone = bonkCount % 25 === 0 ? 'Çeyrek asır kahkaha! Recep alkış istiyor! 👏' : bonkCount % 10 === 0 ? `${bonkCount} dokunuş! Cansu’nun rekoru geliyor! 🏆` : funnyMessages[Math.floor(Math.random() * funnyMessages.length)];
    if (energy <= 20) {
      $('#stageMessage').textContent = 'Recep: Cansu, seni seviyorum! 💜';
      playRecordedVoice('love');
    } else {
      $('#stageMessage').textContent = milestone;
      if (bonkCount % 5 === 0) playRecordedVoice('funny');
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
    bonkCount = 0; store.set('miniWorldBonks', bonkCount); updateBonkCount(); energy = 100; loveLinePlayed = false; stopRecordedVoice(); renderEnergy();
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
  window.setInterval(() => { if (energy < 100) { energy = Math.min(100, energy + 1.4); if (energy >= 70) loveLinePlayed = false; renderEnergy(); } }, 150);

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
    { icon: '🌅', text: 'Sahil boyunca gün batımı başlıyor. İlk ne yapalım?', options: [{ label: 'Yan yana oturup manzarayı izleyelim', style: 'cozy' }, { label: 'Kıyıda yeni bir yer keşfedelim', style: 'adventure' }, { label: 'Birbirimize komik bir anımızı anlatalım', style: 'memories' }] },
    { icon: '🎡', text: 'Lunaparkın ışıkları yanıyor. Sıradaki planımız?', options: [{ label: 'Dönme dolapta sakin bir tur', style: 'cozy' }, { label: 'En hızlı oyuncağa birlikte binmek', style: 'adventure' }, { label: 'Fotoğraf kabininde komik pozlar', style: 'memories' }] },
    { icon: '🌙', text: 'Gecenin sonunda gökyüzü yıldızlarla dolu. Bu anı nasıl tamamlayalım?', options: [{ label: 'Sessizce yıldızları seyredelim', style: 'cozy' }, { label: 'Gece yürüyüşüne çıkalım', style: 'adventure' }, { label: 'Birbirimize güzel bir dilek söyleyelim', style: 'memories' }] }
  ];
  const coupleEndings = {
    cozy: { icon: '🧸', title: 'Sıcacık bir hikâye', text: 'Sizin en güzel maceranız; sakin anları, uzun sohbetleri ve yan yana olmayı paylaşmak.' },
    adventure: { icon: '✨', title: 'Bitmeyen keşif', text: 'Birlikte yeni yerler görmeye, bol bol gülmeye ve her köşede başka bir anı bulmaya hazırsınız.' },
    memories: { icon: '💌', title: 'Anı koleksiyonu', text: 'Sizin hikâyeniz küçük sürprizler, tatlı şakalar ve tekrar tekrar anlatacağınız anlarla dolu.' }
  };
  const coupleSymbols = ['🌙', '🌷', '☕', '🍓', '🎵', '💌'];
  const roomParts = [
    { key: 'theme', title: 'Önce duvarın havasını seçin', choices: [{ label: 'Gül kurusu', value: 'rose', emoji: '🌹' }, { label: 'Gece moru', value: 'night', emoji: '🌙' }, { label: 'Deniz camı', value: 'sea', emoji: '🌊' }] },
    { key: 'seat', title: 'Odanın rahat köşesine ne koyalım?', choices: [{ label: 'Yumuşak koltuk', value: '🛋️' }, { label: 'Pencere kenarı puf', value: '🪑' }, { label: 'Birlikte uzanmalık sedir', value: '🛏️' }] },
    { key: 'light', title: 'Akşam ışığı nasıl olsun?', choices: [{ label: 'Sıcacık abajur', value: '🏮' }, { label: 'Minik mum ışıkları', value: '🕯️' }, { label: 'Yıldızlı ışık zinciri', value: '✨' }] },
    { key: 'rug', title: 'Zemine hangi dokunuş yakışır?', choices: [{ label: 'Çiçek desenli halı', value: '🌸' }, { label: 'Ay şeklinde kilim', value: '🌙' }, { label: 'Renkli yuvarlak halı', value: '🟣' }] },
    { key: 'plant', title: 'Son olarak hangi bitkiyi ekleyelim?', choices: [{ label: 'Papatyalar', value: '🌼' }, { label: 'Minik salon bitkisi', value: '🪴' }, { label: 'Gül dalları', value: '🌹' }] }
  ];
  const loveProfile = store.get('miniWorldCoupleStory', { best: 0, plays: 0 });
  const loveStory = {
    phase: 'intro', score: 0, quizDeck: [], questionPoolSize: coupleQuestions.length, quizIndex: 0, selfAnswer: null, guessAnswer: null, quizCorrect: false, quizSkipped: false,
    memoryCards: [], memorySelected: [], memoryNeedsHide: false, memoryPairsFound: 0,
    speedPlayer: 0, speedCount: 0, speedStartedAt: 0, speedResults: [], dateIndex: 0,
    dateStyles: { cozy: 0, adventure: 0, memories: 0 }, roomStep: 0, roomDesign: {}, saved: false,
    get content() { return $('#loveContent'); },
    init() { this.render(); },
    enter() { this.render(); },
    button(label, action, options = {}) {
      const button = document.createElement('button'); button.type = 'button';
      button.classList.add(options.memory ? 'love-memory-card' : 'love-choice');
      if (options.variant) button.classList.add(options.variant);
      if (options.index !== undefined) button.dataset.index = String(options.index);
      button.textContent = label; button.addEventListener('click', action); this.content.appendChild(button); return button;
    },
    note(text, className = 'love-note') {
      const note = document.createElement('p'); note.classList.add(className); note.textContent = text; this.content.appendChild(note); return note;
    },
    setScene(icon, title, text, chapter) {
      $('#loveSceneIcon').textContent = icon; $('#loveSceneTitle').textContent = title;
      $('#loveSceneText').textContent = text; $('#loveChapterLabel').textContent = chapter;
      $('#loveScore').textContent = this.score; $('#loveBest').textContent = Number(loveProfile.best) || 0;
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
        this.setScene('🛋️', 'Birlikte hayalinizdeki odayı kurun', `Sıra ${player}'te · ${part.title}`, `4. BÖLÜM · ${this.roomStep + 1}/${roomParts.length}`);
        this.addRoomVisual();
        part.choices.forEach(choice => this.button(choice.label, () => this.chooseRoom(part.key, choice.value)));
      } else if (this.phase === 'room-result') {
        this.setScene('🏡', 'Ortak odanız hazır!', 'Her seçiminizi odaya yerleştirdik. Tasarımınıza bakın; şimdi randevu hikâyenizin finalini seçin.', '4. BÖLÜM · TAMAMLANDI');
        this.addRoomVisual();
        this.button('Randevu hikâyesine geç', () => { this.phase = 'story-choice'; this.dateIndex = 0; this.render(); });
      } else if (this.phase === 'story-choice') {
        const scene = dateScenes[this.dateIndex];
        this.setScene(scene.icon, 'Randevuda sıradaki an', scene.text, `5. BÖLÜM · ${this.dateIndex + 1}/${dateScenes.length}`);
        scene.options.forEach(option => this.button(option.label, () => this.chooseDate(option.style)));
      } else if (this.phase === 'ending') {
        const ending = coupleEndings[this.bestStyle()];
        if (!this.saved) {
          this.saved = true; loveProfile.plays = (Number(loveProfile.plays) || 0) + 1;
          loveProfile.best = Math.max(Number(loveProfile.best) || 0, this.score); store.set('miniWorldCoupleStory', loveProfile);
        }
        this.setScene(ending.icon, ending.title, ending.text, 'HİKÂYENİZ TAMAMLANDI');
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
      const room = document.createElement('div'); room.classList.add('room-stage');
      room.dataset.theme = this.roomDesign.theme || 'night';
      const add = (className, content) => { const item = document.createElement('span'); item.classList.add(className); item.textContent = content; room.appendChild(item); };
      add('room-window', this.roomDesign.theme === 'rose' ? '🌅' : this.roomDesign.theme === 'sea' ? '🌊' : '🌙');
      add('room-wall-art', '💞'); add('room-seat', this.roomDesign.seat || '🛋️');
      add('room-light', this.roomDesign.light || '🏮'); add('room-rug', this.roomDesign.rug || '🌸');
      add('room-plant', this.roomDesign.plant || '🪴');
      const floor = document.createElement('div'); floor.classList.add('room-floor'); room.appendChild(floor);
      this.content.appendChild(room);
    },
    chooseRoom(key, value) {
      this.roomDesign[key] = value; this.score += 3; this.roomStep++;
      if (this.roomStep >= roomParts.length) this.phase = 'room-result';
      this.render();
    },
    chooseDate(style) {
      this.dateStyles[style]++; this.score += 2; this.dateIndex++;
      if (this.dateIndex >= dateScenes.length) this.phase = 'ending'; this.render();
    },
    bestStyle() {
      return Object.keys(this.dateStyles).sort((a, b) => this.dateStyles[b] - this.dateStyles[a])[0];
    },
    newRun() {
      this.phase = 'intro'; this.score = 0; this.quizDeck = []; this.quizIndex = 0; this.selfAnswer = null; this.guessAnswer = null;
      this.quizCorrect = false; this.quizSkipped = false; this.memoryCards = []; this.memorySelected = [];
      this.memoryNeedsHide = false; this.memoryPairsFound = 0; this.speedPlayer = 0; this.speedResults = [];
      this.dateIndex = 0; this.dateStyles = { cozy: 0, adventure: 0, memories: 0 }; this.roomStep = 0; this.roomDesign = {}; this.saved = false; this.render();
    }
  };
  loveStory.init();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}), { once: true });
  }
})();
