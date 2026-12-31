/** Vampir Köylü kuralları. DOM'a, ağa ve zamana dokunmaz; yalnızca hesaplar. */

export const ROLE = Object.freeze({
  VAMPIRE: 'vampire',
  VILLAGER: 'villager',
  DOCTOR: 'doctor',
  SEER: 'seer',
});

export const TEAM = Object.freeze({ VAMPIRES: 'vampires', VILLAGERS: 'villagers' });

export const ROLE_INFO = Object.freeze({
  [ROLE.VAMPIRE]: { name: 'Vampir', team: TEAM.VAMPIRES, goal: 'Gece bir kurban seç, gündüz kimliğini sakla.' },
  [ROLE.VILLAGER]: { name: 'Köylü', team: TEAM.VILLAGERS, goal: 'Tartış, dinle ve oyunla vampirleri bul.' },
  [ROLE.DOCTOR]: { name: 'Doktor', team: TEAM.VILLAGERS, goal: 'Her gece bir kişiyi vampirlerden koru.' },
  [ROLE.SEER]: { name: 'Kahin', team: TEAM.VILLAGERS, goal: 'Her gece bir kişinin vampir olup olmadığını öğren.' },
});

/** Oylamada "kimseye oy vermiyorum" seçeneği. Oyuncu kimlikleriyle çakışamaz (en az 8 karakterdirler). */
export const PASS = 'pas';

export const MIN_PLAYERS = 4;

/** Oyuncu sayısına göre her rolden kaç kişi olacağı. */
export function roleCounts(playerCount, { smallGameDoctor = true } = {}) {
  const isSmall = playerCount <= 5;
  const vampires = isSmall ? 1 : playerCount <= 8 ? 2 : playerCount <= 12 ? 3 : 4;
  const doctors = isSmall && !smallGameDoctor ? 0 : 1;
  const seers = isSmall ? 0 : 1;
  return {
    [ROLE.VAMPIRE]: vampires,
    [ROLE.DOCTOR]: doctors,
    [ROLE.SEER]: seers,
    [ROLE.VILLAGER]: playerCount - vampires - doctors - seers,
  };
}

/** @returns {Map<string, string>} oyuncu kimliği -> rol */
export function dealRoles(playerIds, settings) {
  const deck = Object.entries(roleCounts(playerIds.length, settings))
    .flatMap(([role, count]) => Array(count).fill(role));
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return new Map(playerIds.map((id, index) => [id, deck[index]]));
}

export function isLiving(player) {
  return Boolean(player.role && player.alive);
}

// --- Kim kimi seçebilir ---------------------------------------------------------

/** Vampirler birbirini hedef alamaz. */
export function vampireTargets(players) {
  return players.filter((player) => isLiving(player) && player.role !== ROLE.VAMPIRE);
}

export function doctorTargets(players, doctorId, lastProtectedId, settings) {
  return players.filter((player) => isLiving(player)
    && (settings.allowSelfProtect || player.id !== doctorId)
    && !(settings.preventConsecutiveProtect && player.id === lastProtectedId));
}

export function seerTargets(players, seerId) {
  return players.filter((player) => isLiving(player) && player.id !== seerId);
}

// --- Sayım --------------------------------------------------------------------------

/**
 * @param {Map<string, string>} choices  seçen -> seçilen
 * @returns {{ counts: Map<string, number>, leaders: string[] }}  leaders: en çok seçilenler (eşitlikte birden çok)
 */
export function countChoices(choices) {
  const counts = new Map();
  for (const choice of choices.values()) counts.set(choice, (counts.get(choice) ?? 0) + 1);
  const max = Math.max(0, ...counts.values());
  return { counts, leaders: [...counts.keys()].filter((choice) => counts.get(choice) === max) };
}

/** Seçmenlerin yarısından fazlası aynı kişideyse o kişi, değilse null. */
export function majorityChoice(choices, voterCount) {
  const { counts, leaders } = countChoices(choices);
  return leaders.length === 1 && counts.get(leaders[0]) > voterCount / 2 ? leaders[0] : null;
}

/** Süre dolduğunda vampirlerin hedefi: en çok seçilen, eşitlikte rastgele, seçim yoksa null. */
export function finalVampireTarget(choices) {
  const { leaders } = countChoices(choices);
  return leaders.length ? pickRandom(leaders) : null;
}

/**
 * Oylama sonucu. PAS da bir seçenektir: tek başına öndeyse kimse elenmez.
 * @returns {{ eliminated: string|null, revote: string[]|null, tied: boolean }}
 */
export function resolveVote(votes, tieMode, isRevote) {
  const { leaders } = countChoices(votes);
  if (leaders.length <= 1) {
    const [leader] = leaders;
    return { eliminated: leader && leader !== PASS ? leader : null, revote: null, tied: false };
  }
  if (tieMode === 'random') {
    const drawn = pickRandom(leaders);
    return { eliminated: drawn === PASS ? null : drawn, revote: null, tied: true };
  }
  const suspects = leaders.filter((id) => id !== PASS);
  const again = tieMode === 'revote' && !isRevote;
  return { eliminated: null, revote: again ? suspects : null, tied: true };
}

/** @returns {string|null} Kazanan takım; oyun sürüyorsa null */
export function findWinner(players) {
  const living = players.filter(isLiving);
  const vampires = living.filter((player) => player.role === ROLE.VAMPIRE).length;
  if (vampires === 0) return TEAM.VILLAGERS;
  return vampires >= living.length - vampires ? TEAM.VAMPIRES : null;
}

function pickRandom(list) {
  return list[randomIndex(list.length)];
}

/** Rol dağıtımı tahmin edilemesin diye Math.random yerine crypto kullanılır; sapmasız seçer. */
function randomIndex(size) {
  const limit = Math.floor(0x100000000 / size) * size;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
  return buffer[0] % size;
}
