/**
 * Parti oyunlarının host.js iskeleti: deste, kayıtlı ayarlar, oyun ve sahne burada kurulur.
 * Oyun PartyScreen'i genişletip render() yazar, dosyanın sonunda hostModule(Ekran) dışa aktarır.
 */
import { loadSettings, saveSettings } from '../_shared/ui.js';
import { Deck } from './deck-tr.js';
import { PartyStage } from './party-stage.js';

export class PartyScreen {
  game;
  stage;
  #isOpen = false;

  /**
   * @param {object} api                 Çekirdeğin init() ile verdiği nesne
   * @param {object} options
   * @param {typeof import('./party-game.js').PartyGame} options.Game
   * @param {object} options.manifest
   * @param {string} options.className   Oyunun stil sınıfı
   * @param {string} options.style
   * @param {object[]} options.fields    Ayar alanları (settingsForm)
   * @param {Array<[string, string, string]>} options.pools  Özel kart eklenebilen havuzlar: [havuz, ad, örnek]
   */
  constructor(api, { Game, manifest, className, style, fields, pools }) {
    const settingsKey = `airpad.${manifest.id}.ayarlar`;
    const deck = new Deck();
    this.game = new Game({
      api,
      deck,
      settings: loadSettings(settingsKey, manifest.settings),
      onChange: () => this.#update(),
      onTime: (secondsLeft) => this.stage?.showTime(secondsLeft),
    });
    this.stage = new PartyStage({
      container: api.container,
      game: this.game,
      name: manifest.name,
      className,
      style,
      fields,
      onSetting: (key, value) => {
        this.game.changeSetting(key, value);
        saveSettings(settingsKey, this.game.settings);
      },
      onLeave: api.endGame,
      cards: { deck, pools },
    });
  }

  /** Oyunun yazdığı kısım: ortadaki alanı (this.stage.main) oyunun durumuna göre çizer. */
  render() {}

  open() {
    this.#isOpen = true;
    this.#update();
  }

  destroy() {
    this.game.destroy();
    this.stage.destroy();
  }

  #update() {
    if (!this.#isOpen) return; // Kurulurken gelen değişiklikler; open() hepsini birden çizer
    this.stage.render();
    this.render();
  }
}

/** Çekirdeğin beklediği host.js sözleşmesi. */
export function hostModule(Screen) {
  let screen = null;
  return {
    init(api) {
      screen = new Screen(api);
      screen.open();
    },
    onPlayerInput(playerId, control, value) { screen?.game.input(playerId, control, value); },
    onPlayerJoin(player) { screen?.game.join(player); },
    onPlayerLeave(playerId) { screen?.game.leave(playerId); },
    destroy() {
      screen?.destroy();
      screen = null;
    },
  };
}
