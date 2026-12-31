/**
 * Vampir Köylü, ana ekran: durum makinesi, zamanlayıcılar, gece/oylama çözümü ve sahne.
 *
 * Telefonlara parça parça olay değil, her değişiklikte o oyuncunun görmesi gereken ekranın
 * tamamı (VK_VIEW) gönderilir. Kopan telefon bu yüzden tek mesajla kaldığı yere döner ve
 * hiçbir telefona başkasının gizli bilgisi gitmez.
 */
import { MSG } from '../../core/protocol.js';
import manifest from './manifest.js';
import { Narrator, TONE, hasTurkishVoice } from './narrator.js';
import {
  MIN_PLAYERS, PASS, ROLE, ROLE_INFO, TEAM,
  countChoices, dealRoles, doctorTargets, finalVampireTarget, findWinner, isLiving,
  majorityChoice, resolveVote, roleCounts, seerTargets, vampireTargets,
} from './roles.js';

const PHASE = Object.freeze({
  SETUP: 'SETUP',
  ROLE_REVEAL: 'ROLE_REVEAL',
  NIGHT_START: 'NIGHT_START',
  NIGHT_VAMPIRE: 'NIGHT_VAMPIRE',
  NIGHT_DOCTOR: 'NIGHT_DOCTOR',
  NIGHT_SEER: 'NIGHT_SEER',
  DAY_REVEAL: 'DAY_REVEAL',
  DAY_DISCUSSION: 'DAY_DISCUSSION',
  DAY_VOTE: 'DAY_VOTE',
  WIN_CHECK: 'WIN_CHECK',
  GAME_OVER: 'GAME_OVER',
});

/** Süreler (sn). Tartışma süresi ayarlardan gelir. */
const SECONDS = { reveal: 45, vampire: 30, doctor: 25, seer: 25, seerResult: 6, vote: 45 };

const NIGHT_ROLES = {
  [ROLE.VAMPIRE]: {
    phase: PHASE.NIGHT_VAMPIRE, seconds: SECONDS.vampire,
    wake: 'Vampirler gözlerini açsın ve bir kişiyi seçsin.', sleep: 'Vampirler gözlerini kapatsın.',
  },
  [ROLE.DOCTOR]: {
    phase: PHASE.NIGHT_DOCTOR, seconds: SECONDS.doctor,
    wake: 'Doktor gözlerini açsın ve korumak istediği kişiyi seçsin.', sleep: 'Doktor gözlerini kapatsın.',
  },
  [ROLE.SEER]: {
    phase: PHASE.NIGHT_SEER, seconds: SECONDS.seer,
    wake: 'Kahin gözlerini açsın ve kimliğini görmek istediği kişiyi seçsin.', sleep: 'Kahin gözlerini kapatsın.',
  },
};

const SETTINGS_KEY = 'airpad.vampir-koylu.ayarlar';
const CANCELLED = Symbol('oyun sıfırlandı');

class VampireGame {
  #api;
  #narrator = new Narrator();
  #settings = loadSettings();
  #players = new Map(); // id -> { id, name, color, connected, role, alive, ready }
  #scene;
  #clock;

  #phase = PHASE.SETUP;
  #round = 0;
  #step = 0;            // Her yeni adımda artar; telefondan geç gelen eski seçimleri ayıklar
  #subtitle = '';
  #gate = null;         // Şu an beklenen şey (süre, seçim ya da anons)
  #endsAt = null;
  #skip = false;
  #warned = false;

  #actingRole = null;   // Gece gözü açık olan rol
  #choices = new Map(); // Bu adımdaki seçimler: vampir hedefleri ya da oylar
  #protectedId = null;
  #lastProtectedId = null;
  #seerResult = null;   // { id, isVampire }
  #candidates = null;   // Oylama açıkken aday kimlikleri
  #tally = null;        // Oylama sonucu evlerin üstünde gösterilir
  #winner = null;
  #sentViews = new Map();

  constructor(api) {
    this.#api = api;
    for (const player of api.players) this.#addPlayer(player);
    this.#scene = new Scene(api.container, this.#settings, {
      start: () => this.start(),
      skip: () => this.#skipPhase(),
      reset: () => this.#reset(),
      leave: () => api.endGame(),
      change: (key, value) => this.#changeSetting(key, value),
      touch: () => this.#narrator.unlock(),
    });
    this.#narrator.enabled = this.#settings.voice;
    this.#narrator.unlock(); // "Başlat" tıklaması hâlâ geçerli bir kullanıcı etkileşimidir
    hasTurkishVoice().then((found) => this.#scene.showVoiceWarning(!found));
    this.#clock = setInterval(() => this.#tick(), 250);
    this.#refresh();
  }

  destroy() {
    clearInterval(this.#clock);
    this.#gate?.cancel();
    this.#narrator.destroy();
  }

  // --- Oyuncular ---------------------------------------------------------------------

  join(player) {
    const known = this.#players.get(player.id);
    if (known) Object.assign(known, { name: player.name, color: player.color, connected: true });
    else this.#addPlayer(player);
    this.#sentViews.delete(player.id); // Telefon baştan başladı, ekranını yeniden iste
    this.#gate?.poke();
    this.#refresh();
  }

  leave(playerId) {
    const player = this.#players.get(playerId);
    if (!player) return;
    player.connected = false;
    // Oyunda yeri olmayan biri ayrıldıysa listede tutmaya gerek yok.
    if (!player.role) this.#players.delete(playerId);
    this.#gate?.poke();
    this.#refresh();
  }

  #addPlayer({ id, name, color }) {
    this.#players.set(id, { id, name, color, connected: true, role: null, alive: false, ready: false });
  }

  get #all() { return [...this.#players.values()]; }
  get #living() { return this.#all.filter(isLiving); }
  #livingWith(role) { return this.#living.filter((player) => player.role === role); }

  // --- Telefondan gelen seçimler ---------------------------------------------------------

  /** value biçimi "adım:seçim". Aynı kişi iki tur üst üste seçilebilsin diye adım numarası taşınır. */
  input(playerId, control, value) {
    const player = this.#players.get(playerId);
    if (typeof value !== 'string' || !player || !isLiving(player)) return;
    const split = value.indexOf(':');
    const choice = value.slice(split + 1);
    if (Number(value.slice(0, split)) !== this.#step) return;

    if (control === 'ready' && this.#phase === PHASE.ROLE_REVEAL) {
      player.ready = true;
    } else if (control === 'target' && this.#actingRole === player.role) {
      if (!this.#targetsFor(player).some((target) => target.id === choice)) return;
      if (player.role === ROLE.VAMPIRE) this.#choices.set(playerId, choice);
      else if (player.role === ROLE.DOCTOR && !this.#protectedId) this.#protectedId = choice;
      else if (player.role === ROLE.SEER && !this.#seerResult) {
        this.#seerResult = { id: choice, isVampire: this.#players.get(choice).role === ROLE.VAMPIRE };
      } else return;
    } else if (control === 'vote' && this.#candidates) {
      if (choice !== PASS && (choice === playerId || !this.#candidates.includes(choice))) return;
      this.#choices.set(playerId, choice);
    } else {
      return;
    }
    this.#gate?.poke();
    this.#refresh();
  }

  #targetsFor(player) {
    if (player.role === ROLE.VAMPIRE) return vampireTargets(this.#all);
    if (player.role === ROLE.DOCTOR) return doctorTargets(this.#all, player.id, this.#lastProtectedId, this.#settings);
    if (player.role === ROLE.SEER) return seerTargets(this.#all, player.id);
    return [];
  }

  // --- Akış ----------------------------------------------------------------------------------

  async start() {
    const present = this.#all.filter((player) => player.connected);
    if (present.length < MIN_PLAYERS) return;
    this.#gate?.cancel();

    const roles = dealRoles(present.map((player) => player.id), this.#settings);
    for (const player of this.#all) {
      if (!player.connected) this.#players.delete(player.id);
      else Object.assign(player, { role: roles.get(player.id), alive: true, ready: false });
    }
    this.#round = 0;
    this.#winner = null;
    this.#lastProtectedId = null;

    try {
      await this.#play();
    } catch (error) {
      if (error === CANCELLED) return;
      console.error('[Vampir Köylü] akış durdu:', error);
      this.#reset();
    }
  }

  async #play() {
    this.#enter(PHASE.ROLE_REVEAL);
    await this.#announce('Roller dağıtıldı. Kartına basılı tut ve rolünü gör.', TONE.WAKE);
    await this.#hold({
      seconds: SECONDS.reveal,
      isDone: () => this.#living.filter((player) => player.connected).every((player) => player.ready),
    });

    do {
      this.#round += 1;
      const victim = await this.#night();
      await this.#revealNight(victim);
      if (this.#checkWinner()) break;
      await this.#discuss();
      await this.#vote();
    } while (!this.#checkWinner());

    this.#enter(PHASE.GAME_OVER);
    await this.#announce(
      this.#winner === TEAM.VAMPIRES ? 'Oyun bitti. Vampirler kazandı!' : 'Oyun bitti. Köylüler kazandı!',
      TONE.END,
    );
  }

  /** @returns {Promise<{ killed: object|null, saved: boolean }>} */
  async #night() {
    this.#protectedId = null;
    this.#seerResult = null;
    this.#enter(PHASE.NIGHT_START);
    await this.#announce('Gece oldu, herkes gözlerini kapatsın.', TONE.NIGHT);
    await this.#hold({ seconds: 3, quiet: true });

    await this.#wakeRole(ROLE.VAMPIRE, () => {
      const voters = this.#livingWith(ROLE.VAMPIRE).filter((vampire) => vampire.connected || this.#choices.has(vampire.id));
      return majorityChoice(this.#choices, voters.length) !== null;
    });
    const targetId = finalVampireTarget(this.#choices);

    await this.#wakeRole(ROLE.DOCTOR, () => this.#protectedId !== null);
    this.#lastProtectedId = this.#protectedId;

    await this.#wakeRole(ROLE.SEER, () => this.#seerResult !== null);

    const saved = targetId !== null && targetId === this.#protectedId;
    return { killed: targetId && !saved ? this.#players.get(targetId) : null, saved };
  }

  async #wakeRole(role, isDone) {
    const actors = this.#livingWith(role);
    if (!actors.length) return;
    const { phase, seconds, wake, sleep } = NIGHT_ROLES[role];

    this.#enter(phase);
    this.#actingRole = role;
    for (const actor of actors) this.#api.sendToPlayer(actor.id, { type: MSG.HAPTIC, pattern: [120, 80, 120] });
    await this.#announce(wake, TONE.WAKE);
    await this.#hold({ seconds, isDone, settle: role === ROLE.VAMPIRE ? 2000 : 600 });
    if (role === ROLE.SEER && this.#seerResult) await this.#hold({ seconds: SECONDS.seerResult, quiet: true });

    this.#skip = false; // Faz atlansa bile gözler kapatılsın
    this.#actingRole = null;
    await this.#announce(sleep, TONE.SLEEP);
    await this.#hold({ seconds: 1.5, quiet: true });
  }

  async #revealNight({ killed, saved }) {
    this.#enter(PHASE.DAY_REVEAL);
    await this.#announce('Gündüz oldu, herkes gözlerini açsın!', TONE.DAY);
    if (killed) killed.alive = false;
    await this.#announce(killed
      ? `${killed.name} bu gece vampirlerin kurbanı oldu.`
      : saved
        ? 'Vampirler saldırdı ama doktor kurbanı kurtardı. Bu gece kimse ölmedi.'
        : 'Bu gece kimse ölmedi.');
    await this.#hold({ seconds: 2, quiet: true });
  }

  async #discuss() {
    this.#enter(PHASE.DAY_DISCUSSION);
    const seconds = this.#settings.discussionSeconds;
    await this.#announce(`Tartışma başladı. ${seconds} saniyeniz var.`, TONE.VOTE);
    await this.#hold({ seconds });
  }

  async #vote() {
    let candidates = this.#living.map((player) => player.id);
    for (let isRevote = false; ; isRevote = true) {
      this.#enter(PHASE.DAY_VOTE);
      this.#candidates = candidates;
      await this.#announce(isRevote
        ? 'Oylar eşit çıktı. Eşit kalanlar için yeniden oy verin.'
        : 'Oylama başladı. Telefonundan bir şüpheli seç ya da pas geç.', TONE.VOTE);
      await this.#hold({
        seconds: SECONDS.vote,
        isDone: () => this.#living.filter((player) => player.connected).every((player) => this.#choices.has(player.id)),
      });
      this.#skip = false; // Sonuç her durumda duyurulsun
      this.#candidates = null;
      this.#tally = countChoices(this.#choices).counts;

      const { eliminated, revote, tied } = resolveVote(this.#choices, this.#settings.tieMode, isRevote);
      if (revote) {
        candidates = revote;
        this.#refresh();
        await this.#hold({ seconds: 3, quiet: true });
        continue;
      }
      const loser = this.#players.get(eliminated);
      if (loser) loser.alive = false;
      const byDraw = tied ? 'Oylar eşitti, kura çekildi. ' : '';
      await this.#announce(loser
        ? `${byDraw}${loser.name} köyün oyuyla elendi.`
        : tied && this.#settings.tieMode !== 'random' ? 'Oylar eşit. Kimse elenmedi.' : `${byDraw}Kimse elenmedi.`);
      await this.#hold({ seconds: 3, quiet: true });
      return;
    }
  }

  #checkWinner() {
    this.#phase = PHASE.WIN_CHECK;
    this.#winner = findWinner(this.#all);
    return this.#winner;
  }

  #skipPhase() {
    if (!this.#gate) return;
    this.#skip = true;
    this.#narrator.stop();
    this.#gate?.finish();
  }

  #reset() {
    this.#gate?.cancel();
    this.#narrator.stop();
    this.#api.broadcast({ type: 'VK_HUSH' });
    for (const player of this.#all) {
      if (player.connected) Object.assign(player, { role: null, alive: false, ready: false });
      else this.#players.delete(player.id);
    }
    this.#subtitle = '';
    this.#winner = null;
    this.#enter(PHASE.SETUP);
    this.#refresh();
  }

  // --- Akışın yapı taşları ---------------------------------------------------------------------

  #enter(phase) {
    this.#phase = phase;
    this.#step += 1;
    this.#skip = false;
    this.#actingRole = null;
    this.#candidates = null;
    this.#tally = null;
    this.#choices = new Map();
  }

  /**
   * Süre dolana, isDone sağlanana ya da faz atlanana kadar bekler. Oyun sıfırlanırsa reddedilir.
   * isDone sağlanınca settle kadar daha beklenir; yanlış dokunan fikrini değiştirebilsin.
   */
  #hold({ seconds = 0, isDone = null, settle = 1200, quiet = false } = {}) {
    if (this.#skip) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let deadline = null;
      let settling = null;
      const close = (settlePromise) => {
        if (this.#gate !== gate) return;
        clearTimeout(deadline);
        clearTimeout(settling);
        this.#gate = null;
        this.#endsAt = null;
        settlePromise();
      };
      const gate = {
        finish: () => close(resolve),
        cancel: () => close(() => reject(CANCELLED)),
        poke: () => {
          clearTimeout(settling);
          if (isDone?.()) settling = setTimeout(gate.finish, settle);
        },
      };
      this.#gate = gate;
      this.#warned = quiet;
      if (seconds) {
        deadline = setTimeout(gate.finish, seconds * 1000);
        if (!quiet) this.#endsAt = Date.now() + seconds * 1000;
      }
      this.#refresh();
      gate.poke();
    });
  }

  async #announce(text, tone = null) {
    this.#subtitle = text;
    this.#refresh();
    if (this.#skip) return;
    if (this.#speaksOnPhones) this.#api.broadcast({ type: 'VK_SAY', text, tone });
    const finished = this.#hold();
    const gate = this.#gate;
    this.#narrator.play(text, tone).then(() => gate.finish());
    await finished;
  }

  get #speaksOnPhones() {
    return this.#settings.voice && this.#settings.voiceMode === 'all-devices';
  }

  #changeSetting(key, value) {
    this.#settings[key] = value;
    saveSettings(this.#settings);
    this.#narrator.enabled = this.#settings.voice;
    if (key === 'voice' && !value) this.#narrator.stop();
    if (!this.#speaksOnPhones) this.#api.broadcast({ type: 'VK_HUSH' });
    this.#refresh();
  }

  get #secondsLeft() {
    return this.#endsAt === null ? null : Math.max(0, Math.ceil((this.#endsAt - Date.now()) / 1000));
  }

  #tick() {
    this.#scene.showTime(this.#secondsLeft);
    const isDayTimer = this.#phase === PHASE.DAY_DISCUSSION || this.#phase === PHASE.DAY_VOTE;
    if (isDayTimer && !this.#warned && this.#secondsLeft !== null && this.#secondsLeft <= 10) {
      this.#warned = true;
      this.#narrator.signal(TONE.WARN);
      if (this.#speaksOnPhones) this.#api.broadcast({ type: 'VK_SIGNAL', tone: TONE.WARN });
    }
  }

  // --- Görünümler ----------------------------------------------------------------------------------

  #refresh() {
    const over = this.#phase === PHASE.GAME_OVER;
    this.#scene.render({
      phase: this.#phase,
      round: this.#round,
      subtitle: this.#subtitle,
      secondsLeft: this.#secondsLeft,
      winner: this.#winner,
      players: this.#all.map((player) => ({
        name: player.name,
        color: player.color,
        connected: player.connected,
        spectator: this.#phase !== PHASE.SETUP && !player.role,
        dead: Boolean(player.role) && !player.alive,
        // Roller oyun bitene kadar ana ekrana hiç verilmez.
        role: over && player.role ? ROLE_INFO[player.role].name : null,
        voted: Boolean(this.#candidates) && this.#choices.has(player.id),
        votes: this.#tally?.get(player.id) ?? 0,
      })),
      passes: this.#tally?.get(PASS) ?? 0,
      counts: roleCounts(Math.max(MIN_PLAYERS, this.#players.size), this.#settings),
    });

    for (const player of this.#players.values()) {
      if (!player.connected) continue;
      const view = this.#viewFor(player);
      const key = JSON.stringify([view, this.#endsAt]);
      if (this.#sentViews.get(player.id) === key) continue;
      this.#sentViews.set(player.id, key);
      this.#api.sendToPlayer(player.id, { type: 'VK_VIEW', view: { ...view, secondsLeft: this.#secondsLeft } });
    }
  }

  /** Bir oyuncunun telefonunda görmesi gereken her şey, fazlası değil. */
  #viewFor(player) {
    const { role } = player;
    const night = this.#phase.startsWith('NIGHT');
    const view = { step: this.#step, night, screen: 'info', text: this.#subtitle, role: role ? this.#roleCard(player) : null };

    if (this.#phase === PHASE.SETUP) return { ...view, screen: 'lobby' };
    if (this.#phase === PHASE.GAME_OVER) {
      return {
        ...view,
        screen: 'over',
        winner: this.#winner,
        won: role ? ROLE_INFO[role].team === this.#winner : null,
        roles: this.#all.filter((other) => other.role)
          .map(({ name, color, role: other }) => ({ name, color, role: ROLE_INFO[other].name })),
      };
    }
    if (!role) return { ...view, screen: 'spectator' };
    if (!player.alive) return { ...view, screen: 'dead' };
    if (this.#phase === PHASE.ROLE_REVEAL) return { ...view, screen: 'reveal', ready: player.ready };
    if (night) {
      // Uyuyan telefona hangi rolün uyandığı bile gönderilmez.
      return this.#actingRole === role ? { ...view, ...this.#actionFor(player) } : { ...view, screen: 'sleep', text: '' };
    }
    if (this.#phase === PHASE.DAY_DISCUSSION) return { ...view, screen: 'talk' };
    if (this.#candidates) {
      return {
        ...view,
        screen: 'vote',
        targets: this.#candidates.filter((id) => id !== player.id).map((id) => this.#target(id)),
        chosen: this.#choices.get(player.id) ?? null,
      };
    }
    return view;
  }

  #roleCard(player) {
    const { name, goal } = ROLE_INFO[player.role];
    const mates = player.role === ROLE.VAMPIRE
      ? this.#all.filter((other) => other.role === ROLE.VAMPIRE && other !== player).map((other) => other.name)
      : [];
    return { id: player.role, name, goal, mates };
  }

  #actionFor(player) {
    const targets = this.#targetsFor(player).map(({ id }) => this.#target(id));
    if (player.role === ROLE.VAMPIRE) {
      for (const [vampireId, targetId] of this.#choices) {
        const target = targets.find((item) => item.id === targetId);
        if (vampireId !== player.id) target?.by.push(this.#players.get(vampireId).name);
      }
      return { screen: 'kill', targets, chosen: this.#choices.get(player.id) ?? null };
    }
    if (player.role === ROLE.DOCTOR) return { screen: 'protect', targets, chosen: this.#protectedId };
    const result = this.#seerResult && { ...this.#target(this.#seerResult.id), isVampire: this.#seerResult.isVampire };
    return { screen: 'inspect', targets, chosen: this.#seerResult?.id ?? null, result };
  }

  #target(id) {
    const { name, color } = this.#players.get(id);
    return { id, name, color, by: [] };
  }
}

// --- Ayarlar --------------------------------------------------------------------------------------------

function loadSettings() {
  const settings = { ...manifest.settings };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) ?? {};
    for (const key of Object.keys(settings)) {
      if (typeof saved[key] === typeof settings[key]) settings[key] = saved[key];
    }
  } catch {
    // Bozuk kayıt: başlangıç değerleriyle devam edilir.
  }
  return settings;
}

function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

const SETTING_FIELDS = [
  { key: 'voice', label: 'Sesli moderatör' },
  { key: 'voiceMode', label: 'Sesin kaynağı', options: [['host-only', 'Yalnızca bu ekran'], ['all-devices', 'Bu ekran ve tüm telefonlar']] },
  { key: 'discussionSeconds', label: 'Tartışma süresi', options: [30, 60, 90, 120, 180, 300].map((value) => [value, value < 120 ? `${value} saniye` : `${value / 60} dakika`]) },
  { key: 'tieMode', label: 'Oylar eşitse', options: [['none', 'Kimse elenmez'], ['revote', 'Yeniden oylanır'], ['random', 'Kura çekilir']] },
  { key: 'allowSelfProtect', label: 'Doktor kendini koruyabilir' },
  { key: 'preventConsecutiveProtect', label: 'Doktor aynı kişiyi üst üste koruyamaz' },
  { key: 'smallGameDoctor', label: '4-5 kişilik oyunda doktor olsun' },
];

// --- Sahne -------------------------------------------------------------------------------------------------

const TITLES = {
  [PHASE.SETUP]: () => 'Vampir Köylü',
  [PHASE.ROLE_REVEAL]: () => 'Roller',
  [PHASE.DAY_REVEAL]: (round) => `${round}. gün`,
  [PHASE.DAY_DISCUSSION]: (round) => `${round}. gün, tartışma`,
  [PHASE.DAY_VOTE]: (round) => `${round}. gün, oylama`,
  [PHASE.GAME_OVER]: () => 'Roller açıklandı',
};

class Scene {
  #root;
  #parts;
  #sunKey = null;

  constructor(container, settings, actions) {
    const parts = {
      orb: h('div', 'vk__orb'),
      title: h('h1', 'vk__title'),
      time: h('p', 'vk__time'),
      subtitle: h('p', 'vk__subtitle'),
      summary: h('p', 'vk__summary'),
      voiceWarning: h('p', 'vk__warning', 'Bu tarayıcıda Türkçe ses bulunamadı, anonslar yabancı aksanla okunabilir. Microsoft Edge genellikle Türkçe sesle gelir.'),
      settings: settingsForm(settings, actions.change),
      village: h('ul', 'vk__village'),
      start: button('Rolleri dağıt', 'button', actions.start),
      vote: button('Oylamaya geç', 'button', actions.skip),
      skip: button('Fazı atla', 'vk__button', actions.skip),
      again: button('Tekrar oyna', 'button', actions.start),
      leave: button('Lobiye dön', 'vk__button', actions.leave),
      toggle: button('Ayarlar', 'vk__button', () => {
        parts.settings.hidden = !parts.settings.hidden;
        parts.toggle.setAttribute('aria-expanded', String(!parts.settings.hidden));
      }),
      reset: confirmButton('Oyunu sıfırla', 'Emin misin? Sıfırla', 'vk__button', actions.reset),
    };
    parts.voiceWarning.hidden = true;
    this.#parts = parts;

    const head = h('header', 'vk__head');
    head.append(parts.title, parts.time);
    const middle = h('div', 'vk__middle');
    middle.append(parts.subtitle, parts.summary, parts.voiceWarning, parts.settings);
    const controls = h('footer', 'vk__controls');
    controls.append(parts.start, parts.again, parts.vote, parts.skip, parts.leave, parts.toggle, parts.reset);
    this.#root = h('section', 'vk');
    this.#root.append(h('style', '', STYLE), parts.orb, head, middle, parts.village, controls);
    this.#root.addEventListener('pointerup', actions.touch);
    container.append(this.#root);
  }

  render({ phase, round, subtitle, secondsLeft, winner, players, passes, counts }) {
    const parts = this.#parts;
    const setup = phase === PHASE.SETUP;
    const over = phase === PHASE.GAME_OVER;
    const discussing = phase === PHASE.DAY_DISCUSSION;
    const night = phase.startsWith('NIGHT') || phase === PHASE.ROLE_REVEAL || (over && winner === TEAM.VAMPIRES);

    if (this.#root.dataset.phase !== phase) {
      // Faz değişince panel kapanır; kurulumda ise ayarlar zaten ekranın kendisidir.
      parts.settings.hidden = !setup;
      parts.toggle.setAttribute('aria-expanded', 'false');
      this.#root.dataset.phase = phase;
    }
    this.#root.dataset.sky = night ? 'night' : phase === PHASE.DAY_VOTE ? 'dusk' : 'day';
    if (setup) this.#root.dataset.sky = 'night';
    this.#moveSun(discussing ? secondsLeft : null, phase);

    parts.title.textContent = TITLES[phase]?.(round) ?? (phase.startsWith('NIGHT') ? `${round}. gece` : parts.title.textContent);
    parts.subtitle.textContent = subtitle;
    parts.subtitle.hidden = setup;
    this.showTime(secondsLeft);

    const missing = MIN_PLAYERS - players.length;
    parts.summary.textContent = setup
      ? (missing > 0 ? `Başlamak için ${missing} oyuncu daha gerekiyor.` : `${players.length} oyuncu: ${describeCounts(counts)}.`)
      : passes ? `${passes} pas oyu` : '';
    parts.start.disabled = missing > 0;
    parts.again.disabled = players.filter((player) => player.connected).length < MIN_PLAYERS;

    parts.start.hidden = !setup;
    parts.again.hidden = !over;
    parts.leave.hidden = !over;
    parts.vote.hidden = !discussing;
    parts.skip.hidden = setup || over || discussing;
    parts.toggle.hidden = setup;
    parts.reset.hidden = setup || over;

    parts.village.classList.toggle('is-crowded', players.length > 9);
    parts.village.replaceChildren(...players.map(house));
  }

  showTime(secondsLeft) {
    const text = secondsLeft === null ? '' : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
    if (this.#parts.time.textContent !== text) this.#parts.time.textContent = text;
  }

  showVoiceWarning(visible) {
    this.#parts.voiceWarning.hidden = !visible;
  }

  /** Tartışma süresi güneşin batışıdır: süre bittiğinde evlerin arkasındadır. */
  #moveSun(seconds, phase) {
    const key = `${phase}:${seconds !== null}`;
    if (key === this.#sunKey) return;
    this.#sunKey = key;
    const { style } = this.#parts.orb;
    const low = seconds !== null || phase === PHASE.DAY_VOTE;
    style.transition = `top ${seconds ?? 1.5}s ${seconds === null ? 'ease' : 'linear'}`;
    style.top = low ? '58%' : '';
  }
}

function describeCounts(counts) {
  return [ROLE.VAMPIRE, ROLE.DOCTOR, ROLE.SEER, ROLE.VILLAGER]
    .filter((role) => counts[role])
    .map((role) => `${counts[role]} ${ROLE_INFO[role].name.toLocaleLowerCase('tr')}`)
    .join(', ');
}

/** Her oyuncu köyde bir evdir: çatısı kendi rengi, yaşıyorsa ışığı yanar. */
function house(player) {
  const item = h('li', 'vk__house');
  item.style.setProperty('--player', player.color);
  item.classList.toggle('is-dead', player.dead);
  item.classList.toggle('is-away', !player.connected || player.spectator);
  const status = player.role
    ?? (player.votes ? `${player.votes} oy`
      : player.voted ? 'Oy verdi'
        : !player.connected ? 'Koptu'
          : player.spectator ? 'Sonraki turda'
            : player.dead ? 'Öldü' : '');
  item.append(h('div', 'vk__roof'), h('div', 'vk__walls'), h('p', 'vk__name', player.name), h('p', 'vk__status', status));
  return item;
}

function settingsForm(settings, onChange) {
  const form = h('div', 'vk__settings');
  for (const { key, label, options } of SETTING_FIELDS) {
    const row = h('label', 'vk__setting', label);
    let input;
    if (options) {
      input = h('select', '');
      input.append(...options.map(([value, text]) => {
        const option = h('option', '', text);
        option.value = value;
        option.selected = value === settings[key];
        return option;
      }));
      input.addEventListener('change', () => onChange(key, options[input.selectedIndex][0]));
    } else {
      input = h('input', '');
      input.type = 'checkbox';
      input.checked = settings[key];
      input.addEventListener('change', () => onChange(key, input.checked));
    }
    input.name = key;
    row.append(input);
    form.append(row);
  }
  return form;
}

function button(label, className, onClick) {
  const node = h('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** İlk tıklama sorar, 3 saniye içindeki ikincisi uygular. */
function confirmButton(label, question, className, onConfirm) {
  let timer = null;
  const calm = () => {
    clearTimeout(timer);
    timer = null;
    node.textContent = label;
  };
  const node = button(label, className, () => {
    if (timer) {
      calm();
      onConfirm();
    } else {
      node.textContent = question;
      timer = setTimeout(calm, 3000);
    }
  });
  return node;
}

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const STYLE = `
  .vk { --fg: #eef0ff; --soft: #b4b8dc; --wall: #171a3d; --ruin: #42477f; --edge: #565b93; position: relative; isolation: isolate; min-height: 100%; display: grid; grid-template-rows: auto 1fr auto auto; gap: 1rem; padding: 1.5rem clamp(1rem, 3vw, 2.5rem) 1.25rem; overflow: hidden; color: var(--fg); background: linear-gradient(#0b0e2b, #2b2458); transition: color 1s; }
  .vk::before, .vk::after { content: ''; position: absolute; inset: 0; z-index: -2; opacity: 0; transition: opacity 1.5s; }
  .vk::before { background: linear-gradient(#86c9ea, #ffe7b3); }
  .vk::after { background: linear-gradient(#3b2f6e, #a84a4a); }
  .vk[data-sky='day'] { --fg: #14233a; --soft: #34506b; --wall: #35506b; --ruin: #7d97a6; --edge: #34506b; }
  .vk[data-sky='day']::before, .vk[data-sky='dusk']::after { opacity: 1; }
  .vk[data-sky='dusk'] { --fg: #ffffff; --soft: #ffe9dc; --wall: #2a1f45; --ruin: #54406f; --edge: #ffe9dc; }

  .vk__orb { position: absolute; z-index: -1; top: 9%; right: 9%; width: clamp(6rem, 20vh, 13rem); aspect-ratio: 1; border-radius: 50%; background: transparent; box-shadow: inset clamp(-2.6rem, -4vh, -1.2rem) clamp(.4rem, 1.4vh, .9rem) 0 0 #f1eeda; }
  .vk[data-sky='day'] .vk__orb { background: #fff3c4; box-shadow: none; }
  .vk[data-sky='dusk'] .vk__orb { background: #ffd08a; box-shadow: none; }

  .vk__head { display: flex; align-items: baseline; gap: 2rem; }
  .vk__title { font-size: clamp(1.4rem, 3.6vh, 2.25rem); }
  .vk__time { font: 700 clamp(1.6rem, 5vh, 3.25rem)/1 var(--display); font-variant-numeric: tabular-nums; }

  .vk__middle { align-self: center; display: grid; gap: 1rem; max-width: min(100%, 60rem); }
  .vk__subtitle { max-width: 22ch; font: 700 clamp(1.8rem, 6.4vh, 4rem)/1.15 var(--display); text-wrap: balance; overflow-wrap: anywhere; }
  .vk__summary { font-size: 1.25rem; color: var(--soft); }
  .vk__summary:empty { display: none; }
  .vk__warning { max-width: 60ch; padding: .6rem 1rem; border-left: .35rem solid #ffd166; background: rgb(0 0 0 / .35); color: #fff; }

  .vk__settings { display: grid; grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr)); gap: .15rem 2.5rem; max-width: 52rem; padding: .75rem 1.25rem; border-radius: .75rem; background: #12152f; color: #eef0ff; }
  .vk__setting { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 2.5rem; }
  .vk__setting select { max-width: 60%; padding: .4rem .6rem; border: 1px solid #565b93; border-radius: .4rem; background: #1f2450; color: inherit; font: inherit; }
  .vk__setting input { width: 1.4rem; height: 1.4rem; accent-color: var(--butter); }

  .vk__village { display: flex; flex-wrap: wrap; align-items: flex-start; gap: .75rem .6rem; margin: 0; padding: 0; list-style: none; }
  .vk__house { flex: 0 1 7rem; min-width: 0; text-align: center; }
  .vk__roof { height: clamp(1.4rem, 4.2vh, 2.5rem); background: var(--player); clip-path: polygon(50% 0, 100% 100%, 0 100%); }
  .vk__walls { height: clamp(1.8rem, 5.6vh, 3.4rem); margin: 0 9%; background: linear-gradient(#ffd97a, #ffd97a) 28% 42% / 20% 42% no-repeat, linear-gradient(#ffd97a, #ffd97a) 72% 42% / 20% 42% no-repeat, var(--wall); }
  .vk__name { margin-top: .35rem; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere; }
  .vk__status { min-height: 1.5em; font-size: .9375rem; color: var(--soft); }
  .vk[data-phase='SETUP'] .vk__status { display: none; }
  .vk__village.is-crowded .vk__roof { height: clamp(1rem, 3vh, 2rem); }
  .vk__village.is-crowded .vk__walls { height: clamp(1.4rem, 4vh, 2.75rem); }
  .vk__house.is-dead .vk__roof { background: var(--ruin); transform: translateY(.5rem) rotate(-7deg); }
  .vk__house.is-dead .vk__walls { background: var(--ruin); }
  .vk__house.is-dead .vk__name { text-decoration: line-through; font-weight: 400; }
  .vk__house.is-away:not(.is-dead) { opacity: .55; }

  .vk__controls { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
  .vk__button { padding: .6rem 1.1rem; border: 1px solid var(--edge); border-radius: .6rem; background: transparent; color: var(--fg); font-weight: 600; cursor: pointer; }
  .vk__button:hover { background: rgb(128 128 160 / .2); }
  .vk :focus-visible { outline-color: var(--fg); }
  @media (prefers-reduced-motion: reduce) { .vk__orb { transition: none !important; } }
`;

let game = null;

export default {
  init(api) { game = new VampireGame(api); },
  onPlayerInput(playerId, control, value) { game?.input(playerId, control, value); },
  onPlayerJoin(player) { game?.join(player); },
  onPlayerLeave(playerId) { game?.leave(playerId); },
  destroy() {
    game?.destroy();
    game = null;
  },
};
