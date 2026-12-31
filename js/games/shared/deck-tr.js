/**
 * Türkçe parti destesi: hazır kart havuzları, tekrarsız çekme ve ana ekrandan özel kart ekleme.
 * Kart metinleri kullanıcıdan da gelebilir; ekrana her zaman textContent ile yazılmalıdır.
 */
import { shuffle } from './voting-engine.js';

/** Tekli havuzların kartı metindir; DILEMMAS ve WORDS kartı { a, b } ikilisidir. */
export const POOL = Object.freeze({
  CATEGORIES: 'categories', // Bomba Kimde?: "… say" denecek kategoriler
  MOST: 'most',             // Oyuncu Oylama: "En…" soruları
  GIVE: 'give',             // Oyuncu Oylama: "Kime verilir?" ödülleri
  DILEMMAS: 'dilemmas',     // Azınlık Kazanır: iki zıt seçenek
  WORDS: 'words',           // Tek Kelime Casusu: birbirine yakın iki kelime
  TOPICS: 'topics',         // Bunu Kim Yazdı?: herkesin bir cümle yazacağı konu
});

const PAIR_POOLS = new Set([POOL.DILEMMAS, POOL.WORDS]);
const MAX_LENGTH = { categories: 60, most: 120, give: 100, dilemmas: 70, words: 24, topics: 100 };
const MAX_CUSTOM = 300; // Havuz başına
const STORAGE_KEY = 'airpad.deste.ozel';

const pairs = (lines) => lines.map(([a, b]) => ({ a, b }));

const BUILT_IN = {
  categories: [
    'Meyveler', 'Sebzeler', 'Çorbalar', 'Tatlılar', 'Kahvaltılıklar', 'Baharatlar', 'İçecekler', 'Hamur işleri',
    'Türkiye\'deki iller', 'Avrupa ülkeleri', 'Başkentler', 'Denizler ve göller', 'Nehirler', 'Dağlar', 'Adalar',
    'Evcil hayvanlar', 'Vahşi hayvanlar', 'Kuşlar', 'Deniz canlıları', 'Böcekler', 'Çiçekler', 'Ağaçlar',
    'Meslekler', 'Okul dersleri', 'Spor dalları', 'Müzik aletleri', 'Dans türleri', 'Film türleri', 'Çocuk oyunları',
    'Kutu ve kart oyunları', 'Mutfak aletleri', 'Tamirat aletleri', 'Kırtasiye malzemeleri', 'Temizlik malzemeleri',
    'Mobilyalar', 'Elektrikli ev aletleri', 'Kıyafetler', 'Ayakkabı çeşitleri', 'Takılar ve aksesuarlar', 'Renkler',
    'Taşıtlar', 'Gezegenler ve gök cisimleri', 'Hava olayları', 'Vücudun bölümleri', 'Duygular',
    'Akrabalık adları', 'Kız isimleri', 'Erkek isimleri', 'Masal kahramanları', 'Diller',
    'Para birimleri', 'Plajda görülen şeyler', 'Düğünde görülen şeyler', 'Çantada taşınan şeyler',
    'Buzdolabında duran şeyler', 'Kampa götürülen şeyler', 'Yuvarlak şeyler', 'Soğuk şeyler', 'Yapışkan şeyler',
    'Kırmızı şeyler', 'Ses çıkaran şeyler', 'Geç kalma bahaneleri',
  ],
  most: [
    'En geç kalan kim?', 'En çabuk uyuyan kim?', 'En kötü şarkı söyleyen kim?', 'En çok yemek seçen kim?',
    'En inatçı kim?', 'En çok telefona bakan kim?', 'En kolay kandırılan kim?', 'En iyi sır saklayan kim?',
    'En kötü sır saklayan kim?', 'En çok bahane üreten kim?', 'En dağınık kim?', 'En titiz kim?',
    'En çabuk ağlayan kim?', 'En yersiz gülen kim?', 'En iyi yemek yapan kim?', 'En kötü yemek yapan kim?',
    'En çok kaybolan kim?', 'En rekabetçi kim?', 'En kötü kaybeden kim?', 'En iyi yalan söyleyen kim?',
    'En çok alışveriş yapan kim?', 'En çok uyuyan kim?', 'En sakar kim?', 'En çok dedikodu yapan kim?',
    'En iyi dans eden kim?', 'En çok konuşan kim?', 'Mesajlara en geç cevap veren kim?',
    'Zombi istilasında en uzun yaşayacak kim?', 'Zombi istilasında ilk gidecek kim?',
    'Issız adada en çabuk sıkılacak kim?', 'Ünlü olmaya en yakın kim?', 'Bir günde zengin olup ertesi gün batacak kim?',
    'Korku filminde o kapıyı açacak kim?', 'Uçağı kaçırması en olası kim?', 'Kendi doğum gününü unutacak kim?',
    'Robotlarla ilk arkadaş olacak kim?', 'Yarışma programına katılması en olası kim?',
    'Hesabı ödemeden önce lavaboya gidecek kim?', 'Yolda gördüğü her kediyi sevecek kim?',
    'Aynı fıkrayı en çok anlatan kim?', 'Navigasyona rağmen yolu şaşıracak kim?', 'Gizlice en duygusal olan kim?',
  ],
  give: [
    'Yılın Bahanesi Ödülü', 'Altın Yastık Uyku Ödülü', 'Beş Dakikaya Oradayım Ödülü', 'Son Dilimi Kapma Kupası',
    'En İyi Dramatik Performans Ödülü', 'Grubun Annesi Unvanı', 'Grubun Babası Unvanı', 'Grubun Bebeği Unvanı',
    'Gizli Dâhi Madalyası', 'Kaos Çıkarma Kupası', 'Barış Elçisi Madalyası', 'En Kötü Espri Ödülü',
    'En Bulaşıcı Kahkaha Ödülü', 'Ben Demiştim Ödülü', 'Tek Kelimelik Cevap Ödülü', 'Beş Dakikalık Sesli Mesaj Ödülü',
    'Şarj Aleti Dilenme Ödülü', 'Fotoğrafta Gözü Kapalı Çıkma Ödülü', 'Mutfak Baş Belası Unvanı',
    'Haritasız Kâşif Madalyası', 'Uzaktan Kumandanın Sahibi Unvanı', 'Klimanın Derecesine Karışma Ödülü',
    'En İyi Yol Arkadaşı Ödülü', 'En Güvenilir Sırdaş Ödülü', 'Plan Yapıp Gelmeme Ödülü', 'Doğuştan Lider Madalyası',
    'Her Şeyi Bilen Unvanı', 'Alarmı On Kez Erteleme Ödülü', 'Film Boyunca Konuşma Ödülü', 'Kural Okumadan Oynama Ödülü',
    'Issız Ada Kurtarıcısı Madalyası', 'Günün Şanslısı Kupası',
  ],
  dilemmas: pairs([
    ['Çay', 'Kahve'], ['Yaz', 'Kış'], ['Deniz', 'Dağ'], ['Sabah insanı olmak', 'Gece kuşu olmak'],
    ['Kedi', 'Köpek'], ['Tatlı', 'Tuzlu'], ['Geçmişe gitmek', 'Geleceğe gitmek'], ['Uçabilmek', 'Görünmez olabilmek'],
    ['Zihin okumak', 'Zamanı durdurmak'], ['Bir hafta internetsiz', 'Bir hafta müziksiz'],
    ['Hep 10 dakika geç kalmak', 'Hep 2 saat erken gelmek'], ['Yalnızca fısıldamak', 'Yalnızca bağırmak'],
    ['Şehirde yaşamak', 'Köyde yaşamak'], ['Kitap', 'Film'], ['Çok az uyumak', 'Çok az yemek'],
    ['Ünlü ama fakir', 'Zengin ama tanınmayan'], ['Ömür boyu pizza', 'Ömür boyu mantı'],
    ['Soğanlı menemen', 'Soğansız menemen'], ['Hep terlemek', 'Hep üşümek'], ['Bütün dilleri konuşmak', 'Hayvanlarla konuşmak'],
    ['Uzaya gitmek', 'Okyanusun dibine inmek'], ['Mesaj atmak', 'Telefonla aramak'], ['Pencere kenarı', 'Koridor tarafı'],
    ['Her sabah koşmak', 'Her akşam bulaşık yıkamak'], ['Hiç yalan söyleyememek', 'Hiç doğruyu söyleyememek'],
    ['Dev bir ördekle dövüşmek', 'Yüz minik atla dövüşmek'], ['Islak çorapla gezmek', 'Ayakkabıda taşla gezmek'],
    ['Komik olmak', 'Zeki olmak'], ['Plan yapmak', 'Akışına bırakmak'], ['Evde film gecesi', 'Dışarıda konser'],
    ['Hep aynı kıyafet', 'Hep aynı yemek'], ['Sucuklu tost', 'Kaşarlı tost'], ['Hediye almak', 'Hediye vermek'],
    ['Hızlı araba', 'Rahat koltuk'], ['Ejderha beslemek', 'Tek boynuzlu ata binmek'], ['Yağmur sesi', 'Dalga sesi'],
    ['Klavyeyle oynamak', 'Oyun koluyla oynamak'], ['Sırrı öğrenmek', 'Sürprizi beklemek'],
    ['Herkesin düşüncesini duymak', 'Herkesin seninkini duyması'], ['Baklava', 'Künefe'],
    ['Asansörde kalmak', 'Trafikte kalmak'], ['Patates kızartması', 'Soğan halkası'],
  ]),
  words: pairs([
    ['Elma', 'Armut'], ['Kedi', 'Kaplan'], ['Çay', 'Kahve'], ['Deniz', 'Göl'], ['Uçak', 'Helikopter'],
    ['Gitar', 'Bağlama'], ['Doktor', 'Hemşire'], ['Kalem', 'Fırça'], ['Kar', 'Dolu'], ['Pizza', 'Lahmacun'],
    ['Kütüphane', 'Kitapçı'], ['Bisiklet', 'Motosiklet'], ['Ayakkabı', 'Terlik'], ['Yastık', 'Yorgan'], ['Güneş', 'Ay'],
    ['Futbol', 'Basketbol'], ['Çatal', 'Kaşık'], ['Otobüs', 'Tramvay'], ['Aslan', 'Kurt'], ['Karpuz', 'Kavun'],
    ['Sinema', 'Tiyatro'], ['Ayna', 'Pencere'], ['Dondurma', 'Muhallebi'], ['Orman', 'Park'], ['Saat', 'Takvim'],
    ['Köprü', 'Tünel'], ['Şapka', 'Bere'], ['Arı', 'Sinek'], ['Peynir', 'Yoğurt'], ['Düğün', 'Nişan'],
    ['Öğretmen', 'Müdür'], ['Yunus', 'Balina'], ['Merdiven', 'Asansör'], ['Radyo', 'Televizyon'], ['Kaktüs', 'Gül'],
    ['Çadır', 'Karavan'], ['Bavul', 'Çanta'], ['Limon', 'Portakal'], ['Korsan', 'Denizci'], ['Hayalet', 'Vampir'],
    ['Polis', 'Dedektif'], ['Bal', 'Reçel'], ['Kış', 'Sonbahar'], ['Tren', 'Metro'], ['Berber', 'Terzi'],
    ['Makas', 'Bıçak'], ['Havuz', 'Plaj'], ['Mum', 'Ampul'], ['Ekmek', 'Simit'], ['Satranç', 'Tavla'],
  ]),
  topics: [
    'Kimsenin bilmediği bir huyun', 'Çocukken inandığın saçma bir şey', 'En son neye boş yere sinirlendin?',
    'Yalnızken yaptığın tuhaf bir şey', 'Hayatındaki en gereksiz para harcaman', 'Söylediğin küçük bir yalan',
    'En utandığın anlardan biri', 'Rüyanda gördüğün en garip şey', 'Gizlice sevdiğin bir şarkı ya da film',
    'Asla yemeyeceğin bir şey ve nedeni', 'Bir günlüğüne görünmez olsan ne yaparsın?', 'Kimseye söylemediğin bir yeteneğin',
    'Yanlış anladığın ve geç fark ettiğin bir şey', 'Bugüne kadar uydurduğun en iyi bahane', 'Telefonundaki en gereksiz şey',
    'Küçükken ne olmak isterdin?', 'Herkesin sevdiği ama senin sevmediğin bir şey', 'Bir hayvan olsan hangisi olurdun, neden?',
    'En saçma korkun', 'Son aradığın tuhaf internet araması', 'Bir ülke kursan ilk yasan ne olurdu?',
    'Piyango çıksa ilk alacağın saçma şey', 'Bir türlü bırakamadığın bir alışkanlık', 'Okulda başına gelen komik bir şey',
    'Hâlâ sakladığın gereksiz bir eşya', 'Birine yaptığın en iyi şaka', 'Kırıp da kimseye söylemediğin bir şey',
    'Uzaylılara insanları tek cümleyle anlat', 'Kendi hayatının filmine bir ad ver', 'Zamanda geri gitsen neyi değiştirirsin?',
    'Kendine verdiğin ama tutmadığın bir söz', 'Mutfakta yaşadığın en büyük felaket', 'Duyduğun en kötü tavsiye',
    'Issız adaya götüreceğin en işe yaramaz şey', 'Seni hemen ağlatan ya da güldüren bir şey', 'Buradakilere küçük bir itiraf',
  ],
};

export class Deck {
  #storage;
  #custom = emptyPools();
  #bags = new Map(); // havuz -> çekilmeyi bekleyen kartlar
  #last = new Map(); // havuz -> son çekilen kart

  /** @param {{ storage?: Storage }} [options]  Özel kartların saklandığı yer */
  constructor({ storage = browserStorage() } = {}) {
    this.#storage = storage;
    try {
      this.#merge(JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}'));
    } catch {
      // Bozuk ya da okunamayan kayıt: yalnızca hazır kartlarla devam edilir.
    }
  }

  get customCount() {
    return Object.values(this.#custom).reduce((sum, items) => sum + items.length, 0);
  }

  all(pool) {
    assertPool(pool);
    return [...BUILT_IN[pool], ...this.#custom[pool]];
  }

  /** Rastgele kart çeker. Havuz bitmeden aynı kart gelmez; bitince yeniden karışır. */
  draw(pool) {
    let bag = this.#bags.get(pool);
    if (!bag?.length) {
      bag = shuffle(this.all(pool));
      if (bag.at(-1) === this.#last.get(pool)) bag.unshift(bag.pop());
      this.#bags.set(pool, bag);
    }
    const card = bag.pop();
    this.#last.set(pool, card);
    return card;
  }

  /**
   * Ana ekrandan yapıştırılan kartları ekler ve bu tarayıcıda saklar.
   *  - Metin: her satır bir kart; ikili havuzlarda "taraf 1 | taraf 2"
   *  - JSON:  { "categories": ["…"], "words": [["…", "…"]] } ya da seçili havuz için düz liste
   * @param {string} text
   * @param {string} [pool]  Metin ve düz liste için zorunlu
   * @returns {{ added: number, rejected: Array<{ text: string, reason: string }>, saved: boolean }}
   */
  add(text, pool) {
    const trimmed = String(text).trim();
    let source;
    if (/^[[{]/.test(trimmed)) {
      try {
        source = JSON.parse(trimmed);
      } catch {
        return { added: 0, rejected: [{ text: trimmed.slice(0, 40), reason: 'JSON okunamadı.' }], saved: false };
      }
    } else {
      source = trimmed.split(/\r?\n/).filter((line) => line.trim());
    }
    if (Array.isArray(source)) {
      assertPool(pool);
      source = { [pool]: source };
    }
    const report = this.#merge(source);
    return { ...report, saved: report.added > 0 && this.#save() };
  }

  clearCustom() {
    this.#custom = emptyPools();
    this.#bags.clear();
    try {
      this.#storage?.removeItem(STORAGE_KEY);
    } catch {
      // Depolama kapalıysa silinecek kayıt da yoktur.
    }
  }

  #merge(source) {
    const rejected = [];
    let added = 0;
    for (const [pool, items] of Object.entries(source ?? {})) {
      if (!isPool(pool) || !Array.isArray(items)) {
        rejected.push({ text: pool, reason: `Havuz adı şunlardan biri olmalı ve bir liste içermeli: ${Object.values(POOL).join(', ')}.` });
        continue;
      }
      const known = new Set(this.all(pool).map(cardKey));
      const fresh = [];
      for (const item of items) {
        const { card, reason } = readCard(item, pool);
        if (!card) rejected.push({ text: describe(item), reason });
        else if (known.has(cardKey(card))) rejected.push({ text: describe(item), reason: 'Bu kart zaten var.' });
        else if (this.#custom[pool].length + fresh.length >= MAX_CUSTOM) rejected.push({ text: describe(item), reason: `Bir havuza en fazla ${MAX_CUSTOM} özel kart eklenir.` });
        else {
          known.add(cardKey(card));
          fresh.push(card);
        }
      }
      this.#custom[pool].push(...fresh);
      added += fresh.length;
      // Süren desteye karışsın; çekilmiş kartlar geri gelmesin.
      const bag = this.#bags.get(pool);
      if (bag) this.#bags.set(pool, shuffle([...bag, ...fresh]));
    }
    return { added, rejected };
  }

  #save() {
    try {
      this.#storage.setItem(STORAGE_KEY, JSON.stringify(this.#custom));
      return true;
    } catch {
      return false; // Kartlar bu oturumda yine kullanılır.
    }
  }
}

/** Metni, [a, b] listesini ya da { a, b } nesnesini havuzun kart biçimine çevirir. */
function readCard(item, pool) {
  if (!PAIR_POOLS.has(pool)) {
    const card = cleanText(item);
    if (!card) return { reason: 'Kart bir metin olmalı.' };
    return card.length > MAX_LENGTH[pool] ? tooLong(pool) : { card };
  }
  const sides = typeof item === 'string' ? item.split('|') : Array.isArray(item) ? item : [item?.a, item?.b];
  const [a, b] = sides.map(cleanText);
  if (sides.length !== 2 || !a || !b) return { reason: 'İki taraf gerekli: "taraf 1 | taraf 2".' };
  if (cardKey(a) === cardKey(b)) return { reason: 'İki taraf aynı olamaz.' };
  return Math.max(a.length, b.length) > MAX_LENGTH[pool] ? tooLong(pool) : { card: { a, b } };
}

function tooLong(pool) {
  return { reason: `En fazla ${MAX_LENGTH[pool]} karakter olabilir.` };
}

/** Boşlukları toparlar; satırı bozan ve yazı yönünü çeviren görünmez karakterleri atar. */
export function cleanText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/gu, '').trim();
}

/** Aynı kartı büyük/küçük harf farkına rağmen tanır. */
function cardKey(card) {
  return (typeof card === 'string' ? card : `${card.a}|${card.b}`).toLocaleLowerCase('tr');
}

function describe(item) {
  return (typeof item === 'string' ? item : JSON.stringify(item) ?? '').trim().slice(0, 40);
}

function isPool(pool) {
  return Object.values(POOL).includes(pool);
}

function assertPool(pool) {
  if (!isPool(pool)) throw new Error(`Bilinmeyen havuz: "${pool}". Geçerli: ${Object.values(POOL).join(', ')}.`);
}

function emptyPools() {
  return Object.fromEntries(Object.values(POOL).map((pool) => [pool, []]));
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // Tarayıcı depolamayı tümden kapatmış olabilir.
  }
}
