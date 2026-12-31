/**
 * Oyunların ortak oylaması: oyları toplar, eşitliği çözer, sonucu hesaplar.
 * Ekrana, ağa ve zamana dokunmaz; süreyi ve mesaj göndermeyi oyun yönetir.
 *
 *   const vote = new VotingRound({ options: playerOptions(players), voters: players.map((p) => p.id) });
 *   onPlayerInput(id, control, value)  -> if (control === VOTE_CONTROL) vote.cast(id, value)
 *   onPlayerJoin(player)               -> vote.join(player.id); sendToPlayer(player.id, vote.playerMessage(player.id))
 *   onPlayerLeave(id)                  -> vote.leave(id)
 *   vote.isComplete ya da süre doldu   -> const result = vote.close()
 */

/** Telefonun oy gönderirken kullandığı INPUT.control; value seçeneğin id'sidir. */
export const VOTE_CONTROL = 'vote';

/** Ana ekran -> telefon mesajı. Çekirdek tanımadığı için oyunun controller.js dosyasına iletir. */
export const VOTE_STATE = 'VOTE_STATE';

/** Zirvede eşitlik olunca ne yapılacağı. */
export const TIE_RULE = Object.freeze({
  NONE: 'none',         // Kimse kazanmaz
  REVOTE: 'revote',     // Eşit kalanlarla yeniden oylanır; hak bitince kimse kazanmaz
  RANDOM: 'random',     // Eşit kalanlar arasında kura
  MINORITY: 'minority', // Zirvedekiler birbirini götürür, en az oyu alan tek seçenek kazanır
});

/** Hangi tarafın kazandığı. Azınlıkta hiç oy almamış seçenekler sayılmaz. */
export const WIN_BY = Object.freeze({ MAJORITY: 'majority', MINORITY: 'minority' });

export const OUTCOME = Object.freeze({
  WINNER: 'winner',
  TIE: 'tie',
  REVOTE: 'revote',       // startRevote() bekleniyor
  UNANIMOUS: 'unanimous', // Azınlık aranırken herkes aynı yeri seçti
  EMPTY: 'empty',         // Hiç oy yok
});

/** cast() yanıtları. */
export const CAST = Object.freeze({
  OK: 'ok',
  CLOSED: 'closed',
  NOT_VOTER: 'not-voter',
  BAD_OPTION: 'bad-option',
  SELF_VOTE: 'self-vote',
  LOCKED: 'locked',
});

export class VotingRound {
  #settings;
  #options;            // id -> { id, label, color }
  #voters = new Map(); // id -> bağlı mı
  #choices = new Map();
  #result = null;
  #revotesLeft;
  #uncounted;

  /**
   * @param {object} settings
   * @param {Array<{ id: string, label: string, color?: string }>} settings.options
   * @param {string[]} settings.voters         Oy hakkı olanlar
   * @param {boolean} [settings.secret]        Oylama sürerken dağılım gizli kalır
   * @param {boolean} [settings.anonymous]     Sonuçta kimin neye oy verdiği yazılmaz
   * @param {boolean} [settings.allowSelfVote] Seçenek id'si oyuncu id'siyse kendine oy verebilir
   * @param {boolean} [settings.allowChange]   Oylama kapanana kadar oy değiştirilebilir
   * @param {string} [settings.winBy]          WIN_BY
   * @param {string} [settings.tieRule]        TIE_RULE
   * @param {number} [settings.maxRevotes]
   * @param {string[]} [settings.uncounted]    Oyu beklenen ve "oy verdi" görünen, ama sonuca katılmayanlar.
   *                                           Cevabı bilen oyuncu böylece oy vermeyişinden anlaşılmaz.
   */
  constructor({
    options, voters, secret = true, anonymous = true, allowSelfVote = true, allowChange = true,
    winBy = WIN_BY.MAJORITY, tieRule = TIE_RULE.NONE, maxRevotes = 1, uncounted = [],
  }) {
    if (!options?.length) throw new Error('Oylamada en az bir seçenek olmalı.');
    if (!Object.values(WIN_BY).includes(winBy)) throw new Error(`Bilinmeyen winBy: "${winBy}".`);
    if (!Object.values(TIE_RULE).includes(tieRule)) throw new Error(`Bilinmeyen tieRule: "${tieRule}".`);
    if (winBy === WIN_BY.MINORITY && tieRule === TIE_RULE.MINORITY) {
      throw new Error('winBy "minority" iken tieRule "minority" olamaz: eşit kalanlar zaten en az oyu alanlardır.');
    }
    this.#options = new Map(options.map(({ id, label, color = null }) => [id, { id, label, color }]));
    if (this.#options.size !== options.length) throw new Error('İki seçenek aynı id\'yi kullanamaz.');
    this.#settings = { secret, anonymous, allowSelfVote, allowChange, winBy, tieRule };
    this.#revotesLeft = maxRevotes;
    this.#uncounted = new Set(uncounted);
    for (const id of voters) this.join(id);
  }

  get isOpen() { return this.#result === null; }
  get result() { return this.#result; }
  get votedCount() { return this.#choices.size; }
  get voterCount() { return this.#voters.size; }

  /** Bağlı ve seçeneği olan herkes oy verdi mi? Kopanlar beklenmez. */
  get isComplete() {
    const awaited = [...this.#voters].filter(([id, connected]) => connected && this.#optionsFor(id).length);
    return awaited.length > 0 && awaited.every(([id]) => this.#choices.has(id));
  }

  /** Yeni oyuncuya oy hakkı verir ya da dönen oyuncuyu yeniden bağlı sayar; eski oyu durur. */
  join(voterId) {
    this.#voters.set(voterId, true);
  }

  /** Kopan oyuncunun verdiği oy sayılmaya devam eder. */
  leave(voterId) {
    if (this.#voters.has(voterId)) this.#voters.set(voterId, false);
  }

  /** @returns {string} CAST. optionId ağdan geldiği gibi verilebilir; geçersizse sayılmaz. */
  cast(voterId, optionId) {
    if (!this.isOpen) return CAST.CLOSED;
    if (!this.#voters.has(voterId)) return CAST.NOT_VOTER;
    if (!this.#options.has(optionId)) return CAST.BAD_OPTION;
    if (this.#isBlockedSelfVote(voterId, optionId)) return CAST.SELF_VOTE;
    if (!this.#settings.allowChange && this.#choices.has(voterId)) return CAST.LOCKED;
    this.#choices.set(voterId, optionId);
    return CAST.OK;
  }

  // Puanlama için. Anonim oylamada da çalışır, bu yüzden dönen değer ekrana ya da telefonlara gönderilmemeli.
  choiceOf(voterId) { return this.#choices.get(voterId) ?? null; }
  votersOf(optionId) {
    return [...this.#voters.keys()].filter((id) => this.#choices.get(id) === optionId && !this.#uncounted.has(id));
  }

  /** Oylamayı kapatır. Yeniden çağrılırsa aynı sonucu verir; kura bir kez çekilir. */
  close() {
    this.#result ??= this.#resolve();
    return this.#result;
  }

  /** Sonuç OUTCOME.REVOTE ise oylamayı yalnızca eşit kalanlarla yeniden açar. */
  startRevote() {
    if (this.#result?.outcome !== OUTCOME.REVOTE) throw new Error('Yeniden oylama yalnızca sonuç "revote" iken başlatılabilir.');
    this.#options = new Map(this.#result.tiedIds.map((id) => [id, this.#options.get(id)]));
    this.#choices.clear();
    this.#revotesLeft -= 1;
    this.#result = null;
  }

  /** Ana ekranda ve tüm telefonlarda gösterilebilecek durum. */
  publicView() {
    const showsRows = !this.isOpen || !this.#settings.secret;
    return {
      isOpen: this.isOpen,
      options: [...this.#options.values()],
      votedIds: [...this.#choices.keys()],
      voterCount: this.#voters.size,
      rows: showsRows ? this.#rows() : null,
      result: this.#result,
    };
  }

  /** Tek oyuncuya özel durum. Yeniden bağlanan telefona bunu göndermek yeterlidir. */
  playerMessage(playerId) {
    const options = this.#voters.has(playerId) ? this.#optionsFor(playerId) : [];
    const choice = this.choiceOf(playerId);
    return {
      type: VOTE_STATE,
      isOpen: this.isOpen,
      options,
      choice,
      canVote: this.isOpen && options.length > 0 && (this.#settings.allowChange || choice === null),
      votedCount: this.#choices.size,
      voterCount: this.#voters.size,
      result: this.#result,
    };
  }

  #isBlockedSelfVote(voterId, optionId) {
    return !this.#settings.allowSelfVote && voterId === optionId;
  }

  #optionsFor(voterId) {
    return [...this.#options.values()].filter(({ id }) => !this.#isBlockedSelfVote(voterId, id));
  }

  get #countedVotes() { return [...this.#choices.keys()].filter((id) => !this.#uncounted.has(id)).length; }

  #rows() {
    const total = this.#countedVotes;
    return [...this.#options.values()].map((option) => {
      const voterIds = this.votersOf(option.id);
      const row = { ...option, count: voterIds.length, share: voterIds.length / (total || 1) };
      return this.#settings.anonymous ? row : { ...row, voterIds };
    });
  }

  #resolve() {
    const { winBy, tieRule } = this.#settings;
    const rows = this.#rows();
    const chosen = rows.filter((row) => row.count > 0);
    const finish = (outcome, { winnerId = null, tiedIds = [], decidedBy = null } = {}) => (
      { outcome, winnerId, tiedIds, decidedBy, rows, totalVotes: this.#countedVotes }
    );

    if (!chosen.length) return finish(OUTCOME.EMPTY);
    if (winBy === WIN_BY.MINORITY && chosen.length === 1) return finish(OUTCOME.UNANIMOUS);

    const leaders = winBy === WIN_BY.MINORITY ? fewest(chosen) : most(chosen);
    if (leaders.length === 1) return finish(OUTCOME.WINNER, { winnerId: leaders[0].id });

    const tiedIds = leaders.map((row) => row.id);
    if (tieRule === TIE_RULE.REVOTE && this.#revotesLeft > 0) return finish(OUTCOME.REVOTE, { tiedIds });
    if (tieRule === TIE_RULE.RANDOM) {
      return finish(OUTCOME.WINNER, { winnerId: shuffle(tiedIds)[0], tiedIds, decidedBy: tieRule });
    }
    if (tieRule === TIE_RULE.MINORITY) {
      const last = fewest(chosen);
      if (last.length === 1) return finish(OUTCOME.WINNER, { winnerId: last[0].id, tiedIds, decidedBy: tieRule });
    }
    return finish(OUTCOME.TIE, { tiedIds });
  }
}

/** Oyuncu listesini oylama seçeneklerine çevirir. */
export function playerOptions(players) {
  return players.map(({ id, name, color }) => ({ id, label: name, color }));
}

/** Yeni bir liste döndürür. Tahmin edilemesin diye Math.random yerine crypto kullanılır; sapmasızdır. */
export function shuffle(list) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function randomIndex(size) {
  const limit = Math.floor(0x100000000 / size) * size;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
  return buffer[0] % size;
}

function most(rows) {
  const count = Math.max(...rows.map((row) => row.count));
  return rows.filter((row) => row.count === count);
}

function fewest(rows) {
  const count = Math.min(...rows.map((row) => row.count));
  return rows.filter((row) => row.count === count);
}
