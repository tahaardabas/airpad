# AirPad

**Oyunu aç: https://tahaardabas.github.io/airpad/**

Bir ekranı oyun alanına, telefonları kumandaya çeviren parti oyunu platformu. Tamamen statiktir: kurulacak sunucu, derleme adımı ya da paket yoktur.

- **Vampir Köylü:** Sesli moderatörlü gizli rol oyunu (4-15 oyuncu).
- **Kum Saati:** Ekranı kumla dolduran geri sayım, telefonlar aynı süreyi gösterir (0-15 oyuncu).
- **Choose!:** Parmağını basılı tutanlar arasından rastgele seçer (0-15 oyuncu).
- **Girdi Monitörü:** Bağlantıyı ve tuşları denemek için.

## Bilgisayarda deneme

`index.html` dosyasına çift tıklamak yetmez; tarayıcılar JavaScript modüllerini dosyadan açmaz. Proje klasöründe küçük bir sunucu başlatın:

```
python -m http.server 8080
```

1. `http://localhost:8080` adresini açıp **Oda aç** düğmesine basın.
2. Lobideki **Telefonsuz denemek için bu bilgisayarda kumanda aç** bağlantısına tıklayın. Her tıklama ayrı bir oyuncu açar.
3. **Girdi Monitörü**'nü başlatıp kumandadaki tuşlara basın. **Vampir Köylü** için en az 4 kumanda sekmesi açın.

Gerçek telefonla denemek için ana ekranı `localhost` yerine bilgisayarın yerel ağ adresiyle açın (Windows'ta `ipconfig` çıktısındaki IPv4 adresi, örneğin `http://192.168.1.20:8080`). QR kod o adrese göre oluşur. Bağlantı açılmıyorsa Windows Güvenlik Duvarı Python'a izin istemiş olabilir.

## GitHub Pages'te yayınlama

1. GitHub Desktop'ta **File > Add local repository** ile bu klasörü ekleyin, **Publish repository** düğmesine basın ve **Keep this code private** kutusunu kapatın. Ücretsiz hesapta Pages yalnızca herkese açık depoda çalışır.
2. Depoda **Settings > Pages** sayfasını açın, kaynak olarak **Deploy from a branch**, dal olarak `main`, klasör olarak `/ (root)` seçin.
3. Birkaç dakika sonra `https://kullanici.github.io/depo/` adresi açılır.

`.nojekyll` dosyasını silmeyin. O olmadan GitHub, `_shared` ve `_template` gibi alt çizgiyle başlayan klasörleri yayına almaz; Kum Saati ve Choose! açılmaz.

## Bilinmesi gerekenler

- **İnternet gerekir.** Oyun verisi telefonla ana ekran arasında gider, ama ikisi birbirini PeerJS'in ücretsiz bulut sunucusu üzerinden bulur. PeerJS, QR ve yazı tipi dosyaları da internetten yüklenir.
- **Aynı Wi-Fi en sağlıklısıdır.** Bazı mobil veri, okul, iş yeri ve misafir ağları cihazların doğrudan konuşmasını engeller. Telefon bu durumda ne yapılacağını söyler.
- **Ekranı açık tutma ve titreşim** cihaza bağlıdır. Ekranı açık tutma HTTPS ister (GitHub Pages'te çalışır, yerel ağ adresinde çalışmaz). iPhone titreşimi desteklemez; orada ekran kısa süre parlar.
- **Oda kodu gizli değildir.** 4 haneyi bilen ya da tahmin eden herkes katılabilir.

## Vampir Köylü

Moderatör bilgisayardır: geceyi, sırayı ve sonucu sesli okur. Telefonlar gizli rolü gösterir, gece seçimlerini ve gündüz oylarını alır.

1. Lobiden **Vampir Köylü**'yü başlatın, ayarları seçip **Rolleri dağıt** düğmesine basın.
2. Herkes karta **basılı tutarak** rolünü görür. Parmak kalkınca rol ekrandan silinir.
3. Gece uyuyanların telefonu tamamen siyahtır. Sırası gelen titreşimle uyarılır (iPhone titremez) ve seçimini yapar.
4. Gündüz tartışılır, sonra telefonlardan oy verilir ya da pas geçilir.

| Oyuncu | Vampir | Doktor | Kahin | Köylü |
|--------|--------|--------|-------|-------|
| 4-5 | 1 | 1 (ayarla kapatılabilir) | yok | kalanlar |
| 6-8 | 2 | 1 | 1 | kalanlar |
| 9-12 | 3 | 1 | 1 | kalanlar |
| 13-15 | 4 | 1 | 1 | kalanlar |

- Vampirlerin seçimi, yarıdan fazlası aynı kişide birleşince kilitlenir. Süre dolarsa en çok seçilen, eşitlikte kura geçerlidir. Kimse seçmezse o gece ölen olmaz.
- Pas da bir oydur: tek başına en çok oyu alırsa kimse elenmez.
- Elenen oyuncunun rolü oyun bitene kadar açıklanmaz.
- Doktor ya da kahin öldüyse gece o sıra atlanır, yani öldüğü anlaşılır.
- **Ses:** Anonslar tarayıcının Türkçe sesiyle okunur. Bilgisayarda Türkçe ses yoksa oyun uyarır; Microsoft Edge genellikle Türkçe sesle gelir. "Tüm telefonlar" seçeneğinde telefonların sesi açık olmalıdır.

Süreler `js/games/vampir-koylu/host.js` dosyasının başındaki `SECONDS` içindedir, ayarların başlangıç değerleri `manifest.js` içindedir.

## Kum Saati

Telefon bağlı olmadan da açılır.

- Süreyi değiştirmek için saate dokunup kadranı çevirin. Kadranın tam turu 30 saniyeden 60 dakikaya kadar seçilir.
- Telefonlar aynı süreyi gösterir. Herkes **Hazırım** deyince süre kendiliğinden başlar.
- **Ayarlar**'dan telefonların süreyi başlatıp durdurmasına izin verilebilir; zil, titreşim ve telefondaki kum kapatılabilir.

## Choose!

Telefon bağlı olmadan da açılır.

- Dokunmatik ekranda (tablet, telefon) herkes parmağını ekrana koyar, en çok 10 parmak. Bilgisayar ya da televizyonda herkes **kendi telefonunu** basılı tutar. İkisi birlikte de olur.
- Son parmaktan sonra halka dolar, kura çekilir ve seçilenler büyür. Seçilen parmak o sırada kalkarsa kura baştan başlar.
- **Ayarlar**'dan kaç kişinin seçileceği (1-10), bekleme ve seçim süreleri değişir. Kuranın başlaması için seçilecek kişiden en az bir fazla parmak gerekir.

## Yeni Oyun Nasıl Eklenir?

`js/core/` altındaki dosyalara dokunmanız gerekmez.

1. `js/games/_template/` klasörünü kopyalayıp adını değiştirin, örneğin `js/games/bilgi-yarismasi/`.
2. Yeni klasördeki `manifest.js` içinde `id` alanını klasör adıyla aynı yapın, diğer alanları doldurun.
3. `js/games/registry.js` listesine klasör adını ekleyin:

   ```js
   export const GAMES = [
     'vampir-koylu',
     'kum-saati',
     'parmak-secici',
     'input-monitor',
     'bilgi-yarismasi',
   ];
   ```

Oyun lobide görünür. Bir hata varsa listede nedeni yazar, ayrıntısı tarayıcı konsolundadır.

### manifest.js

| Alan | Açıklama |
|------|----------|
| `id` | Klasör adıyla aynı olmalı |
| `name`, `description` | Lobide görünür |
| `minPlayers` | Bu sayıya ulaşılmadan oyun başlatılamaz. `0` ise telefonsuz da açılır |
| `maxPlayers` | En fazla 15. Fazlası izleyici olur, yer açılınca oyuna girer |
| `defaultLayout` | Oyun başlarken telefonlarda açılacak kumanda (`layoutConfig`) |

### host.js

Ana ekranda çalışır. `export default` ile verilen nesnede beş işlevin hepsi bulunmalıdır.

| İşlev | Ne zaman çağrılır |
|-------|-------------------|
| `init({ container, players, sendToPlayer, broadcast, endGame })` | Oyun açılırken |
| `onPlayerInput(playerId, control, value)` | Telefondan girdi gelince |
| `onPlayerJoin(player)` | Oyun sürerken yeni oyuncu gelince **ve kopan oyuncu dönünce** |
| `onPlayerLeave(playerId)` | Oyuncunun bağlantısı kopunca |
| `destroy()` | Lobiye dönerken. Zamanlayıcıları ve `window`/`document` dinleyicilerini burada kapatın |

- `player` şudur: `{ id, name, color, connected }`.
- Kopan oyuncunun yeri 60 saniye tutulur. Kaydını `onPlayerLeave` içinde silmezseniz puanıyla geri döner.
- Tuşa basılıyken bağlantı koparsa platform önce `value = false` gönderir; karakter takılı kalmaz.

Oyundan telefona gönderilebilecek mesajlar:

```js
import { MSG } from '../../core/protocol.js';

// Puan, durum ve mesaj. Yazmadığınız alan eski değerini korur, null temizler.
sendToPlayer(id, { type: MSG.PLAYER_HUD, score: 10, status: 'Sıra sende', message: 'Bir kart seç' });

// Titreşim: milisaniye ya da [titreşim, ara, titreşim]
sendToPlayer(id, { type: MSG.HAPTIC, pattern: [80, 60, 80] });

// Oyun sürerken kumandayı değiştir (tek oyuncu için sendToPlayer, herkes için broadcast)
broadcast({ type: MSG.GAME_START, layoutConfig: { type: 'buzzer', label: 'BAS' } });
```

### Kumanda düzenleri

| `type` | Ek alanlar | Gönderdiği kontroller |
|--------|------------|------------------------|
| `buzzer` | `label`, `control` | `buzz` |
| `left-right-action` | `actions` (1 ya da 2) | `left`, `right`, aksiyonlar (varsayılan `a`) |
| `dpad-actions` | `actions` (1 ya da 2) | `up`, `down`, `left`, `right`, aksiyonlar (varsayılan `a`, `b`) |
| `waiting` | `message` | yok |
| `custom` | size kalmış | `controller.js` belirler |

`actions` örneği: `[{ control: 'jump', label: 'Zıpla' }, { control: 'fire', label: 'Ateş' }]`. Hazır düzenlerde `value`, basınca `true`, bırakınca `false` olur.

### Özel kumanda (controller.js)

`{ type: 'custom' }` düzeninde telefon, oyunun kendi `controller.js` dosyasını çizer. `init({ container, player, layoutConfig, sendInput, vibrate })` zorunlu, `onMessage(message)` ve `destroy()` isteğe bağlıdır.

- `sendInput(control, value)` `true`/`false`, sayı, metin ya da küçük nesne alır.
- Aynı değer art arda gönderilmez. Tekrarlanan bir olay için (örneğin aynı cevaba iki kez basmak) önce `true`, sonra `false` gönderin.
- Sayılar ve nesneler saniyede en fazla 30 kez gider, son değer her zaman ulaşır.
- Ana ekrandaki oyun `sendToPlayer(id, { type: 'KENDI_MESAJIM', ... })` ile özel kumandaya veri yollayabilir; mesaj `onMessage` işlevine düşer.

## Dosya düzeni

| Yol | Görevi |
|-----|--------|
| `index.html`, `host.html`, `controller.html` | Giriş, ana ekran, telefon |
| `js/core/protocol.js` | Mesaj tipleri, sabitler, gelen verinin doğrulanması |
| `js/core/network-host.js` | Oda açma, oyuncuların bağlanması ve kopması |
| `js/core/network-controller.js` | Telefonun bağlanması, yeniden bağlanması, girdi gönderimi |
| `js/core/controller-ui.js` | `layoutConfig`'e göre kumanda çizimi |
| `js/core/game-loader.js` | Oyunları listeleme, başlatma, kapatma |
| `js/core/wake-lock.js` | Ekranı açık tutma |
| `js/games/` | Oyunlar, şablon ve kayıt listesi |
| `js/games/_shared/` | Oyunların ortak kullanabileceği parçalar: ayar formu, sinyal sesi, `TIMER_SYNC`, `PICK_RESULT` ve `HAPTIC` mesajları |

Protokole belgedekilere ek iki mesaj vardır: `PONG` (telefon kopmayı ve gecikmeyi ölçer) ve `REJECTED` (oda dolu ya da kumanda başka sekmede açıldı).
