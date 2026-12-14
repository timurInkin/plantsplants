// Экран приложения внутри Telegram (Mini App).
function app() {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) { tg.ready(); tg.expand(); }
  const initData = (tg && tg.initData) || '';

  // Тема: пока человек сам не выбрал, как в Telegram. Выбор хранится на телефоне и в облаке Telegram (на всех устройствах).
  const cloud = tg && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast('6.9') ? tg.CloudStorage : null;
  let theme = null; // 'light' | 'dark' | null
  try { theme = localStorage.getItem('theme'); } catch (e) {}
  const isDark = () => (theme ? theme === 'dark' : !!(tg && tg.colorScheme === 'dark'));
  function applyTheme() {
    const dark = isDark();
    document.documentElement.classList.toggle('dark', dark);
    const c = dark ? '#121513' : '#EEF1EC';
    if (tg) try { tg.setHeaderColor(c); tg.setBackgroundColor(c); } catch (e) {}
  }
  function setTheme(t) {
    theme = t;
    try { localStorage.setItem('theme', t); } catch (e) {}
    if (cloud) try { cloud.setItem('theme', t); } catch (e) {}
    applyTheme();
  }
  applyTheme();
  if (tg) tg.onEvent('themeChanged', () => { if (!theme) { applyTheme(); render(); } });
  if (cloud) {
    try {
      cloud.getItem('theme', (err, v) => {
        if (!err && (v === 'light' || v === 'dark') && v !== theme) { theme = v; try { localStorage.setItem('theme', v); } catch (e) {} applyTheme(); render(); }
      });
    } catch (e) {}
  }

  const root = document.getElementById('root');
  // Значки — это шрифт: пока он не загрузился, вместо значка было бы слово («photo_camera»). Такие слова прячем.
  const iconsReady = () => document.documentElement.classList.add('icons');
  try {
    document.fonts.load('20px "Material Symbols Rounded"', 'eco').then((f) => { if (f.length) iconsReady(); }, () => {});
  } catch (e) { iconsReady(); }
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const DAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
  const TABS = [['today', 'Сегодня'], ['plants', 'Цветы'], ['ferts', 'Удобрения'], ['scan', 'Скан']];
  const STATUS = { ok: ['всё ок', 'sage', 'check_circle'], watch: ['присмотреться', 'lime', ''], help: ['подлечить', 'warm', 'healing'] };
  const POT = { ok: ['горшок норм', 'sage'], small: ['тесный горшок', 'warm'], big: ['горшок великоват', 'lime'] };

  let state = null;
  // Экран берём из адреса (#today, #plant/<id>, #g=<id>/today). Telegram может дописать к нему свои параметры
  // (#tgWebAppData=…), например когда приложение открыто кнопкой «Открыть» в профиле бота: их отбрасываем.
  let route = (location.hash || '').slice(1).split(/[?&]/)[0];
  if (!/^(today|plants|ferts|scan|share|plant\/[\w-]+|fert\/[\w-]+|g=\d+(\/.*)?)$/.test(route)) route = 'today';
  // Чьи цветы на экране: null — свои, число — того, кто ими поделился. Ссылка из бота может открыть сразу их: #g=<id>/today
  let garden = null;
  const gm = route.match(/^g=(\d+)\/?(.*)$/);
  if (gm) { garden = Number(gm[1]); route = gm[2] || 'today'; }
  let scan = null;          // { status: 'loading' | 'done' | 'error', result, preview, error, target, started }
  let share = null;         // { status: 'loading' | 'done' | 'error', link, guests, error }
  let pickDay = null;       // у какого цветка открыт выбор дня последнего полива
  const plantSlides = {};   // какое фото открыто в галерее карточки цветка: { id: номер }
  let done = null;          // экран «Готово»: { title, sub, text, photo, icon, plant, next: [экран, надпись] }
  // Куда ведёт «назад» из карточки цветка: на экран, с которого её открыли (и на то же место в нём). По прямой ссылке — в «Цветы».
  let plantBack = null;     // { route, y }
  // Порядок в «Цветах»: сначала новые, сначала старые или по алфавиту. Помним на телефоне.
  const SORTS = [['new', 'Сначала новые'], ['old', 'Сначала старые'], ['abc', 'По алфавиту']];
  let plantSort = 'new';
  try { const v = localStorage.getItem('plantSort'); if (SORTS.some((x) => x[0] === v)) plantSort = v; } catch (e) {}
  let sortOpen = false;     // открыт список сортировки
  let fertJob = null;       // скан удобрения: { status: 'loading' | 'error', preview, started, stage, error, back: id удобрения, если его пересчитываем }
  let editVariety = null;   // где открыта правка сорта: 'scan' или id цветка
  let draft = { name: '', latin: '' }; // что набрано в полях сорта
  let busy = false;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dateLabel = (iso) => { const d = new Date(iso + 'T00:00:00Z'); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; };
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; };
  const days = (n) => n + ' ' + plural(n, 'день', 'дня', 'дней');
  const haptic = () => { try { tg.HapticFeedback.impactOccurred('light'); } catch (e) {} };
  // Получилось: телефон коротко вибрирует, внизу на пару секунд всплывает подтверждение.
  let toastTimer = null;
  function success(text) {
    try { tg.HapticFeedback.notificationOccurred('success'); } catch (e) {}
    if (!text) return;
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = '<span class="ms">check</span><span>' + esc(text) + '</span>';
    requestAnimationFrame(() => el.classList.add('on'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 2200);
  }
  // Иконки: Google Material Symbols (Rounded)
  const ms = (name) => '<span class="ms">' + name + '</span>';
  const byId = (id) => state.plants.find((p) => p.id === id);
  const photoUrl = (p) => p.photo;
  const own = () => !state || state.own !== false;
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const shortLabel = (iso) => { const d = new Date(iso + 'T00:00:00Z'); return WEEKDAYS[d.getUTCDay()] + ', ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()].slice(0, 3); };
  const clock = (t0) => { const s = Math.max(0, Math.floor((Date.now() - t0) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  // Похоже ли растение в карточке на новый скан: сравниваем род по латыни. false — точно разные.
  const genus = (latin) => String(latin || '').trim().split(/\s+/)[0].toLowerCase();
  const sameKind = (p, s) => { const a = genus(p && p.scan && p.scan.latin), b = genus(s && s.latin); return a && b ? a === b : null; };
  // Что можно в чужих цветах: смотреть и отмечать полив. Остальные запросы всегда про свои цветы.
  const GUEST_OK = ['/api/state', '/api/water', '/api/water/last', '/api/water-all'];

  async function api(path, body, raw) {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': raw ? 'image/jpeg' : 'application/json', 'X-Init-Data': initData,
        'X-Garden': garden && GUEST_OK.includes(path) ? String(garden) : '',
      },
      body: raw ? body : body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('Открой это из своего бота в Telegram');
    if (!res.ok) throw Object.assign(new Error(data.error || 'Что-то не грузится, попробуй ещё раз'), { gone: !!data.gone });
    return data;
  }

  // Ответы на действия приходят без списка коллекций: его храним с прошлого раза.
  function setState(s) { state = state && !s.gardens ? { ...state, ...s } : s; }

  const check = (done) => '<span class="check' + (done ? ' on' : '') + '">' + (done ? ms('check') : '') + '</span>';
  const chip = (text, cls, icon) => '<span class="chip ' + cls + '">' + (icon ? ms(icon) : '') + esc(text) + '</span>';
  // Текст модели после запятой: «Поливать, когда…» → «поливать, когда…». Аббревиатуры не трогаем.
  const lower = (t) => /^[A-ZА-ЯЁ][a-zа-яё]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
  const fact = (icon, text) => '<li>' + ms(icon) + '<span>' + esc(text) + '</span></li>';

  // ── Онбординг: сторис при первом входе, один раз. Тап справа — вперёд, слева — назад,
  // автопереход через 6,5 с, удержание ставит на паузу. Гость, открывший ссылку (#g=…), видит свой вариант.
  const OB_SECS = 6500;
  let ob = null;      // { list, i, hold, again }
  let obTimer = null;
  let onboarded = false;
  try { onboarded = localStorage.getItem('onboarded') === '1'; } catch (e) {}
  const markOnboarded = () => {
    onboarded = true;
    try { localStorage.setItem('onboarded', '1'); } catch (e) {}
    if (cloud) try { cloud.setItem('onboarded', '1'); } catch (e) {}
  };
  if (cloud) {
    try {
      cloud.getItem('onboarded', (err, v) => {
        if (!err && v === '1' && !onboarded) { onboarded = true; try { localStorage.setItem('onboarded', '1'); } catch (e) {} if (ob && !ob.again) finishOb(false); }
      });
    } catch (e) {}
  }

  const OB_LEAF = '<svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M58 18C39 18 22 30 20 51C19.6 55.2 21.3 58.6 24 60C28 52 35 44 46 37C36.8 46.5 30.8 54.4 27.6 61.2C30.8 62.6 34.8 62.6 39.2 61C55.5 55 61 37 58 18Z" fill="rgba(255,255,255,0.92)"/><path d="M22 61C22 61 32 45 47 36" stroke="#3F5839" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const obFact = (icon, text) => '<li>' + ms(icon) + '<span>' + text + '</span></li>';
  const obRow = (name, small, chipTxt, chipCls, done, green) => '<div class="row"><div class="hit">' + check(done) + '</div>' +
    '<div class="hit grow"><span class="thumb' + (green ? ' g' : '') + '">' + ms(green ? 'eco' : 'potted_plant') + '</span>' +
    '<span class="txt"><b>' + name + '</b><small>' + small + '</small></span>' + chip(chipTxt, chipCls) + '</div></div>';
  const obNotif = (html) => '<section class="ob-notif"><span class="ob-notif-ico">' + ms('notifications') + '</span>' +
    '<span class="ob-notif-txt"><span class="ob-notif-top"><b>Цветочный бот</b><span>09:00</span></span><p>' + html + '</p></span></section>';

  const OB_STORY = [
    {
      kicker: '1 из 5 · скан',
      title: ['Сфоткай цветок —', 'скажу, как ему живётся'],
      desc: 'Определю вид, проверю листья, грунт и горшок и коротко напишу, что сделать прямо сейчас.',
      stage: '<section class="card"><div class="ob-scan"><span class="ob-scan-pill">' + ms('auto_awesome') + 'Скан · меньше минуты</span>' + OB_LEAF + '<span class="scanning"><i></i></span></div>' +
        '<div class="chips" style="margin-bottom:14px">' + chip('всё ок', 'sage', 'check_circle') + chip('тесный горшок', 'warm', 'potted_plant') + chip('≈20% горшка', 'lime', 'water_drop') + '</div>' +
        '<ul class="facts">' + obFact('water_drop', 'раз в 7 дней, ≈20% объёма горшка') + obFact('light_mode', 'яркий рассеянный свет') + '</ul></section>',
    },
    {
      kicker: '2 из 5 · полив',
      title: ['Помню, кого полить', 'и пишу утром сама'],
      desc: 'Отмечай полив в один тап или всех сразу — в приложении или прямо в чате с ботом.',
      stage: '<section class="card green"><div class="tag">' + ms('water_drop') + 'Полив</div><div class="big">2<span>/3</span></div>' +
        '<div class="segs" style="margin-bottom:14px"><span class="on"></span><span class="on"></span><span></span></div>' +
        '<div class="inner"><div class="rows">' +
        obRow('Монстера', 'раз в 7 дней', 'полито', 'sage', true, true) +
        obRow('Фикус', '≈20% горшка', 'сегодня', 'lime', false, false) +
        '</div></div></section>' + obNotif('<b>Сегодня пить хотят:</b> Фикус — ≈20% горшка'),
    },
    {
      kicker: '3 из 5 · удобрения',
      title: ['Сфоткай удобрение —', 'разложу по цветам'],
      desc: 'Прочитаю упаковку, посчитаю дозу и составлю график подкормки под твои цветы и сезон.',
      stage: '<section class="card"><div class="chips" style="margin-bottom:14px">' + chip('Агрикола Аква', 'lime', 'compost') + chip('у 4 цветов', 'sage') + '</div>' +
        '<ul class="facts">' + obFact('water_drop', 'развести: 5 мл на 1 л воды') + obFact('potted_plant', 'вылить: ≈150 мл на цветок') + obFact('auto_awesome', 'график с учётом сезона и состояния') + '</ul>' +
        '<div class="hint">' + ms('compost') + '<span>Когда придёт пора — появится в «Сегодня»</span></div></section>',
    },
    {
      kicker: '4 из 5 · отпуск',
      title: ['Уезжаешь?', 'поделись с близкими'],
      desc: 'Отправь ссылку тому, кто присмотрит за цветами. Закрыть доступ можно в любой момент.',
      stage: '<div class="gardens"><span>' + ms('potted_plant') + 'Мои цветы</span><span class="on">' + ms('group') + 'Мама</span></div>' +
        '<section class="card"><ul class="facts">' + obFact('local_florist', 'увидит все твои цветы и советы') + obFact('water_drop', 'отметит полив — увидишь у себя') + obFact('notifications', 'будет получать напоминалки') + '</ul>' +
        '<div class="hint warm">' + ms('lock') + '<span>Удалять, менять и сканировать не сможет</span></div></section>',
    },
    {
      kicker: '5 из 5 · старт',
      title: ['Начнём с первого', 'цветка'],
      desc: 'Сфоткай целиком вместе с горшком — или просто пришли фото в чат бота.',
      secondary: 'Сначала осмотреться',
      stage: '<section class="card ob-start"><span class="lens">' + ms('photo_camera') + '</span><b>Сделать фото</b><small>цветок целиком, вместе с горшком</small>' +
        '<div class="chips">' + chip('досъёмка деталей', 'sage', 'add_a_photo') + chip('правка сорта', 'lime', 'edit') + '</div></section>',
    },
  ];
  const OB_GUEST = [
    {
      kicker: '1 из 2 · присмотр',
      title: ['Тебе доверили', 'присмотреть за цветами'],
      desc: 'Здесь видно, кого сегодня полить и сколько воды лить. Отмечай в квадратик или кнопкой «Полила всех».',
      stage: '<div class="gardens"><span>' + ms('potted_plant') + 'Мои цветы</span><span class="on">' + ms('group') + 'Цветы Алины</span></div>' +
        '<section class="card green"><div class="tag">' + ms('water_drop') + 'Полив</div><div class="big">1<span>/2</span></div>' +
        '<div class="segs" style="margin-bottom:14px"><span class="on"></span><span></span></div>' +
        '<div class="inner"><div class="rows">' +
        obRow('Монстера', '≈20% горшка', 'полито', 'sage', true, true) +
        obRow('Фикус', '≈15% горшка', 'сегодня', 'lime', false, false) +
        '</div></div></section>',
    },
    {
      kicker: '2 из 2 · напоминания',
      title: ['Всё синхронизируется', 'с хозяином'],
      desc: 'Утром и вечером напишу, кого пора полить. Когда отметишь — хозяин сразу увидит это у себя.',
      stage: '<section class="card"><ul class="facts">' + obFact('water_drop', 'отметки полива общие с хозяином') + obFact('notifications', 'утром и вечером пришлю напоминалки') + obFact('local_florist', 'показываю норму воды в % от горшка') + '</ul>' +
        '<div class="hint warm">' + ms('lock') + '<span>Удалять, добавлять и сканировать чужие цветы нельзя</span></div></section>',
    },
  ];

  // Оверлей живёт вне #root, чтобы приложение под ним спокойно перерисовывалось.
  const obBox = document.createElement('div');
  obBox.className = 'ob';
  obBox.setAttribute('role', 'dialog');
  document.body.appendChild(obBox);

  function obSegs() {
    return ob.list.map((_, k) => '<span class="' + (k < ob.i ? 'done' : k === ob.i ? 'anim' : '') + '"><i></i></span>').join('');
  }
  function renderOb() {
    if (!ob) { obBox.classList.remove('on'); obBox.innerHTML = ''; return; }
    obBox.classList.add('on');
    const s = ob.list[ob.i];
    obBox.innerHTML = '<div class="ob-tap"><div class="prev"></div><div class="next"></div></div>' +
      '<div class="ob-head"><div class="segs" style="--dur:' + OB_SECS + 'ms">' + obSegs() + '</div>' +
      '<div class="ob-toprow"><p class="label" style="margin:0">' + s.kicker + '</p>' +
      '<button class="circle" data-ob-close aria-label="Закрыть">' + ms('close') + '</button></div></div>' +
      '<div class="ob-main"><div class="ob-stage">' + s.stage + '</div>' +
      '<section class="headline"><h1>' + s.title[0] + '<br><span>' + s.title[1] + '</span></h1></section>' +
      '<p class="ob-desc">' + s.desc + '</p>' +
      (s.secondary ? '<div class="ob-foot"><button class="link-btn" data-ob-close>' + s.secondary + '</button></div>' : '') +
      '</div>';
    scheduleOb();
  }
  function scheduleOb() {
    clearTimeout(obTimer);
    if (!ob || ob.hold) return;
    obTimer = setTimeout(() => obStep(1), OB_SECS);
  }
  function obStep(d) {
    if (!ob) return;
    const n = ob.i + d;
    if (n >= ob.list.length) return finishOb(true);
    if (n < 0) return scheduleOb();
    ob.i = n;
    renderOb();
  }
  function startOb(list, again) {
    ob = { list, i: 0, hold: false, again: !!again, sx: null, swiped: false };
    renderOb();
  }
  // complete — досмотрели до конца; иначе закрыли раньше. Флаг «показывали» ставим в обоих случаях: сторис показывают один раз.
  function finishOb(complete) {
    clearTimeout(obTimer);
    const again = ob && ob.again, owner = ob && ob.list === OB_STORY;
    ob = null;
    renderOb();
    if (!again) markOnboarded();
    if (complete && !again && owner) go('scan');
  }
  function obUnpause() {
    if (!ob || !ob.hold) return;
    ob.hold = false;
    const el = obBox.querySelector('.segs span.anim');
    if (el) el.classList.remove('paused');
    scheduleOb();
  }
  obBox.addEventListener('click', (e) => {
    if (ob && ob.swiped) { ob.swiped = false; return; }
    if (e.target.closest('button')) return finishOb(false);
    const tap = e.target.closest('.ob-tap');
    if (!tap) return;
    const r = tap.getBoundingClientRect();
    obStep(e.clientX - r.left > r.width * 0.32 ? 1 : -1);
  });
  obBox.addEventListener('pointerdown', (e) => {
    if (!ob || e.target.closest('button')) return;
    ob.hold = true;
    ob.sx = e.clientX;
    ob.swiped = false;
    clearTimeout(obTimer);
    const el = obBox.querySelector('.segs span.anim');
    if (el) el.classList.add('paused');
  });
  obBox.addEventListener('pointerup', (e) => {
    if (ob && ob.sx != null && Math.abs(e.clientX - ob.sx) > 40) {
      const dir = e.clientX < ob.sx ? 1 : -1;
      ob.swiped = true;
      ob.sx = null;
      ob.hold = false;
      return obStep(dir);
    }
    if (ob) ob.sx = null;
    obUnpause();
  });
  obBox.addEventListener('pointercancel', obUnpause);
  document.addEventListener('keydown', (e) => {
    if (!ob) return;
    if (e.key === 'ArrowRight') obStep(1);
    else if (e.key === 'ArrowLeft') obStep(-1);
    else if (e.key === 'Escape') finishOb(false);
  });

  function when(p) {
    if (p.wateredToday) return ['полито', 'sage'];
    if (p.dueIn < 0) return [-p.dueIn === 1 ? 'с вчера' : (-p.dueIn) + ' дн. ждёт', 'warm'];
    if (p.dueIn === 0) return ['сегодня', 'lime'];
    if (p.dueIn === 1) return ['завтра', 'gray'];
    return ['через ' + p.dueIn + ' дн.', 'gray'];
  }

  function pic(p, cls) {
    return '<span class="' + cls + (p.photo ? '' : ' empty') + '">' + (p.photo ? '<img src="' + photoUrl(p) + '" alt="" loading="lazy">' : ms('potted_plant')) + '</span>';
  }

  // Сколько воды лить за полив, в % от объёма горшка (из скана).
  const pct = (p) => (p.scan && p.scan.waterPct) || 0;

  function waterRow(p) {
    const w = when(p);
    return '<div class="row' + (p.wateredToday ? ' done' : '') + '">' +
      '<button class="hit" data-water="' + p.id + '">' + check(p.wateredToday) + '</button>' +
      '<button class="hit grow" data-open="' + p.id + '">' + pic(p, 'thumb') +
      '<span class="txt"><b>' + esc(p.name) + '</b><small>' + (pct(p) ? '≈' + pct(p) + '% горшка · ' : '') + ('раз в ' + days(p.every)).replace(/ /g, ' ') + '</small></span>' + chip(w[0], w[1]) + '</button></div>';
  }

  // mix — у всех цветов в плашке одно удобрение и одна доза: они написаны над строками, а в строке только сколько вылить.
  function feedRow(p, mix) {
    const f = p.feed;
    const pour = f.amount ? 'вылить ' + f.amount : '';
    const what = '«' + f.name + '»' + (f.dose ? ', ' + f.dose : '');
    return '<div class="row' + (f.fedToday ? ' done' : '') + '">' +
      '<button class="hit" data-feed-water="' + p.id + '">' + check(f.fedToday) + '</button>' +
      '<button class="hit grow" data-open="' + p.id + '">' + pic(p, 'thumb') +
      '<span class="txt"><b>' + esc(p.name) + '</b><small>' + esc(mix ? pour || f.dose : [pour, what].filter(Boolean).join(' · ')) + '</small></span></button></div>';
  }

  // Подкормка в карточке цветка: чем, как часто, когда следующая.
  function feedCard(p) {
    const f = p.feed;
    const dueToday = p.dueIn <= 0 || p.wateredToday;
    const when = f.every === 0 ? 'сейчас без подкормки' : f.fedToday ? 'подкормили сегодня'
      : f.due ? (dueToday ? 'сегодня, вместе с поливом' : 'со следующим поливом') : 'следующая примерно через ' + days(f.nextIn);
    let h = '<section class="card"><div class="card-head"><div><h3>Подкормка</h3><p>' + when + '</p></div>' +
      ((f.due && dueToday) || f.fedToday ? '<button class="water-btn' + (f.fedToday ? ' on' : '') + '" data-feed-water="' + p.id + '">' + ms('compost') + (f.fedToday ? 'Готово' : 'Подкормила') + '</button>' : '') + '</div>' +
      '<button class="link-row" data-fert="' + f.fert + '">' + ms('compost') + '<span>«' + esc(f.name) + '»</span><b>удобрение</b></button>';
    if (f.dose || f.amount) h += '<ul class="facts feed-facts">' + (f.dose ? fact('water_drop', 'развести: ' + f.dose) : '') + (f.amount ? fact('potted_plant', 'вылить: ' + f.amount) : '') + '</ul>';
    if (f.why) h += '<p class="feed-why">' + esc(f.why) + '</p>';
    if (own()) {
      h += f.every > 0
        ? '<div class="stepper"><span>Раз в</span><button class="circle" data-feed-every="' + Math.max(7, f.every - 7) + '">' + ms('remove') + '</button><b>' + days(f.every) + '</b>' +
          '<button class="circle" data-feed-every="' + Math.min(120, f.every + 7) + '">' + ms('add') + '</button></div>' +
          '<button class="link-btn" data-feed-every="0">Пока не подкармливать</button>'
        : '<button class="hint" data-feed-every="28">' + ms('compost') + 'Снова подкармливать раз в 4 недели</button>';
    }
    return h + (f.last && !f.fedToday ? '<p class="feed-why">последняя подкормка: ' + shortLabel(f.last) + '</p>' : '') + '</section>';
  }

  // ── Удобрение ──
  const MAX_FERT_PHOTOS = 4;
  function viewFert(id) {
    if (id === 'new' || id === 'pending') return viewFertJob(id);
    const f = (state.fertilizers || []).find((x) => x.id === id);
    if (!f) return viewFerts();
    const photos = f.photos && f.photos.length ? f.photos : f.photo ? [f.photo] : [];
    const more = own() && photos.length < MAX_FERT_PHOTOS;
    let h = '<div class="topbar"><button class="circle" data-go="ferts">' + ms('arrow_back') + '</button></div>';
    // Стороны упаковки листаются вбок, как доснятые фото цветка.
    h += photos.length > 1 ? gallery('fert:' + f.id, photos, Math.min(plantSlides['fert:' + f.id] || 0, photos.length - 1)) : '<section class="hero-photo">' + pic(f, 'photo') + '</section>';
    // «для орхидей» под «Агрикола для орхидей» не повторяем.
    h += headline(f.name, f.kind && !f.name.toLowerCase().includes(f.kind.toLowerCase()) ? f.kind : '');
    const facts = (f.dose ? fact('water_drop', 'развести: ' + f.dose) : '') + (f.amount ? fact('potted_plant', 'вылить: ' + f.amount) : '') +
      (f.npk || f.form ? fact('science', [f.npk ? 'NPK ' + f.npk : '', f.form].filter(Boolean).join(', ')) : '') + (f.note ? fact('lightbulb', f.note) : '');
    // Инструкции на фото не видно: доза примерная, просим сфоткать сторону, где она написана.
    const guess = f.guessed ? (more
      ? '<button class="hint warm" data-action="fert-more" data-id="' + f.id + '">' + ms('add_a_photo') + 'Инструкции на фото не видно, доза примерная. Сфоткай сторону, где она написана</button>'
      : '<p class="feed-why">Инструкции на фото не видно, доза примерная.</p>') : '';
    if (facts || guess) h += '<section class="card">' + (facts ? '<ul class="facts">' + facts + '</ul>' : '') + guess + '</section>';
    const plan = (f.plan || []).map((x) => ({ ...x, p: byId(x.plant) })).filter((x) => x.p).sort((a, b) => (b.every > 0) - (a.every > 0));
    if (plan.length) {
      h += '<section class="card"><div class="card-head"><div><h3>График подкормки</h3><p>' + (f.applied ? 'уже в графике' : 'с учётом сезона и того, как дела у цветов') + '</p></div></div><div class="rows">' +
        plan.map((x) => '<button class="row hit grow" data-open="' + x.p.id + '">' + pic(x.p, 'thumb') + '<span class="txt"><b>' + esc(x.p.name) + '</b><small>' +
          esc([x.every ? x.amount : '', x.why || x.dose].filter(Boolean).join(' · ')) + '</small></span>' +
          chip(x.every ? 'раз в ' + x.every + ' дн.' : 'пока не надо', x.every ? 'lime' : 'gray') + '</button>').join('') + '</div></section>';
    } else if (state.plants.length) {
      h += '<section class="card empty-card"><p>График не разложился по цветам. Нажми «Пересчитать график» внизу, это займёт меньше минуты.</p></section>';
    } else {
      h += '<section class="card empty-card"><p>Цветов пока нет: добавь их через скан, и я составлю график.</p></section>';
    }
    if (own() && !f.applied && plan.length) h += '<button class="pill" data-action="fert-apply" data-id="' + f.id + '"><span>Поставить в график</span><i>' + ms('check') + '</i></button>';
    if (own()) {
      if (more && !f.guessed) h += '<button class="link-btn" data-action="fert-more" data-id="' + f.id + '">' + ms('add_a_photo') + 'Доснять другую сторону упаковки</button>';
      if (photos.length) h += '<button class="link-btn" data-action="fert-rescan" data-id="' + f.id + '">' + ms('auto_awesome') + 'Пересчитать график</button>';
      h += '<button class="link-btn" data-action="fert-delete" data-id="' + f.id + '">' + ms('delete') + 'Удалить удобрение</button>';
    }
    return h;
  }

  // ── Удобрения ──
  function viewFerts() {
    const ferts = state.fertilizers || [];
    let h = gardenSwitch() + headline('Удобрения', ferts.length ? ferts.length + ' ' + plural(ferts.length, 'штука', 'штуки', 'штук') : 'пока ни одного');
    if (!ferts.length) {
      return h + (own()
        ? '<button class="card scan-cta" data-action="fert-shoot"><span class="circle">' + ms('compost') + '</span><span class="txt"><b>Сфоткать удобрение</b><small>прочитаю упаковку и составлю график подкормки</small></span>' + ms('chevron_right') + '</button>'
        : '<section class="card empty-card"><p>Удобрений пока нет.</p></section>');
    }
    h += '<div class="tiles">' + ferts.map((f) => {
      const c = !f.applied ? ['не в графике', 'warm', ''] : f.count ? ['у ' + f.count + ' ' + plural(f.count, 'цветка', 'цветов', 'цветов'), 'lime', 'compost'] : ['пока пауза', 'gray', ''];
      return '<button class="tile" data-fert="' + f.id + '">' + pic(f, 'pic') + '<span class="tile-body"><b>' + esc(f.name) + '</b>' + chip(c[0], c[1], c[2]) + '</span></button>';
    }).join('') +
      (own() ? '<button class="tile add" data-action="fert-shoot"><span class="pic">' + ms('add_a_photo') + '</span><span class="tile-body"><b>Добавить</b><small>сфоткать упаковку</small></span></button>' : '') + '</div>';
    return h;
  }

  function viewFertJob(id) {
    const j = fertJob;
    if (!j) return id === 'pending' ? '<div class="loading small"><span class="spinner"></span></div>' : viewScan();
    let h = '<div class="topbar"><button class="circle" data-action="fert-cancel">' + ms('close') + '</button></div>' +
      '<section class="hero-photo">' + (j.preview ? '<span class="photo"><img src="' + j.preview + '" alt=""></span>' : '<span class="photo empty">' + ms('compost') + '</span>') +
      (j.status === 'loading' ? '<span class="scanning"><i></i></span>' : '') + '</section>';
    if (j.status === 'error') return h + headline('Не получилось', j.error) + '<button class="pill" data-action="fert-shoot"><span>Сфоткать ещё раз</span><i>' + ms('photo_camera') + '</i></button>';
    return h + headline(j.back ? 'Перечитываю упаковку…' : 'Читаю упаковку…', 'и составляю график под твои цветы, обычно меньше минуты') +
      '<p class="wait-line"><b id="elapsed">' + clock(j.started) + '</b><span>' + esc(j.stage || 'Смотрю, что это за удобрение…') + '</span></p>';
  }

  // Переключатель «Мои цветы / цветы, которые мне доверили». Виден, только если кто-то поделился.
  function gardenSwitch() {
    if (!state.gardens || state.gardens.length < 2) return '';
    return '<div class="gardens">' + state.gardens.map((g) => '<button data-garden="' + g.id + '" class="' + (g.id === state.garden ? 'on' : '') + '">' +
      ms(g.id === state.gardens[0].id ? 'potted_plant' : 'group') + esc(g.name) + '</button>').join('') + '</div>';
  }
  const gardenName = () => { const g = state.gardens && state.gardens.find((x) => x.id === state.garden); return g ? g.name : ''; };

  function headline(dark, gray, label) {
    return '<section class="headline">' + (label ? '<p class="label">' + label + '</p>' : '') +
      '<h1>' + esc(dark) + (gray ? '<br><span>' + esc(gray) + '</span>' : '') + '</h1></section>';
  }

  // withPct — показать и сколько воды лить (на экране скана; в карточке цветка это есть в «Поливе»).
  function scanFacts(s, withPct) {
    return '<ul class="facts">' +
      fact('eco', s.statusText || STATUS[s.status][0]) +
      (s.why ? fact('search', s.why) : '') +
      (s.pot !== 'unknown' ? fact('potted_plant', s.potText || POT[s.pot][0]) : '') +
      fact('water_drop', 'раз в ' + days(s.every) + (withPct && s.waterPct ? ', ≈' + s.waterPct + '% горшка' : '') + (s.waterText ? ', ' + lower(s.waterText) : '')) +
      (s.light ? fact('light_mode', s.light) : '') +
      (s.manual ? fact('edit', 'сорт указан вручную') : '') +
      (s.identified ? fact('biotech', (s.identified.disputed ? s.identified.source + ' думает иначе: ' : 'вид по ' + s.identified.source + ': ') + s.identified.latin + ', ' + Math.round(s.identified.score * 100) + '%') : '') + '</ul>';
  }

  function scanChips(s) {
    return '<div class="chips">' + chip(STATUS[s.status][0], STATUS[s.status][1], STATUS[s.status][2]) +
      (POT[s.pot] ? chip(POT[s.pot][0], POT[s.pot][1], 'potted_plant') : '') + '</div>';
  }

  // Галерея из нескольких фото: листаются вбок, точки под ней показывают, какое открыто.
  // key — чья галерея: 'scan' или id цветка; slide — какое фото открыто.
  function gallery(key, urls, slide) {
    return '<section class="gallery"><div class="slides" data-gallery="' + esc(key) + '" data-slide="' + slide + '">' +
      urls.map((u) => '<div class="slide"><span class="photo"><img src="' + esc(u) + '" alt=""></span></div>').join('') + '</div>' +
      '<div class="dots">' + urls.map((_, i) => '<button data-slide-to="' + i + '" data-gallery="' + esc(key) + '" class="' + (i === slide ? 'on' : '') + '" aria-label="Фото ' + (i + 1) + '"></button>').join('') + '</div></section>';
  }

  // Разбор одного доснятого фото: что на нём, что это значит, что делать. remove — атрибуты кнопки «Убрать это фото».
  function detailCard(d, k, total, remove) {
    d = d || {};
    let h = (d.seen || d.means)
      ? '<section class="card"><div class="card-head"><div><h3>На этом фото</h3><p>фото ' + (k + 1) + ' из ' + total + '</p></div></div><ul class="facts">' +
        (d.seen ? fact('eco', d.seen) : '') + (d.means ? fact('lightbulb', d.means) : '') + '</ul></section>'
      : '<section class="card empty-card"><p>Про это фото отдельно сказать нечего, оно учтено в общем выводе на первом фото.</p></section>';
    if (d.todo && d.todo.length) {
      h += '<section class="card todo"><div class="card-head"><div><h3>Что с этим делать</h3></div></div><ul class="facts">' +
        d.todo.map((t) => fact('arrow_right_alt', t)).join('') + '</ul></section>';
    }
    if (remove) h += '<button class="link-btn" ' + remove + '>' + ms('delete') + 'Убрать это фото</button>';
    return h;
  }

  // Сорт вручную: ссылка под названием, по нажатию — поля. where — 'scan' или id цветка.
  function varietyBlock(where, s) {
    if (editVariety !== where) {
      return '<button class="edit-name" data-action="variety-open" data-where="' + esc(where) + '">' + ms('edit') + (s.manual ? 'Изменить сорт' : 'Не тот сорт? Исправить') + '</button>';
    }
    const inPlant = where !== 'scan';
    return '<section class="card"><div class="card-head"><div><h3>Какой это сорт</h3><p>' +
      (inPlant ? 'сканер больше не будет его менять' : 'пересчитаю советы под этот сорт') + '</p></div>' +
      '<button class="circle" data-action="variety-cancel" aria-label="Закрыть">' + ms('close') + '</button></div>' +
      '<label class="field"><span>Название</span><input data-draft="name" value="' + esc(draft.name) + '" placeholder="например, Аглаонема Мария" maxlength="60" autocomplete="off"></label>' +
      '<label class="field"><span>Латынью, если знаешь</span><input data-draft="latin" value="' + esc(draft.latin) + '" placeholder="например, Aglaonema \'Maria\'" maxlength="80" autocomplete="off" autocapitalize="off"></label>' +
      (inPlant
        ? '<button class="pill" data-action="variety-save" data-recheck="1"><span>Сохранить и обновить советы</span><i>' + ms('auto_awesome') + '</i></button>' +
          '<button class="link-btn" data-action="variety-save">Только сохранить название</button>'
        : '<button class="pill" data-action="variety-recheck"><span>Пересчитать советы</span><i>' + ms('auto_awesome') + '</i></button>') +
      '</section>';
  }

  // ── Готово ── После сохранения скана и удаления цветка.
  function viewDone() {
    if (!done) return viewToday();
    const p = done.plant && byId(done.plant);
    let h = '<section class="done-screen"><span class="done-pic' + (done.photo ? '' : ' empty') + '">' +
      (done.photo ? '<img src="' + esc(done.photo) + '" alt="">' : ms(done.icon || 'potted_plant')) +
      '<span class="done-badge">' + ms('check') + '</span></span>' +
      '<h1>' + esc(done.title) + (done.sub ? '<br><span>' + esc(done.sub) + '</span>' : '') + '</h1>' +
      (done.text ? '<p>' + esc(done.text) + '</p>' : '') + '</section>';
    if (p) {
      h += '<button class="pill" data-open="' + p.id + '"><span>Открыть карточку</span><i>' + ms('arrow_forward') + '</i></button>' +
        '<button class="link-btn" data-go="scan">' + ms('photo_camera') + 'Проверить ещё один цветок</button>';
    } else {
      const next = done.next || ['plants', 'К моим цветам'];
      h += '<button class="pill" data-go="' + next[0] + '"><span>' + esc(next[1]) + '</span><i>' + ms('arrow_forward') + '</i></button>';
    }
    return h;
  }

  function todoCard(s) {
    if (!s.todo.length) return '';
    return '<section class="card todo"><div class="card-head"><div><h3>Сделать</h3></div></div><ul class="facts">' +
      s.todo.map((t) => fact('arrow_right_alt', t)).join('') + '</ul></section>';
  }

  // ── Сегодня ──
  function viewToday() {
    // Кого сегодня поливать. Тех, кому пора и подкормка, — отдельно, в «Полив с удобрением».
    const dueAll = state.plants.filter((p) => p.dueIn <= 0 || p.wateredToday);
    const withFeed = (p) => p.feed && (p.feed.due || p.feed.fedToday);
    const feedDue = dueAll.filter(withFeed);
    const due = dueAll.filter((p) => !withFeed(p));
    const feedLeft = feedDue.filter((p) => !p.feed.fedToday).length;
    const plainLeft = due.filter((p) => !p.wateredToday).length;
    const left = plainLeft + feedLeft;
    const care = state.plants.filter((p) => p.scan && (p.scan.status !== 'ok' || p.scan.pot === 'small'));
    const next = state.plants.filter((p) => p.dueIn > 0 && !p.wateredToday).sort((a, b) => a.dueIn - b.dueIn)[0];
    const d = new Date(state.today + 'T00:00:00Z');

    let h = gardenSwitch() + headline(
      left ? 'Полить ' + left + ' ' + plural(left, 'цветок', 'цветка', 'цветков') : 'Все напоены',
      care.length ? 'и ' + care.length + ' ' + plural(care.length, 'просит', 'просят', 'просят') + ' внимания' : 'остальные в порядке',
      DAYS[d.getUTCDay()] + ', ' + dateLabel(state.today) + (own() ? '' : ' · цветы: ' + esc(gardenName())));

    // Плашка полива. Маленький ярлык «Полив», дальше крупно главное: сколько осталось или сколько полито,
    // а потом уже какой цветок. Сама плашка не выше, чем нужно для этих строк.
    const tag = '<span class="tag">' + ms('water_drop') + 'Полив</span>';
    if (due.length) {
      const watered = due.length - left;
      h += '<section class="card green water"><div class="tag-row">' + tag + '<small>' + (plainLeft ? 'тыкай в квадратик, когда польёшь' : 'на сегодня всё') + '</small></div>' +
        '<div class="big">' + (due.length - plainLeft) + '<span>/' + due.length + '</span></div><div class="segs">' +
        due.map((p) => '<span class="' + (p.wateredToday ? 'on' : '') + '"></span>').join('') + '</div>' +
        '<div class="inner">' + due.map(waterRow).join('') + '</div>' +
        (plainLeft > 1 ? '<button class="pill light" data-action="water-all" data-mode="plain"><span>Полила всех</span><i>' + ms('done_all') + '</i></button>' : '') + '</section>';
    } else if (feedDue.length) {
      // Сегодня только полив с удобрением: плашка ниже.
    } else if (next) {
      const same = state.plants.filter((p) => p.dueIn === next.dueIn && !p.wateredToday);
      h += '<section class="card green water"><button class="next-water" data-open="' + next.id + '"><span class="txt">' + tag +
        '<span class="line">дальше ' + esc(next.name) + (same.length > 1 ? ' и\u00a0ещё\u00a0' + (same.length - 1) : '') + ', ' + (next.dueIn === 1 ? 'завтра' : ('через ' + days(next.dueIn)).replace(/ /g, '\u00a0')) + '</span></span>' +
        pic(next, 'thumb') + '</button></section>';
    } else {
      h += '<section class="card green water"><div class="tag-row">' + tag + '<small>никого поливать не надо</small></div></section>';
    }

    if (feedDue.length) {
      // Одно удобрение и одна доза у всех: пишем их один раз, а в строках — сколько вылить на каждый цветок.
      const mix = new Set(feedDue.map((p) => p.feed.fert + '|' + p.feed.dose)).size === 1 ? feedDue[0].feed : null;
      // Устроена как плашка полива: счётчик, полоска по цветам, строки на белой подложке.
      h += '<section class="card green water feed"><div class="tag-row"><span class="tag">' + ms('compost') + 'Полив с удобрением</span><small>' +
        (feedLeft ? 'разведи удобрение в воде для полива' : 'на сегодня всё') + '</small></div>' +
        '<div class="big">' + (feedDue.length - feedLeft) + '<span>/' + feedDue.length + '</span></div><div class="segs">' +
        feedDue.map((p) => '<span class="' + (p.feed.fedToday ? 'on' : '') + '"></span>').join('') + '</div>' +
        (mix ? '<p class="feed-mix"><b>«' + esc(mix.name) + '»</b>' + (mix.dose ? ' · ' + esc(mix.dose) : '') + '</p>' : '') +
        '<div class="inner">' + feedDue.map((p) => feedRow(p, !!mix)).join('') + '</div>' +
        (feedLeft > 1 ? '<button class="pill light" data-action="water-all" data-mode="feed"><span>Полила всех с удобрением</span><i>' + ms('done_all') + '</i></button>' : '') + '</section>';
    }

    if (care.length) {
      h += '<section class="card"><div class="card-head"><div><h3>Просят внимания</h3><p>по последнему скану</p></div></div><div class="rows">' +
        care.map((p) => {
          const s = STATUS[p.scan.status];
          return '<button class="row hit grow" data-open="' + p.id + '">' + pic(p, 'thumb') + '<span class="txt"><b>' + esc(p.name) + '</b><small>' +
            esc(p.scan.todo[0] || p.scan.statusText) + '</small></span>' +
            (p.scan.status !== 'ok' ? chip(s[0], s[1]) : chip(POT.small[0], POT.small[1])) + '</button>';
        }).join('') + '</div></section>';
    }

    if (own()) h += '<button class="card scan-cta" data-go="scan"><span class="circle">' + ms('photo_camera') + '</span><span class="txt"><b>Проверить цветок</b><small>сфоткай, скажу, всё ли ок</small></span>' + ms('chevron_right') + '</button>';
    return h;
  }

  // ── Цветы ──
  function viewPlants() {
    // Цветы приходят в порядке добавления, от первых к последним.
    const sorted = plantSort === 'abc' ? state.plants.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru', { sensitivity: 'base', numeric: true }))
      : plantSort === 'old' ? state.plants.slice() : state.plants.slice().reverse();
    const head = headline(own() ? 'Мои цветы' : 'Цветы: ' + gardenName(), state.plants.length + ' ' + plural(state.plants.length, 'штука', 'штуки', 'штук'));
    // Сортировка — значок справа от заголовка, по нажатию выпадающий список.
    let h = gardenSwitch() + (state.plants.length < 2 ? head : '<div class="head-row">' + head + '<div class="sort-wrap">' +
      '<button class="circle sort-btn' + (sortOpen ? ' on' : '') + '" data-action="sort-open" aria-label="Сортировка" aria-expanded="' + sortOpen + '">' + ms('sort') + '</button>' +
      (sortOpen ? '<div class="menu" role="menu">' + SORTS.map((x) => '<button role="menuitemradio" aria-checked="' + (x[0] === plantSort) + '" data-sort="' + x[0] + '" class="' + (x[0] === plantSort ? 'on' : '') + '"><span>' + x[1] + '</span>' + (x[0] === plantSort ? ms('check') : '') + '</button>').join('') + '</div>' : '') +
      '</div></div>');
    h += '<div class="tiles">' + sorted.map((p) => {
      const w = when(p);
      const s = p.scan ? STATUS[p.scan.status] : null;
      return '<button class="tile" data-open="' + p.id + '">' + pic(p, 'pic') +
        (s && s[2] && p.scan.status !== 'ok' ? '<span class="flag ' + s[1] + '">' + ms(s[2]) + '</span>' : '') +
        '<span class="tile-body"><b>' + esc(p.name) + '</b>' + chip(w[0], w[1], 'water_drop') + '</span></button>';
    }).join('') +
      (own() ? '<button class="tile add" data-go="scan"><span class="pic">' + ms('add_a_photo') + '</span><span class="tile-body"><b>Добавить</b><small>через скан</small></span></button>' : '') + '</div>';
    if (own()) {
      h += '<button class="card scan-cta" data-action="share-open"><span class="circle">' + ms('group_add') + '</span><span class="txt"><b>Поделиться цветами</b><small>с тем, кто присмотрит, пока тебя нет</small></span>' + ms('chevron_right') + '</button>' +
        '<button class="card scan-cta" data-action="howto"><span class="circle">' + ms('auto_awesome') + '</span><span class="txt"><b>Как пользоваться</b><small>коротко о возможностях приложения</small></span>' + ms('chevron_right') + '</button>';
    }
    return h;
  }

  // ── Карточка цветка ──
  function viewPlant(id) {
    const p = byId(id);
    if (!p) return viewPlants();
    const s = p.scan;
    const w = when(p);
    let h = '<div class="topbar"><button class="circle" data-action="plant-back">' + ms('arrow_back') + '</button></div>';
    // Доснятые фото листаются вбок. Под каждым его разбор, под первым — вся карточка.
    const det = s && s.details && p.photo ? s.details : [];
    if (det.length) {
      const k = Math.min(plantSlides[p.id] || 0, det.length);
      h += gallery(p.id, [p.photo, ...det.map((d) => d.photo)], k);
      h += headline(p.name, s.latin || '');
      if (k > 0) return h + detailCard(det[k - 1], k, det.length + 1, own() ? 'data-unshot="' + p.id + '" data-i="' + (k - 1) + '"' : '');
    } else {
      h += '<section class="hero-photo">' + pic(p, 'photo') + '</section>';
      h += headline(p.name, s && s.latin ? s.latin : '');
    }
    if (s && own()) h += varietyBlock(p.id, s);
    if (s) h += scanChips(s);

    h += '<section class="card"><div class="card-head"><div><h3>Полив</h3><p>' +
      (p.wateredToday ? 'полито сегодня, следующий через ' + days(p.every) : p.last ? 'следующий ' + w[0] : 'ещё не отмечали') + '</p></div>' +
      '<button class="water-btn' + (p.wateredToday ? ' on' : '') + '" data-water="' + p.id + '">' + ms('water_drop') + (p.wateredToday ? 'Полито' : 'Полила') + '</button></div>' +
      (p.last ? '<button class="link-row" data-pickday="' + p.id + '">' + ms('event') + '<span>последний полив: ' + shortLabel(p.last) + '</span><b>' + (pickDay === p.id ? 'скрыть' : 'другой день') + '</b></button>' : '') +
      (!p.last || pickDay === p.id ? dayPicker(p) : '') +
      (pct(p) ? '<ul class="facts feed-facts">' + fact('water_drop', '≈' + pct(p) + '% объёма горшка за полив') + '</ul>' + (s.waterPctWhy ? '<p class="feed-why">' + esc(s.waterPctWhy) + '</p>' : '') : '') +
      (own()
        ? '<div class="stepper"><span>Раз в</span><button class="circle" data-every="' + (p.every - 1) + '">' + ms('remove') + '</button><b>' + days(p.every) + '</b>' +
          '<button class="circle" data-every="' + (p.every + 1) + '">' + ms('add') + '</button></div>' +
          (s && s.every !== p.every ? '<button class="hint" data-every="' + s.every + '">' + ms('auto_awesome') + 'Скан советует раз в ' + days(s.every) + ', поставить?</button>' : '')
        : '<div class="stepper"><span>Раз в</span><b>' + days(p.every) + '</b></div>') +
      '</section>';

    if (p.feed) h += feedCard(p);

    if (s) {
      h += '<section class="card"><div class="card-head"><div><h3>Как дела</h3><p>скан от ' + dateLabel(s.date) + '</p></div></div>' + scanFacts(s) + '</section>';
      h += todoCard(s);
    } else {
      h += '<section class="card empty-card"><p>Этот цветок ещё не сканировали. Сфоткай его, и тут появится, всё ли с ним ок.</p></section>';
    }

    if (own()) {
      if (s) {
        h += '<button class="pill" data-detail="' + p.id + '"><span>Добавить фото детали<small>пятно, лист снизу, грунт: обновлю советы</small></span><i>' + ms('add_a_photo') + '</i></button>' +
          '<button class="link-btn" data-rescan="' + p.id + '">' + ms('photo_camera') + 'Пересканировать целиком</button>';
      } else {
        h += '<button class="pill" data-rescan="' + p.id + '"><span>Сканировать</span><i>' + ms('photo_camera') + '</i></button>';
      }
      h += '<button class="link-btn" data-delete="' + p.id + '">' + ms('delete') + 'Удалить из коллекции</button>';
    }
    return h;
  }

  // Когда был последний полив: сегодня, вчера, ещё пять дней или любой день в календаре.
  function dayPicker(p) {
    let chips = '';
    for (let i = 0; i < 7; i++) {
      const day = addDays(state.today, -i);
      chips += '<button class="toggle' + (p.last === day ? ' on' : '') + '" data-lastday="' + day + '" data-plant="' + p.id + '">' +
        (i === 0 ? 'сегодня' : i === 1 ? 'вчера' : shortLabel(day)) + '</button>';
    }
    chips += '<span class="toggle date">' + ms('calendar_month') + 'раньше<input type="date" data-plant="' + p.id + '" max="' + state.today + '" min="' + addDays(state.today, -365) + '"></span>';
    return '<div class="ask">' + (p.last ? '' : '<p><b>Когда был последний полив?</b> От этого дня посчитаю следующий.</p>') + '<div class="pick">' + chips + '</div></div>';
  }

  // ── Скан ──
  function viewScan() {
    if (!scan) {
      return headline('Проверить цветок', 'сфоткай целиком, вместе с горшком') +
        '<button class="card camera" data-action="shoot"><span class="lens">' + ms('photo_camera') + '</span><b>Сделать фото</b><small>или выбрать из галереи</small></button>' +
        '<button class="card scan-cta" data-action="fert-shoot"><span class="circle">' + ms('compost') + '</span><span class="txt"><b>Удобрение</b><small>сфоткай упаковку, составлю график подкормки</small></span>' + ms('chevron_right') + '</button>';
    }
    let h = '<div class="topbar"><button class="circle" data-action="scan-reset">' + ms('close') + '</button></div>';
    // Пока идёт скан, сверху фото, которое только что сняли. Когда готово и фото несколько, они листаются вбок,
    // и открыто последнее: под ним разбор именно этого фото.
    const shots = scan.status === 'done' && scan.shots && scan.shots.length > 1 ? scan.shots.slice() : null;
    const slide = shots ? Math.min(scan.slide || 0, shots.length - 1) : 0;
    if (shots) {
      if (scan.lastPreview) shots[shots.length - 1] = scan.lastPreview;
      h += gallery('scan', shots, slide);
    } else {
      h += '<section class="hero-photo"><span class="photo"><img src="' + scan.preview + '" alt=""></span>' +
        (scan.status === 'loading' ? '<span class="scanning"><i></i></span>' : '') + '</section>';
    }
    if (scan.status === 'loading' && scan.recheck) {
      return h + headline('Пересчитываю советы', 'под сорт «' + scan.recheck + '», обычно меньше минуты') +
        '<p class="wait-line"><b id="elapsed">' + clock(scan.started) + '</b><span>' + esc(scan.stage || 'Смотрю на фото с учётом сорта…') + '</span></p>';
    }
    if (scan.status === 'loading') {
      return h + headline('Смотрю…', scan.detail ? 'деталь вместе с фото цветка, обычно меньше минуты' : scanMore ? 'вместе с прошлыми фото, обычно меньше минуты' : 'обычно меньше минуты') +
        '<p class="wait-line"><b id="elapsed">' + clock(scan.started) + '</b><span>' + esc(scan.stage || 'Определяю вид, разглядываю листья, грунт и горшок…') + '</span></p>';
    }
    if (scan.status === 'error') {
      return h + headline('Не получилось', scan.error) + '<button class="pill" data-action="shoot"><span>Сфоткать ещё раз</span><i>' + ms('photo_camera') + '</i></button>';
    }
    const s = scan.result;
    // На фото не растение: сохранять нечего, просто предлагаем сфоткать цветок.
    if (s.notPlant && s.fertilizer) {
      return h + headline(s.statusText || 'Это удобрение', 'разберу его и составлю график подкормки') +
        '<button class="pill" data-action="fert-from-scan"><span>Разобрать удобрение</span><i>' + ms('compost') + '</i></button>' +
        '<button class="link-btn" data-action="shoot">' + ms('photo_camera') + 'Нет, сфоткать цветок</button>';
    }
    if (s.notPlant) {
      return h + headline(s.statusText || 'Тут не видно растения', 'сфоткай цветок целиком, вместе с горшком') +
        '<button class="pill" data-action="shoot"><span>Сфоткать цветок</span><i>' + ms('photo_camera') + '</i></button>';
    }
    if (slide > 0) {
      h += headline(s.name, s.latin) + detailCard((s.details || [])[slide - 1], slide, shots.length, 'data-action="drop-shot" data-i="' + slide + '"');
    } else {
      h += headline(s.name, s.latin) + varietyBlock('scan', s) + scanChips(s);
      if (s.confidence === 'low' && !s.manual) h += '<p class="note">Не до конца уверена, что это он. Можно сфоткать поближе.</p>';
      h += '<section class="card">' + scanFacts(s, true) + '</section>' + todoCard(s);
    }
    if (slide === 0 && s.needPhotos && s.needPhotos.length) {
      h += '<section class="card"><div class="card-head"><div><h3>Чтобы ответить точнее</h3><p>' +
        (scan.photos > 1 ? 'учла ' + scan.photos + ' фото, ' : '') + 'сфоткай ещё</p></div></div><ul class="facts">' +
        s.needPhotos.map((t) => fact('add_a_photo', t)).join('') + '</ul>' +
        '<button class="pill" data-action="shoot-more"><span>Доснять</span><i>' + ms('photo_camera') + '</i></button></section>';
    }
    if (scan.recheck) {
      if (!scan.fromPlant) h += '<button class="link-btn" data-action="scan-undo">' + ms('undo') + 'Вернуть как было до сорта</button>';
    } else if (scan.photos > 1) {
      h += '<button class="link-btn" data-action="scan-undo">' + ms('undo') + (scan.detail && scan.photos === 2 ? 'Вернуть как было в карточке' : 'Вернуть прошлый результат, без последнего фото') + '</button>';
    }
    // Куда сохранить. Новый цветок всегда можно выбрать, а обновить карточку, на которую скан не похож, только после вопроса.
    const target = scan.target && byId(scan.target);
    const saveNew = '<button class="pill" data-save="new"><span>Это новый цветок</span><i>' + ms('add') + '</i></button>';
    if (target && sameKind(target, s) === false) {
      h += '<p class="note">Похоже, это не «' + esc(target.name) + '»: в карточке ' + esc(target.scan.latin) + ', а на фото ' + esc(s.latin || s.name) + '.</p>' + saveNew +
        '<button class="link-btn" data-save="' + target.id + '" data-sure="1">Всё равно обновить «' + esc(target.name) + '»</button>';
    } else if (target) {
      h += '<button class="pill" data-save="' + target.id + '"><span>Обновить «' + esc(target.name) + '»</span><i>' + ms('check') + '</i></button>' +
        (scan.detail ? '' : '<button class="link-btn" data-save="new">' + ms('add') + 'Нет, это другой цветок, сохранить как новый</button>');
    } else {
      h += '<section class="card"><div class="card-head"><div><h3>Сохранить</h3><p>фото и скан попадут в карточку цветка</p></div></div>' + saveNew +
        (state.plants.length ? '<p class="sub">Или это кто-то из твоих? Обновлю его фото и скан:</p><div class="pick">' +
          state.plants.map((p) => '<button class="toggle' + (sameKind(p, s) ? ' on' : '') + '" data-save="' + p.id + '">' + esc(p.name) + '</button>').join('') + '</div>' : '') +
        '</section>';
    }
    return h;
  }

  // ── Поделиться цветами ──
  function viewShare() {
    let h = '<div class="topbar"><button class="circle" data-go="plants">' + ms('arrow_back') + '</button></div>';
    h += headline('Поделиться цветами', 'с тем, кто присмотрит за ними');
    const ready = share && share.status === 'done';
    h += '<section class="card"><ul class="facts">' +
      fact('local_florist', 'Увидит все твои цветы и что с ними') +
      fact('water_drop', 'Сможет отмечать полив, ты увидишь это у себя') +
      fact('notifications', 'Будет получать напоминалки о поливе') +
      fact('lock', 'Удалять, добавлять и сканировать твои цветы не сможет') + '</ul>' +
      '<button class="pill" data-action="share-send"' + (ready ? '' : ' disabled') + '><span>Отправить приглашение</span><i>' + ms('send') + '</i></button>' +
      (ready ? '<button class="link-btn" data-action="share-copy">' + ms('content_copy') + 'Скопировать ссылку</button>' : '') + '</section>';
    if (!share || share.status === 'loading') h += '<div class="loading small"><span class="spinner"></span></div>';
    else if (share.status === 'error') h += '<p class="note">' + esc(share.error) + '</p>';
    else {
      if (share.guests.length) {
        h += '<section class="card"><div class="card-head"><div><h3>Есть доступ</h3><p>видят цветы и отмечают полив</p></div></div><div class="rows">' +
          share.guests.map((g) => '<div class="row"><span class="txt"><b>' + esc(g.name) + '</b></span><button class="toggle" data-unshare="' + g.id + '">Закрыть доступ</button></div>').join('') +
          '</div></section>';
      }
      h += '<button class="link-btn" data-action="share-reset">' + ms('link_off') + 'Сделать новую ссылку, старая перестанет работать</button>';
    }
    const others = (state.gardens || []).slice(1);
    if (others.length) {
      h += '<section class="card"><div class="card-head"><div><h3>Тебе доверили</h3><p>цветы других людей</p></div></div><div class="rows">' +
        others.map((g) => '<div class="row"><span class="txt"><b>' + esc(g.name) + '</b></span><button class="toggle" data-leave="' + g.id + '">Отказаться</button></div>').join('') +
        '</div></section>';
    }
    return h;
  }

  function render(error) {
    if (!state) {
      root.innerHTML = '<div class="loading">' + (error ? esc(error) : '<span class="spinner"></span>') + '</div>';
      return;
    }
    // Карточка цветка подсвечивает вкладку, из которой её открыли.
    const at = route.startsWith('plant/') ? backRoute() : route;
    const tab = at === 'ferts' || at.startsWith('fert/') ? 'ferts' : at === 'done' ? (done && done.tab) || 'plants' : at === 'share' ? 'plants' : at;
    let view;
    if (route.startsWith('plant/')) view = viewPlant(route.slice(6));
    else if (route === 'plants') view = viewPlants();
    else if (route === 'ferts') view = viewFerts();
    else if (route === 'scan') view = viewScan();
    else if (route === 'share') view = viewShare();
    else if (route === 'done') view = viewDone();
    else if (route.startsWith('fert/')) view = viewFert(route.slice(5));
    else view = viewToday();
    patch(root, '<nav class="tabs">' + TABS.filter((t) => own() || t[0] !== 'scan').map((t) => '<button data-go="' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '">' +
      (t[0] === 'scan' ? ms('photo_camera') : '') + t[1] + '</button>').join('') +
      '<button class="theme-btn" data-action="theme" aria-label="' + (isDark() ? 'Светлая тема' : 'Тёмная тема') + '">' + ms(isDark() ? 'light_mode' : 'dark_mode') + '</button>' +
      '</nav><main>' + view + '</main>');
    syncGalleries();
  }

  // Галерея прокручена на открытое фото. Если человек листает сам, ловим, на каком фото он остановился.
  function syncGalleries() {
    root.querySelectorAll('.slides').forEach((g) => {
      const k = Number(g.dataset.slide) || 0;
      if (g.clientWidth && Math.round(g.scrollLeft / g.clientWidth) !== k) g.scrollLeft = k * g.clientWidth;
    });
  }
  function showSlide(key, k, scrollTo) {
    if (key === 'scan') { if (!scan) return; scan.slide = k; } else plantSlides[key] = k;
    render();
    if (scrollTo) window.scrollTo(0, 0);
  }
  let slideTimer = null;
  root.addEventListener('scroll', (e) => {
    const g = e.target;
    if (!g.classList || !g.classList.contains('slides')) return;
    clearTimeout(slideTimer);
    slideTimer = setTimeout(() => {
      const k = Math.round(g.scrollLeft / (g.clientWidth || 1));
      if (k !== Number(g.dataset.slide)) showSlide(g.dataset.gallery, k);
    }, 120);
  }, true);

  // Экран не перерисовывается целиком: новая разметка сравнивается с той, что уже на экране,
  // и меняются только отличающиеся кусочки (галочка, надпись на кнопке, строчка). Фото и прокрутка остаются на месте.
  function patch(el, html) {
    const next = document.createElement('div');
    next.innerHTML = html;
    morphChildren(el, next);
  }
  function morphChildren(from, to) {
    const a = Array.from(from.childNodes), b = Array.from(to.childNodes);
    for (let i = 0; i < b.length; i++) {
      if (i < a.length) morph(a[i], b[i]);
      else from.appendChild(b[i]);
    }
    for (let i = b.length; i < a.length; i++) a[i].remove();
  }
  function morph(from, to) {
    if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName ||
      (from.nodeType === 1 && from.getAttribute('src') !== to.getAttribute('src'))) {
      from.replaceWith(to); // другой элемент или другое фото: проще заменить
      return;
    }
    if (from.nodeType !== 1) {
      if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
      return;
    }
    for (const at of Array.from(from.attributes)) if (!to.hasAttribute(at.name)) from.removeAttribute(at.name);
    for (const at of Array.from(to.attributes)) if (from.getAttribute(at.name) !== at.value) from.setAttribute(at.name, at.value);
    if (from.nodeName === 'INPUT' && from.value !== to.value) from.value = to.value;
    morphChildren(from, to);
  }

  function backRoute() {
    return plantBack && byId(route.slice(6)) ? plantBack.route : 'plants';
  }

  function go(r) {
    // Скан всегда про свои цветы: из чужих сначала возвращаемся к своим.
    if ((r === 'scan' || r === 'share') && !own()) return switchGarden(null, r);
    if (r !== route) editVariety = null;
    route = r;
    history.replaceState(null, '', '#' + r);
    render(); window.scrollTo(0, 0);
  }

  // Ошибка запроса. Если доступ к чужим цветам закрыли, возвращаемся к своим.
  function oops(e) {
    alert(e.message);
    if (e.gone) switchGarden(null, 'today');
  }

  // Действие с ожиданием ответа: нажатая кнопка бледнеет, пока сервер не ответит.
  async function act(fn, btn) {
    if (busy) return;
    busy = true;
    if (btn) btn.classList.add('wait');
    try { setState(await fn()); render(); return true; } catch (e) { if (btn) btn.classList.remove('wait'); oops(e); return false; } finally { busy = false; }
  }

  // Полив отмечаем на экране сразу, а сервер догоняет. Нажатия идут в очередь, экран обновляется по последнему ответу.
  let waterQueue = Promise.resolve(), waterPending = 0;
  // feed — полив с удобрением: отмечаются и полив, и подкормка, повторное нажатие снимает обе отметки.
  function water(id, feed) {
    const p = byId(id);
    if (!p) return;
    haptic();
    if (feed && p.feed) {
      const fed = p.feed.fedToday;
      p.feed.fedToday = !fed; p.feed.due = fed;
      p.wateredToday = !fed;
    } else {
      p.wateredToday = !p.wateredToday;
    }
    if (p.wateredToday) { p.last = state.today; p.dueIn = p.every; } else p.dueIn = 0;
    render();
    waterPending++;
    const g = garden;
    waterQueue = waterQueue
      .then(() => api('/api/water', { plant: id, feed: !!feed }))
      .then((s) => { if (--waterPending === 0 && g === garden) { setState(s); render(); } },
        (e) => { waterPending--; oops(e); reload(); });
  }

  function reload() {
    return api('/api/state').then((s) => { state = s; render(); }).catch((e) => (e.gone ? switchGarden(null, 'today') : render(e.message)));
  }

  // Переключиться на свои цветы (id = null) или на те, что доверили.
  function switchGarden(id, next) {
    const mine = state && state.gardens ? state.gardens[0].id : null;
    garden = id === mine ? null : id;
    pickDay = null;
    state = null; render();
    return api('/api/state').then((s) => {
      state = s;
      go(next || (route.startsWith('plant/') || route === 'share' ? 'plants' : route.startsWith('fert/') ? 'ferts' : route));
    }).catch((e) => { if (garden) { garden = null; reload(); } else render(e.message); });
  }

  async function loadShare(path, body) {
    share = { ...(share || {}), status: share && share.link ? 'done' : 'loading' };
    if (route === 'share') render();
    try { share = { status: 'done', ...(await api(path, body || {})) }; } catch (e) { share = { status: 'error', error: e.message }; }
    if (route === 'share') render();
  }

  function setLast(plant, day, btn) {
    if (!day) return;
    haptic();
    pickDay = null;
    act(() => api('/api/water/last', { plant, day }), btn).then((ok) => {
      if (ok) success('Последний полив: ' + (day === state.today ? 'сегодня' : day === addDays(state.today, -1) ? 'вчера' : shortLabel(day)));
    });
  }

  // Фото: ужимаем до 1024px по длинной стороне прямо на телефоне.
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        c.toBlob((b) => (b ? resolve({ blob: b, preview: c.toDataURL('image/jpeg', 0.7) }) : reject(new Error('Не получилось прочитать фото'))), 'image/jpeg', 0.85);
      };
      img.onerror = () => reject(new Error('Не получилось прочитать фото'));
      img.src = URL.createObjectURL(file);
    });
  }

  const camera = document.createElement('input');
  camera.type = 'file'; camera.accept = 'image/*'; camera.hidden = true;
  document.body.appendChild(camera);
  let scanTarget = null;
  let scanMore = false;     // досылаем фото к текущему скану
  let scanDetail = false;   // фото детали к цветку из коллекции

  // Скан идёт минуту-полторы, а телефон может оборвать такой долгий запрос. Поэтому фото только отправляем,
  // а потом каждые 2 секунды спрашиваем сервер, готово ли.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const scanStage = (stage) => { if (scan && scan.status === 'loading' && scan.stage !== stage) { scan.stage = stage; if (route === 'scan') render(); } };
  async function waitForScan(job, isCurrent, onStage = scanStage) {
    let misses = 0;
    for (let i = 0; i < 150; i++) {
      await sleep(2000);
      if (!isCurrent()) return null;
      let r;
      try { r = await api('/api/scan/status?job=' + encodeURIComponent(job)); misses = 0; } catch (e) {
        if (e.message && !/грузится|Load failed|fetch/i.test(e.message)) throw e;
        if (++misses >= 5) throw e; // связь пропала надолго
        continue;
      }
      if (r.status === 'done') return r;
      if (r.status === 'error') throw new Error(r.error);
      if (r.stage) onStage(r.stage);
    }
    throw new Error('Скан слишком долго думает, попробуй ещё раз');
  }

  // Скан или пересчёт идёт в фоне: start() отправляет запрос и возвращает номер задачи, init — что показать, пока ждём.
  // Если не вышло и есть прошлый результат, возвращаем его. onFail может взять ошибку на себя (вернуть true).
  let scanSeq = 0;
  async function runScan(start, init, onFail) {
    const seq = ++scanSeq;
    const isCurrent = () => seq === scanSeq;
    scan = { status: 'loading', started: Date.now(), ...init };
    go('scan');
    try {
      const { job } = await start();
      const res = await waitForScan(job, isCurrent);
      if (!res || !isCurrent()) return;
      const n = res.photos || 1;
      // После пересчёта открыт общий вывод, после нового фото — разбор этого фото.
      scan = { ...scan, status: 'done', result: res.scan, photos: n, shots: res.shots || [], slide: init.recheck ? 0 : n - 1, prev: null };
      if (init.recheck) success();
    } catch (e) {
      if (!isCurrent()) return;
      if (onFail && onFail(e)) return;
      if (scan && scan.prev) {
        scan = { ...scan.prev, status: 'done' };
        if (route === 'scan') render();
        return alert((init.recheck ? 'Не получилось пересчитать: ' : 'Не получилось доснять: ') + e.message + ' Оставила прошлый результат.');
      }
      scan = { ...(scan || {}), status: 'error', error: e.message };
    }
    if (route === 'scan') render();
  }

  // Скан удобрения: удобрение сохраняется сразу, потом открываем его экран с графиком.
  // back — id удобрения, которое пересчитываем (с доснятой стороной или без): если не выйдет, оно остаётся как было.
  async function runFert(start, preview, back) {
    const seq = ++scanSeq;
    const isCurrent = () => seq === scanSeq;
    fertJob = { status: 'loading', preview, started: Date.now(), back: back || null };
    go('fert/new');
    try {
      const { job } = await start();
      const r = await waitForScan(job, isCurrent, (stage) => { if (fertJob && fertJob.stage !== stage) { fertJob.stage = stage; if (route === 'fert/new') render(); } });
      if (!r || !isCurrent()) return;
      setState(await api('/api/state'));
      fertJob = null;
      plantSlides['fert:' + r.fert.id] = 0;
      success(back ? 'График обновила' : undefined);
      go('fert/' + r.fert.id);
    } catch (e) {
      if (!isCurrent()) return;
      if (back) {
        fertJob = null;
        go('fert/' + back);
        return alert('Не получилось: ' + e.message + ' Удобрение осталось как было.');
      }
      fertJob = { ...(fertJob || {}), status: 'error', error: e.message };
      if (route === 'fert/new') render();
    }
  }

  let scanFert = false;     // следующее фото — упаковка удобрения
  let fertMore = null;      // …и это другая сторона уже сохранённого удобрения (его id)
  camera.addEventListener('change', async () => {
    const file = camera.files[0];
    camera.value = '';
    if (!file) return;
    let img;
    try { img = await shrink(file); } catch (e) { return alert(e.message); }
    if (scanFert) {
      const id = fertMore;
      scanFert = false; fertMore = null;
      return runFert(() => api('/api/fert/scan' + (id ? '?fert=' + encodeURIComponent(id) : ''), img.blob, true), img.preview, id);
    }
    // Сверху всегда фото, которое только что сняли. Прошлый результат помним: если досъёмка не удастся, вернём его.
    const keep = scanMore && scan && scan.result ? scan : null;
    const plant = scanDetail && byId(scanTarget);
    const detail = !!plant || !!(keep && keep.detail);
    const path = '/api/scan' + (scanMore ? '?more=1' : plant ? '?plant=' + encodeURIComponent(plant.id) : '');
    editVariety = null;
    runScan(() => api(path, img.blob, true), { preview: img.preview, lastPreview: img.preview, prev: keep, target: scanTarget, detail });
  });

  function shoot(target, more, detail) {
    scanFert = false; fertMore = null;
    scanTarget = target || null;
    scanMore = !!more;
    scanDetail = !!detail && !more;
    camera.click();
  }

  root.addEventListener('click', async (e) => {
    // Нажали мимо списка сортировки — закрываем его.
    if (sortOpen && !e.target.closest('.sort-wrap')) { sortOpen = false; return render(); }
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.go) return go(d.go);
    if (d.open) {
      delete plantSlides[d.open];
      // Запоминаем, откуда открыли: «Сегодня», «Цветы», удобрение. С экранов «Готово» и «Скан» назад ведём в «Цветы».
      if (!route.startsWith('plant/')) plantBack = route === 'today' || route === 'plants' || route === 'ferts' || route.startsWith('fert/') ? { route, y: window.scrollY } : null;
      return go('plant/' + d.open);
    }
    if (d.action === 'plant-back') {
      const r = backRoute(), y = plantBack && plantBack.route === r ? plantBack.y : 0;
      plantBack = null;
      go(r);
      return window.scrollTo(0, y);
    }
    if (d.slideTo) return showSlide(d.gallery, Number(d.slideTo), true);
    if (d.unshot) {
      if (!confirm('Убрать это фото и его разбор?')) return;
      haptic();
      const k = Number(d.i);
      if (!(await act(() => api('/api/plant/detail/delete', { plant: d.unshot, i: k }), b))) return;
      plantSlides[d.unshot] = k + 1; // открываем следующее фото, а если убрали последнее, то предыдущее
      success('Фото убрала');
      return render();
    }
    if (d.garden) return switchGarden(Number(d.garden));
    if (d.action === 'sort-open') { sortOpen = !sortOpen; haptic(); return render(); }
    if (d.sort) {
      plantSort = SORTS.some((x) => x[0] === d.sort) ? d.sort : 'new';
      sortOpen = false;
      try { localStorage.setItem('plantSort', plantSort); } catch (e) {}
      haptic();
      return render();
    }
    if (d.water) return water(d.water);
    if (d.feedWater) return water(d.feedWater, true);
    if (d.fert) return go('fert/' + d.fert);
    if (d.feedEvery !== undefined) {
      const p = byId(route.slice(6));
      const every = Number(d.feedEvery);
      if (!p || every < 0 || every > 120) return;
      haptic();
      if (await act(() => api('/api/plant/feed', { plant: p.id, every }), b)) success(every ? 'Подкормка раз в ' + days(every) : 'Пока без подкормки');
      return;
    }
    if (d.pickday) { pickDay = pickDay === d.pickday ? null : d.pickday; return render(); }
    if (d.lastday) return setLast(d.plant, d.lastday, b);
    if (d.every) {
      const p = byId(route.slice(6));
      const every = Number(d.every);
      if (!p || every < 1 || every > 60) return;
      haptic();
      if (await act(() => api('/api/plant/update', { plant: p.id, every }), b)) success('Полив раз в ' + days(every));
      return;
    }
    if (d.rescan) return shoot(d.rescan);
    if (d.detail) return shoot(d.detail, false, true);
    if (d.delete) {
      const p = byId(d.delete);
      if (!confirm('Удалить «' + p.name + '»?')) return;
      if (!(await act(() => api('/api/plant/delete', { plant: p.id }), b))) return;
      done = { title: 'Убрала из коллекции', sub: p.name, icon: 'potted_plant' };
      success();
      return go('done');
    }
    if (d.save) {
      const p = d.save !== 'new' && byId(d.save);
      if (p && !d.sure && sameKind(p, scan && scan.result) === false &&
        !confirm('На фото, похоже, другой цветок: ' + scan.result.name + '. Всё равно обновить «' + p.name + '»?')) return;
      haptic();
      let r = null;
      if (!(await act(async () => (r = await api('/api/scan/save', { target: d.save })), b)) || !r.saved) return;
      const p2 = byId(r.saved);
      done = {
        title: r.isNew ? 'Добавила в цветы' : 'Обновила карточку', sub: p2 ? p2.name : '', photo: p2 && p2.photo, plant: r.saved,
        text: r.isNew ? 'Полив раз в ' + days(p2 ? p2.every : 7) + '. В карточке отметь, когда поливала последний раз, и я начну напоминать.' : 'Новые фото и советы уже в карточке.',
      };
      scan = null; editVariety = null;
      success();
      return go('done');
    }
    if (d.unshare) {
      const g = share.guests.find((x) => String(x.id) === d.unshare);
      if (!confirm('Закрыть доступ для ' + (g ? g.name : 'гостя') + '?')) return;
      await loadShare('/api/share/remove', { guest: Number(d.unshare) });
      if (share && share.status === 'done') success('Доступ закрыт');
      return;
    }
    if (d.leave) {
      const g = state.gardens.find((x) => String(x.id) === d.leave);
      if (!confirm('Больше не присматривать за цветами: ' + (g ? g.name : '') + '?')) return;
      try { await api('/api/share/leave', { owner: Number(d.leave) }); } catch (err) { return alert(err.message); }
      success('Эти цветы больше не в твоём списке');
      return switchGarden(null, 'share');
    }
    if (d.action === 'share-open') { share = null; go('share'); return loadShare('/api/share'); }
    if (d.action === 'howto') return startOb(OB_STORY, true);
    if (d.action === 'share-send' && share && share.link) {
      const text = 'Присмотришь за моими цветами? По ссылке бот покажет, кого и когда поливать 🌿';
      const url = 'https://t.me/share/url?url=' + encodeURIComponent(share.link) + '&text=' + encodeURIComponent(text);
      if (tg && tg.openTelegramLink) tg.openTelegramLink(url); else window.open(url, '_blank');
      return;
    }
    if (d.action === 'share-copy' && share && share.link) {
      const link = share.link;
      return navigator.clipboard.writeText(link).then(() => success('Ссылка скопирована'), () => prompt('Скопируй ссылку', link));
    }
    if (d.action === 'share-reset') {
      if (!confirm('Сделать новую ссылку? По старой больше никто не сможет зайти. У тех, кто уже зашёл, доступ останется.')) return;
      return loadShare('/api/share/reset');
    }
    if (d.action === 'shoot') return shoot(scan && scan.target, false, scan && scan.detail && !scan.result);
    if (d.action === 'shoot-more') return shoot(scan && scan.target, true);
    if (d.action === 'scan-undo') {
      haptic();
      b.classList.add('wait');
      try {
        const r = await api('/api/scan/undo', {});
        scan = { ...scan, status: 'done', result: r.scan, photos: r.photos || 1, shots: r.shots || [], slide: 0, lastPreview: null, recheck: null, fromPlant: false };
        editVariety = null;
        render(); window.scrollTo(0, 0);
        success('Вернула прошлый результат');
      } catch (err) { b.classList.remove('wait'); alert(err.message); }
      return;
    }
    if (d.action === 'drop-shot') {
      if (!confirm('Убрать это фото и его разбор? Общий вывод останется.')) return;
      haptic();
      b.classList.add('wait');
      try {
        const r = await api('/api/scan/drop', { i: Number(d.i) });
        scan = { ...scan, result: r.scan, photos: r.photos, shots: r.shots || [], slide: Math.min(Number(d.i), r.photos - 1), lastPreview: null };
        render();
        success('Фото убрала');
      } catch (err) { b.classList.remove('wait'); alert(err.message); }
      return;
    }
    if (d.action === 'scan-reset') { scan = null; scanSeq++; return go('scan'); }
    if (d.action === 'theme') { haptic(); setTheme(isDark() ? 'light' : 'dark'); return render(); }
    if (d.action === 'water-all') {
      haptic();
      if (await act(() => api('/api/water-all', { mode: d.mode || 'plain' }), b)) success(d.mode === 'feed' ? 'Отметила полив с удобрением' : 'Отметила полив у всех');
      return;
    }

    // Удобрения.
    if (d.action === 'fert-shoot') { scanFert = true; fertMore = null; return camera.click(); }
    if (d.action === 'fert-more') { scanFert = true; fertMore = d.id; return camera.click(); }
    if (d.action === 'fert-rescan') {
      const f = state.fertilizers.find((x) => x.id === d.id);
      return f && runFert(() => api('/api/fert/rescan', { fert: f.id }), f.photo, f.id);
    }
    if (d.action === 'fert-cancel') { const back = fertJob && fertJob.back; fertJob = null; scanSeq++; return go(back ? 'fert/' + back : 'ferts'); }
    if (d.action === 'fert-from-scan') { const preview = scan && scan.preview; scan = null; return runFert(() => api('/api/fert/scan?from=pending', {}), preview); }
    if (d.action === 'fert-apply') {
      const f = state.fertilizers.find((x) => x.id === d.id);
      if (!f || !(await act(() => api('/api/fert/apply', { fert: f.id }), b))) return;
      const n = (f.plan || []).filter((x) => x.every > 0 && byId(x.plant)).length;
      done = {
        title: 'Поставила в график', sub: f.name, photo: f.photo, icon: 'compost', next: ['today', 'Открыть «Сегодня»'], tab: 'ferts',
        text: n ? 'Подкормка у ' + n + ' ' + plural(n, 'цветка', 'цветов', 'цветов') + '. Когда будет пора, они появятся на «Сегодня» в плашке «Полив с удобрением».'
          : 'Сейчас никого подкармливать не надо. Напомню, когда будет пора.',
      };
      success();
      return go('done');
    }
    if (d.action === 'fert-delete') {
      const f = state.fertilizers.find((x) => x.id === d.id);
      if (!f || !confirm('Удалить «' + f.name + '»? Подкормка этим удобрением пропадёт из графика.')) return;
      if (!(await act(() => api('/api/fert/delete', { fert: f.id }), b))) return;
      success('Удобрение удалила');
      return go('ferts');
    }

    // Сорт вручную.
    if (d.action === 'variety-open') {
      const p = d.where !== 'scan' && byId(d.where);
      const s = p ? p.scan : scan && scan.result;
      if (!s) return;
      editVariety = d.where;
      // Латынь не подставляем: если модель ошиблась с видом, старая латынь тоже неверная.
      draft = { name: p ? p.name : s.name || '', latin: s.manual ? s.latin || '' : '' };
      render();
      const input = root.querySelector('input[data-draft="name"]');
      if (input) { input.focus(); input.select(); }
      return;
    }
    if (d.action === 'variety-cancel') { editVariety = null; return render(); }
    if (d.action === 'variety-save' || d.action === 'variety-recheck') {
      const name = draft.name.trim(), latin = draft.latin.trim();
      if (!name) return alert('Напиши название сорта');
      haptic();
      if (d.action === 'variety-recheck') {
        // Незавершённый скан: пересчитываем его, прошлый результат помним на случай ошибки.
        const keep = scan;
        editVariety = null;
        return runScan(() => api('/api/scan/recheck', { name, latin }), {
          preview: (keep.shots && keep.shots[0]) || keep.preview, prev: keep, target: keep.target, detail: keep.detail, recheck: name,
        });
      }
      const p = byId(editVariety);
      if (!p) return;
      const recheck = !!d.recheck;
      if (!(await act(() => api('/api/plant/variety', { plant: p.id, name, latin, quiet: recheck }), b))) return;
      editVariety = null;
      if (!recheck) { render(); return success('Записала сорт'); }
      return runScan(() => api('/api/scan/recheck', { plant: p.id }), {
        preview: p.photo, target: p.id, detail: !!(p.scan && p.scan.details && p.scan.details.length), recheck: name, fromPlant: true,
      }, (e) => {
        scan = null;
        go('plant/' + p.id);
        alert('Сорт записала, а советы пересчитать не получилось: ' + e.message);
        return true;
      });
    }
  });

  root.addEventListener('input', (e) => {
    const k = e.target.dataset && e.target.dataset.draft;
    if (k) draft[k] = e.target.value;
  });

  // Выбор дня в календаре («раньше»).
  root.addEventListener('change', (e) => {
    const input = e.target;
    if (input.matches('input[type=date][data-plant]')) setLast(input.dataset.plant, input.value);
  });

  // Секундомер, пока идёт скан.
  setInterval(() => {
    const el = document.getElementById('elapsed');
    const t0 = scan && scan.status === 'loading' ? scan.started : fertJob && fertJob.status === 'loading' ? fertJob.started : null;
    if (el && t0) el.textContent = clock(t0);
  }, 1000);

  render();
  reload().then(() => {
    if (route === 'fert/pending' && state) runFert(() => api('/api/fert/scan?from=pending', {}), null);
    else if (!onboarded && state && (route === 'today' || route === 'plants')) startOb(own() ? OB_STORY : OB_GUEST, false);
  });
}

app();
