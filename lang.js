// Italian is the main language, English the second one. The code speaks with short English keys; this list says how each looks in Italian.
// In the page: data-s="KEY" = a word from this list, data-en="..." = the English version of a longer Italian text.
const IT = {
  ROTATE: 'RUOTA', ZOOM: 'ZOOM', MOVE: 'SPOSTA', TILT: 'INCLINA', HOLD: 'PRESA', LAYER: 'STRATO', COLOUR: 'COLORE', MODEL: 'OPERA', RESET: 'RESET',
  BACK: 'INDIETRO', WALL: 'MURO', SPRAY: 'SPRAY', '2 HANDS': '2 MANI', 'LOADING …': 'CARICO …', 'ALLOW THE CAMERA': 'CONSENTI LA WEBCAM', 'COULD NOT LOAD. RELOAD THE PAGE': 'NON SI CARICA. RICARICA LA PAGINA', 'HANDS AWAY': 'VIA LE MANI', GESTURES: 'GESTI', HEAD: 'TESTA', 'CAM BG': 'SFONDO CAM', AUDIO: 'AUDIO', ON: 'ON', OFF: 'OFF',
  SNAP: 'FOTO', CAN: 'BOMBOLETTA', CAP: 'CAP', NEXT: 'ALTRO', 'BACK TO PIECES': 'TORNA ALLE OPERE', 'CLEAN WALL': 'PULISCI MURO',
  REAL: 'REALE', MIRROR: 'SPECCHIO', CONTOUR: 'CONTORNO', POINTS: 'PUNTI', RELIEF: 'RILIEVO', PHOTO: 'FOTO',
  PURPLE: 'VIOLA', 'DARK BLUE NEON': 'NEON BLU NOTTE', 'RED N WHITE': 'ROSSO E BIANCO', 'ACID GREEN': 'VERDE ACIDO', 'BLACK N WHITE': 'BIANCO E NERO',
  'HOT PINK': 'ROSA SHOCK', ACID: 'ACIDO', CYAN: 'CIANO', ORANGE: 'ARANCIO', RED: 'ROSSO', VIOLET: 'VIOLA', CHROME: 'CROMO', BLACK: 'NERO',
  SOFT: 'MORBIDO', FAT: 'LARGO', SKINNY: 'SOTTILE', 'SOFT CAP': 'CAP MORBIDO', 'FAT CAP': 'CAP LARGO', 'SKINNY CAP': 'CAP SOTTILE',
  // the names of the pieces stay in English on purpose (user, 2026-12-26)
  'Giga · wall 2025': 'Giga · muro 2025', 'Giga · canvas 100x70 · both layers': 'Giga · tela 100x70 · i due strati', 'Giga · canvas 100x70 · grey layer': 'Giga · tela 100x70 · strato grigio',
  'Giga · w/ @tenpone · head 1 of 3': 'Giga · con @tenpone · testa 1 di 3',
  'Giga · 2024 · painting + ink': 'Giga · 2024 · pittura + inchiostro', 'Giga · staircase': 'Giga · scalinata', 'Giga · canvas 30x30 + plexiglass · 2024': 'Giga · tela 30x30 + plexiglass · 2024',
  'Giga · w/ @egoioego @francepenci @tera_drop': 'Giga · con @egoioego @francepenci @tera_drop',
  MUSIC: 'MUSICA', MIC: 'MICROFONO', CHILL: 'CHILL', RAINBOW: 'ARCOBALENO', 'RAINBOW CAN UNLOCKED': 'BOMBOLETTA ARCOBALENO SBLOCCATA', 'YOUR PAINT IS STILL HERE': 'LA TUA VERNICE È ANCORA QUI',
  'YOUR PAINT IS ON THE BONES': 'LA TUA VERNICE È SULLE OSSA', GO: 'VIA', LATE: 'TARDI', BUSTED: 'BECCATO', RECORD: 'RECORD', 'NEW RECORD': 'NUOVO RECORD',
  'HANDS FOUND': 'MANI TROVATE', UNDO: 'ANNULLA', 'PAINT IS BACK': 'VERNICE RIMESSA', 'ALREADY CLEAN': 'GIÀ PULITO', 'CLEAN ALL WALLS': 'PULISCI TUTTI I MURI', 'SURE?': 'SICURO? PREMI ANCORA', 'ALL WALLS CLEAN': 'MURI PULITI',
  LEVEL: 'LIVELLO', GOAL: 'PRESO', RINGS: 'CERCHI', CHASE: 'INSEGUI', PATROL: 'PATTUGLIA', ALL: 'TUTTO INSIEME', 'HANDS OFF': 'FERMO', 'THEY ARE COMING': 'ARRIVANO',
  'RINGS HOW': 'Riempi i cerchi prima che si chiudano.', 'CHASE HOW': 'Resta sul cerchio che scappa.', 'PATROL HOW': 'Riempi i cerchi. Con la luce accesa smetti di spruzzare.', 'ALL HOW': 'Cerchi, fughe e luci. Non toccare le sirene.',
  'WALL 1': 'MURO 1', 'WALL 2': 'MURO 2', 'WALL 3': 'MURO 3', 'Giga · kitchen tiles · 2024': 'Giga · piastrelle di cucina · 2024',
  'WALL ONLY': 'SOLO MURO', 'HEAD POS': 'POS. TESTA', 'PIECE IS BACK': 'OPERA DI NUOVO IN 3D', 'FOLLOWS HEAD': 'SEGUE LA TESTA',
  LOADING: 'CARICO', RESPECT: 'RISPETTO', CROSSING: 'CROSSING', CLEAN: 'PULITO', 'HEAD ON': 'SEGUE LA TESTA: ON', 'HEAD OFF': 'SEGUE LA TESTA: OFF', 'GESTURES ON': 'GESTI ON', 'AUDIO ON': 'AUDIO ON',
  'LOCKED WHILE CROSSING': 'BLOCCATO DURANTE IL CROSSING', 'ONLY .GLB FILES': 'SOLO FILE .GLB', 'COULD NOT READ FILE': 'FILE NON LEGGIBILE',
  'DRAG = SPRAY': 'TRASCINA = SPRAY', 'DRAG = MOVE': 'TRASCINA = SPOSTA', 'DRAG = ROTATE': 'TRASCINA = RUOTA', 'DRAG UP / DOWN = ZOOM': 'TRASCINA SU / GIÙ = ZOOM',
  'LOADING HAND TRACKING …': 'CARICO IL RICONOSCIMENTO DELLE MANI …', 'NO CAMERA': 'NESSUNA WEBCAM', 'NO MICROPHONE': 'NESSUN MICROFONO', 'TURN GESTURES ON FIRST': 'PRIMA ATTIVA I GESTI',
  'LOW LIGHT: CAMERA BOOST ON': 'POCA LUCE: WEBCAM POTENZIATA', 'starting camera …': 'avvio la webcam …',
  'Camera not available': 'Webcam non disponibile', 'You can still use mouse or touch.': 'Puoi comunque usare il mouse o le dita.',
  VERTS: 'VERTICI', YAW: 'ANGOLO', HAND: 'MANO', CAM: 'WEBCAM', FPS: 'FPS', MODE: 'MODO', BOOST: 'BOOST', SEARCHING: 'CERCO', LEFT: 'SX', RIGHT: 'DX',
  PALM: 'PALMO', THUMB: 'POLLICE', VICTORY: 'VITTORIA', ROCK: 'ROCK', FIST: 'RIPOSO', REST: 'RIPOSO', AIM: 'MIRA', NONE: 'NESSUNA', SPHERE: 'SFERA', POINT: 'INDICE', OTHER: 'ALTRO',
};
export const lang = { now: 'it' };
const EN = { 'HEAD ON': 'FOLLOWS HEAD: ON', 'HEAD OFF': 'FOLLOWS HEAD: OFF', GOAL: 'GOT IT', ALL: 'ALL TOGETHER', 'RINGS HOW': 'Fill the rings before they close.', 'CHASE HOW': 'Stay on the ring that runs away.', 'PATROL HOW': 'Fill the rings. Stop spraying while the light is on.', 'ALL HOW': 'Rings, runners and lights. Don\'t touch the sirens.' };      // only where the key is not the text
export const t = (s) => (lang.now === 'it' ? IT : EN)[s] ?? s;
export const put = (el, s) => { el.dataset.s = s; el.textContent = t(s); };
const read = () => { try { return localStorage.getItem('tempo-morto-lang'); } catch { return null; } };
export function setLang(l, keep = true) {
  lang.now = l === 'en' ? 'en' : 'it'; document.documentElement.lang = lang.now;
  if (keep) try { localStorage.setItem('tempo-morto-lang', lang.now); } catch { /* private window */ }
  document.querySelectorAll('[data-s]').forEach((e) => { e.textContent = t(e.dataset.s); });
  document.querySelectorAll('[data-en]').forEach((e) => { e.dataset.it ??= e.innerHTML; e.innerHTML = lang.now === 'it' ? e.dataset.it : e.dataset.en; });
  document.querySelectorAll('[data-t-en]').forEach((e) => { e.dataset.tIt ??= e.title; e.title = lang.now === 'it' ? e.dataset.tIt : e.dataset.tEn; });
}
// always Italian the first time; the visitor's choice is remembered, and ?en / ?it in the link picks one
const q = new URLSearchParams(location.search);
setLang(q.has('en') ? 'en' : q.has('it') ? 'it' : read() || 'it', false);
