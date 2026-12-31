/** Ana ekran arayüzünün ortak parçaları: öğe oluşturma ve kaydedilen ayarlar. */

export function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(label, className, onClick) {
  const node = h('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** Saniyeyi 01:30 biçiminde yazar. Son saniye bitene kadar 00:00 görünmez. */
export function clockText(seconds) {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

/** Kayıtlı ayarları okur; eksik ya da türü bozuk olanın yerine başlangıç değeri gelir. */
export function loadSettings(key, defaults) {
  const settings = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(key)) ?? {};
    for (const name of Object.keys(settings)) {
      if (typeof saved[name] === typeof settings[name]) settings[name] = saved[name];
    }
  } catch {
    // Bozuk kayıt: başlangıç değerleriyle devam edilir.
  }
  return settings;
}

export function saveSettings(key, settings) {
  localStorage.setItem(key, JSON.stringify(settings));
}

/**
 * @param {Array<{ key: string, label: string, options?: Array<[any, string]> }>} fields
 *   options varsa açılır liste, yoksa onay kutusu çizilir.
 */
export function settingsForm(fields, settings, onChange) {
  const form = h('div', 'settings');
  for (const { key, label, options } of fields) {
    const row = h('label', 'settings__row', label);
    let input;
    if (options) {
      input = h('select');
      input.append(...options.map(([value, text]) => {
        const option = h('option', '', text);
        option.value = value;
        option.selected = value === settings[key];
        return option;
      }));
      input.addEventListener('change', () => onChange(key, options[input.selectedIndex][0]));
    } else {
      input = h('input');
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

export const SETTINGS_STYLE = `
  .settings { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr)); gap: .15rem 2.5rem; max-width: 52rem; padding: .75rem 1.25rem; border-radius: .75rem; background: #12152f; color: #eef0ff; text-align: left; }
  .settings__row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 2.5rem; }
  .settings__row select { max-width: 60%; padding: .4rem .6rem; border: 1px solid #565b93; border-radius: .4rem; background: #1f2450; color: inherit; font: inherit; }
  .settings__row input { flex: none; width: 1.4rem; height: 1.4rem; accent-color: var(--butter); }
`;
