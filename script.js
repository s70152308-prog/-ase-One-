
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('ru-RU') + ' с.';
const ymd = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => ymd(new Date());
const dlabel = d => new Date(d + 'T00:00').toLocaleDateString('ru-RU', {day: 'numeric', month: 'long', year: 'numeric'});
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const num = id => +$('#' + id).value || 0;

let DB, S = [], I = [], view = 'dash', curSup = null, sTab = 'items', period = 7, calSel = null, F = null, VW = {a: [], i: 0};
let calM = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
const charts = {};

/* ---------- Авторизация Supabase ---------- */

function showAuth() {
  $('#auth-screen').classList.remove('hidden');
  $('header.top').classList.add('hidden');
  $('main').classList.add('hidden');
}

function showApp(user) {
  $('#auth-screen').classList.add('hidden');
  $('header.top').classList.remove('hidden');
  $('main').classList.remove('hidden');
  $('#account').classList.remove('hidden');
  $('#user-email').textContent = user.email || '';
}

async function login() {
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const message = $('#auth-message');

  if (!email || !password) {
    message.textContent = 'Введите email и пароль';
    return;
  }

  try {
    const { error } = await window.sb.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      message.textContent = error.message;
      return;
    }

    location.reload();
  } catch (e) {
    message.textContent = 'Ошибка подключения: ' + e.message;
  }
}

async function register() {
  $('#auth-message').textContent =
    'Аккаунты уже созданы. Используйте кнопку «Войти».';
}

async function logout() {
  try {
    const { error } = await window.sb.auth.signOut();

    if (error) {
      toast('Ошибка выхода: ' + error.message, 'err');
      return;
    }

    location.reload();
  } catch (e) {
    toast('Ошибка выхода: ' + e.message, 'err');
  }
}

/* ---------- IndexedDB ---------- */
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('caseone', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('items', {keyPath: 'id'}); r.result.createObjectStore('meta', {keyPath: 'key'}); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return new Promise((res, rej) => {
    const t = DB.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out && out.result);
    t.onerror = t.onabort = () => rej(t.error || new Error('Ошибка базы данных'));
  });
}
async function safe(fn) {
  try { return await fn(); }
  catch (e) { toast('Ошибка сохранения: ' + (e.message || e), 'err'); throw e; }
}
const saveItem = it => safe(() => tx('items', 'readwrite', s => s.put(it)));
const removeItem = id => safe(() => tx('items', 'readwrite', s => s.delete(id)));
const saveSup = () => safe(() => tx('meta', 'readwrite', s => s.put({key: 'suppliers', value: S})));

/* ---------- Расчёты ---------- */
function calc(i) {
  const q = +i.qty || 0, total = q * (+i.price || 0);
  const extra = (+i.delivW || 0) + (+i.ads || 0) + (+i.other || 0);
  const batch = total + extra;
  const unit = q ? batch / q + (+i.delivClient || 0) : 0;
  const pu = (+i.sell || 0) - unit, sold = +i.sold || 0;
  return {q, total, extra, batch, unit, pu, cost: unit * q, pot: pu * q, real: pu * sold, rev: (+i.sell || 0) * q, stock: q - sold};
}

/* ---------- Интерфейс ---------- */
function toast(m, t = '') {
  const e = document.createElement('div');
  e.className = 'toast ' + t; e.textContent = m;
  $('#toasts').appendChild(e);
  setTimeout(() => e.remove(), 3200);
}
function modal(h) { $('#modal').innerHTML = `<div class="box">${h}</div>`; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; F = null; }
function layer(h) { $('#layer').innerHTML = h; $('#layer').classList.remove('hidden'); }
function closeLayer() { $('#layer').classList.add('hidden'); $('#layer').innerHTML = ''; }
function confirmBox(msg) {
  return new Promise(res => {
    window._c = v => { closeLayer(); res(v); };
    layer(`<div class="box sm"><p>${esc(msg)}</p><div class="row"><button class="ghost" onclick="_c(false)">Отмена</button><button class="danger" onclick="_c(true)">Да, удалить</button></div></div>`);
  });
}
function viewer(a, i = 0) { VW = {a, i}; drawV(); }
function drawV() {
  if (!VW.a.length) return closeLayer();
  layer(`<div class="viewer"><button class="x" onclick="closeLayer()">✕</button>${VW.a.length > 1 ? '<button class="nav l" onclick="vnav(-1)">‹</button><button class="nav r" onclick="vnav(1)">›</button>' : ''}<img src="${VW.a[VW.i]}" onclick="this.classList.toggle('zoom')" alt=""></div>`);
}
function vnav(d) { VW.i = (VW.i + d + VW.a.length) % VW.a.length; drawV(); }
function viewPhotos(id) { const i = I.find(x => x.id === id); if (i && i.photos && i.photos.length) viewer(i.photos, 0); }

function go(v) { view = v; render(); window.scrollTo(0, 0); }
function render() {
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('hidden', e.id !== 'v-' + view));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === (view === 'sup' ? 'sups' : view)));
  ({dash: rDash, sups: rSups, sup: rSup, all: rAll, hist: rHist, cal: rCal, stats: rStats, backup: () => {}})[view]();
}
const sName = id => (S.find(s => s.id === id) || {}).name || '—';
const byDate = (a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0);
const empty = () => '<div class="empty">📭 Пока нет записей</div>';
const stat = (ic, l, v) => `<div class="stat"><div class="ic">${ic}</div><div class="v">${v}</div><div class="l">${l}</div></div>`;

/* ---------- Карточка товара ---------- */
function card(i) {
  const c = calc(i);
  return `<article class="item"><div class="ph" onclick="viewPhotos('${i.id}')">${i.photos && i.photos[0] ? `<img src="${i.photos[0]}" alt=""><span class="cnt">${i.photos.length > 1 ? '📷 ' + i.photos.length : '🔍'}</span>` : '<div class="noph">📱</div>'}</div>
  <div class="bd"><h4>${esc(i.name)}</h4><p class="muted">${esc(i.model)} · ${esc(i.color)}</p><p class="muted">${esc(sName(i.supplierId))} · ${dlabel(i.date)}</p>
  <dl><dt>Количество</dt><dd>${c.q} шт.</dd><dt>Закупка / шт.</dt><dd>${money(i.price)}</dd><dt>Себестоимость партии</dt><dd>${money(c.cost)}</dd><dt>Себестоимость / шт.</dt><dd>${money(c.unit)}</dd><dt>Цена продажи</dt><dd>${money(i.sell)}</dd><dt>Прибыль / шт.</dt><dd class="${c.pu >= 0 ? 'pos' : 'neg'}">${money(c.pu)}</dd><dt>Потенц. прибыль</dt><dd class="${c.pot >= 0 ? 'pos' : 'neg'}">${money(c.pot)}</dd><dt>Реальная прибыль</dt><dd>${money(c.real)}</dd></dl>
  <div class="sold"><button onclick="sell('${i.id}',-1)">−</button><span>Продано ${i.sold || 0} из ${c.q} · остаток <b>${c.stock}</b></span><button onclick="sell('${i.id}',1)">＋</button></div>
  <div class="acts"><button onclick="editItem('${i.id}')">✏️ Изменить</button><button class="danger" onclick="delItem('${i.id}')">🗑 Удалить</button></div></div></article>`;
}
const gridHtml = l => l.length ? `<div class="grid big">${l.sort(byDate).map(card).join('')}</div>` : empty();
async function sell(id, d) {
  const i = I.find(x => x.id === id), n = Math.max(0, Math.min(+i.qty, (+i.sold || 0) + d));
  if (n === (+i.sold || 0)) return;
  i.sold = n; await saveItem(i); render();
}
function editItem(id) { itemForm(id, null); }
async function delItem(id) {
  const i = I.find(x => x.id === id);
  if (!i || !(await confirmBox(`Удалить товар «${i.name}»? Это действие нельзя отменить.`))) return;
  await removeItem(id); I = I.filter(x => x.id !== id); toast('Товар удалён'); render();
}

/* ---------- Форма товара ---------- */
function compress(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onerror = () => rej(new Error('Не удалось прочитать файл'));
    r.onload = () => {
      const im = new Image();
      im.onerror = () => rej(new Error('Файл не является изображением'));
      im.onload = () => {
        const k = Math.min(1, 1200 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      im.src = r.result;
    };
    r.readAsDataURL(file);
  });
}
function itemForm(id, supId) {
  const e = id ? I.find(x => x.id === id) : null;
  F = {id: e ? e.id : null, photos: e ? [...(e.photos || [])] : []};
  const v = k => e ? esc(e[k]) : '';
  const n = (idn, label, k, def = '') => `<label>${label}<input type="number" min="0" step="any" id="${idn}" value="${e ? (e[k] ?? '') : def}" oninput="calcForm()"></label>`;
  const sel = e ? e.supplierId : supId;
  modal(`<h3>${e ? 'Редактировать товар' : 'Добавить товар'}</h3>
  <form onsubmit="return saveForm(event)">
  <div class="fg">
    <label>Поставщик<select id="f_sup">${S.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <label>Название товара<input id="f_name" required value="${v('name')}"></label>
    <label>Модель телефона<input id="f_model" placeholder="iPhone 15 Pro Max" value="${v('model')}"></label>
    <label>Цвет чехла<input id="f_color" value="${v('color')}"></label>
    <label>Дата закупки<input type="date" id="f_date" required value="${e ? e.date : today()}"></label>
    ${n('f_qty', 'Количество, шт.', 'qty')}
    ${n('f_price', 'Цена закупки за 1 шт.', 'price')}
    <label>Общая стоимость закупки<input id="f_total" readonly></label>
    ${n('f_dw', 'Доставка от оптовика', 'delivW')}
    ${n('f_dc', 'Доставка до клиента (за 1 шт.)', 'delivClient', 20)}
    ${n('f_ads', 'Реклама (таргет)', 'ads')}
    ${n('f_oth', 'Другие расходы', 'other')}
    ${n('f_sell', 'Цена продажи за 1 шт.', 'sell')}
    ${n('f_sold', 'Продано, шт.', 'sold')}
  </div>
  <div class="prev" id="prev"></div>
  <div><label class="btn ghost">📷 Добавить фото<input type="file" id="f_ph" accept="image/*" multiple hidden onchange="addPh(this)"></label><div id="thumbs"></div></div>
  <div class="row"><button type="button" class="ghost" onclick="closeModal()">Отмена</button><button class="primary">💾 Сохранить</button></div>
  </form>`);
  drawThumbs(); calcForm();
}
function formObj() {
  return {qty: num('f_qty'), price: num('f_price'), delivW: num('f_dw'), delivClient: num('f_dc'), ads: num('f_ads'), other: num('f_oth'), sell: num('f_sell'), sold: num('f_sold')};
}
function calcForm() {
  const c = calc(formObj());
  $('#f_total').value = money(c.total);
  $('#prev').innerHTML = `<span>Себестоимость партии (с доставкой клиенту)</span><b>${money(c.cost)}</b><span>Себестоимость 1 шт.</span><b>${money(c.unit)}</b><span>Прибыль с 1 шт.</span><b class="${c.pu >= 0 ? 'pos' : 'neg'}">${money(c.pu)}</b><span>Потенциальная прибыль</span><b class="${c.pot >= 0 ? 'pos' : 'neg'}">${money(c.pot)}</b>`;
}
function drawThumbs() {
  $('#thumbs').innerHTML = F.photos.map((p, k) => `<div class="th"><img src="${p}" onclick="viewer(F.photos,${k})" alt=""><button type="button" class="r" title="Заменить" onclick="replPh(${k})">⟳</button><button type="button" class="d" title="Удалить" onclick="rmPh(${k})">✕</button></div>`).join('');
}
async function addPh(inp) {
  try { for (const f of inp.files) F.photos.push(await compress(f)); drawThumbs(); }
  catch (e) { toast(e.message, 'err'); }
  inp.value = '';
}
function replPh(k) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => { if (!inp.files[0]) return; try { F.photos[k] = await compress(inp.files[0]); drawThumbs(); } catch (e) { toast(e.message, 'err'); } };
  inp.click();
}
function rmPh(k) { F.photos.splice(k, 1); drawThumbs(); }
async function saveForm(ev) {
  ev.preventDefault();
  const o = formObj();
  if (o.qty <= 0) { toast('Укажите количество больше нуля', 'err'); return false; }
  const old = I.find(x => x.id === F.id) || {};
  const it = {...old, ...o, id: F.id || uid(), created: old.created || Date.now(), supplierId: +$('#f_sup').value, name: $('#f_name').value.trim(), model: $('#f_model').value.trim(), color: $('#f_color').value.trim(), date: $('#f_date').value, sold: Math.min(o.sold, o.qty), photos: F.photos};
  await saveItem(it);
  const k = I.findIndex(x => x.id === it.id);
  if (k >= 0) I[k] = it; else I.push(it);
  closeModal(); toast('✅ Товар сохранён'); render();
  return false;
}

/* ---------- Разделы ---------- */
function rDash() {
  const s = f => I.reduce((a, i) => a + f(i), 0);
  $('#v-dash').innerHTML = `<h2>Панель управления</h2><div class="grid">
  ${stat('📦', 'Всего закуплено товаров', s(i => +i.qty || 0) + ' шт.')}
  ${stat('🧾', 'Общая сумма закупок', money(s(i => calc(i).total)))}
  ${stat('🚚', 'Дополнительные расходы', money(s(i => calc(i).extra + (+i.delivClient || 0) * i.qty)))}
  ${stat('⚖️', 'Общая себестоимость', money(s(i => calc(i).cost)))}
  ${stat('💵', 'Потенциальная выручка', money(s(i => calc(i).rev)))}
  ${stat('📈', 'Потенциальная прибыль', money(s(i => calc(i).pot)))}
  ${stat('🏪', 'Поставщиков', S.length)}
  ${stat('🏷️', 'Товаров (позиций)', I.length)}</div>
  <h2 style="margin-top:28px">Последние закупки</h2>${gridHtml(I.slice().sort(byDate).slice(0, 4))}`;
}
function rSups() {
  $('#v-sups').innerHTML = `<h2>Поставщики</h2><div class="grid">${S.map(s => {
    const l = I.filter(i => i.supplierId === s.id);
    return `<div class="sup" onclick="openSup(${s.id})"><h3>🏪 ${esc(s.name)}</h3><p class="muted">Товаров: ${l.length}</p><p class="muted">Закуплено: ${l.reduce((a, i) => a + +i.qty, 0)} шт.</p><p class="muted">На сумму: ${money(l.reduce((a, i) => a + calc(i).total, 0))}</p><p class="muted">Остаток: ${l.reduce((a, i) => a + calc(i).stock, 0)} шт.</p></div>`;
  }).join('')}</div>`;
}
function openSup(id) { curSup = id; sTab = 'items'; go('sup'); }
function rSup() {
  const s = S.find(x => x.id === curSup), l = I.filter(i => i.supplierId === curSup);
  $('#v-sup').innerHTML = `<div class="bar"><button class="ghost" onclick="go('sups')">← Назад</button><input class="nameinp" value="${esc(s.name)}" onchange="renameSup(this.value)" title="Нажмите, чтобы изменить название"><button class="primary" onclick="itemForm(null,${s.id})">＋ Добавить товар</button></div>
  <div class="tabs"><button class="${sTab === 'items' ? 'on' : ''}" onclick="sTab='items';rSup()">📦 Все товары (${l.length})</button><button class="${sTab === 'hist' ? 'on' : ''}" onclick="sTab='hist';rSup()">🕘 История закупок</button></div>
  ${sTab === 'items' ? gridHtml(l) : histHtml(l)}`;
}
async function renameSup(v) {
  const s = S.find(x => x.id === curSup);
  s.name = v.trim() || s.name; await saveSup(); toast('Название сохранено'); rSup();
}
function resetF() { ['q', 'fd1', 'fd2'].forEach(k => $('#' + k).value = ''); $('#fs').value = ''; rAll(); }
function rAll() {
  const fs = $('#fs'), cur = fs.value;
  fs.innerHTML = '<option value="">Все поставщики</option>' + S.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  fs.value = cur;
  const q = $('#q').value.trim().toLowerCase(), d1 = $('#fd1').value, d2 = $('#fd2').value;
  const l = I.filter(i => (!cur || i.supplierId === +cur) && (!d1 || i.date >= d1) && (!d2 || i.date <= d2) &&
    (!q || [i.name, i.model, i.color, sName(i.supplierId)].join(' ').toLowerCase().includes(q)));
  $('#allList').innerHTML = gridHtml(l);
}
function histHtml(list, open) {
  if (!list.length) return empty();
  const g = {};
  list.forEach(i => (g[i.date] = g[i.date] || []).push(i));
  return Object.keys(g).sort().reverse().map((d, k) => {
    const L = g[d], bs = {};
    L.forEach(i => (bs[i.supplierId] = bs[i.supplierId] || []).push(i));
    const inner = Object.keys(bs).map(sid => `<h5>${esc(sName(+sid))}</h5><ul>${bs[sid].map(i => `<li><span>${esc(i.name)} ${esc(i.model)} — <b>${i.qty} шт.</b> × ${money(i.price)} = ${money(calc(i).total)}</span><span><button class="lnk" onclick="editItem('${i.id}')">✏️</button><button class="lnk" onclick="delItem('${i.id}')">🗑</button></span></li>`).join('')}</ul>`).join('');
    return `<details class="day" ${open || k === 0 ? 'open' : ''}><summary><b>${d === today() ? 'Сегодня — ' : ''}${dlabel(d)}</b><span>${L.reduce((a, i) => a + +i.qty, 0)} шт. · ${money(L.reduce((a, i) => a + calc(i).total, 0))}</span></summary>${inner}</details>`;
  }).join('');
}
function rHist() { $('#v-hist').innerHTML = '<h2>История закупок</h2>' + histHtml(I); }
function rCal() {
  const y = calM.getFullYear(), m = calM.getMonth(), first = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(), cnt = {};
  I.forEach(i => cnt[i.date] = (cnt[i.date] || 0) + +i.qty);
  let h = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(d => `<div class="h">${d}</div>`).join('');
  for (let k = 0; k < first; k++) h += '<div></div>';
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    h += `<button class="day-c ${ds === today() ? 'tod' : ''} ${ds === calSel ? 'sel' : ''}" onclick="calSel='${ds}';rCal()">${d}${cnt[ds] ? `<small>${cnt[ds]} шт.</small>` : ''}</button>`;
  }
  $('#v-cal').innerHTML = `<h2>Календарь закупок</h2><div class="bar"><button onclick="calM=new Date(${y},${m - 1},1);rCal()">‹</button><b style="min-width:160px;text-align:center">${calM.toLocaleDateString('ru-RU', {month: 'long', year: 'numeric'})}</b><button onclick="calM=new Date(${y},${m + 1},1);rCal()">›</button></div>
  <div class="panel"><div class="cal">${h}</div></div>${calSel ? `<h3>${dlabel(calSel)}</h3>${histHtml(I.filter(i => i.date === calSel), true)}` : '<p class="muted">Выберите день, чтобы увидеть закупки.</p>'}`;
}
function rStats() {
  Object.values(charts).forEach(c => c.destroy());
  const f = ymd(new Date(Date.now() - (period - 1) * 864e5)), L = I.filter(i => i.date >= f && i.date <= today());
  const s = fn => L.reduce((a, i) => a + fn(i), 0);
  const ex = [s(i => calc(i).total), s(i => +i.delivW || 0), s(i => (+i.delivClient || 0) * i.qty), s(i => +i.ads || 0), s(i => +i.other || 0)];
  const days = [...new Set(L.map(i => i.date))].sort();
  const sumD = (d, k) => L.filter(i => i.date === d).reduce((a, i) => a + calc(i)[k], 0);
  $('#v-stats').innerHTML = `<h2>Статистика</h2><div class="tabs">${[[1, 'День'], [7, 'Неделя'], [30, 'Месяц']].map(([p, t]) => `<button class="${period === p ? 'on' : ''}" onclick="period=${p};rStats()">${t}</button>`).join('')}</div>
  <div class="grid">${stat('📦', 'Закуплено', s(i => +i.qty) + ' шт.')}${stat('🧾', 'Сумма закупок', money(ex[0]))}${stat('📣', 'Реклама', money(ex[3]))}${stat('🚚', 'Доставка (опт + клиент)', money(ex[1] + ex[2]))}${stat('📈', 'Потенц. прибыль', money(s(i => calc(i).pot)))}${stat('✅', 'Реальная прибыль', money(s(i => calc(i).real)))}</div>
  <div class="panel" style="margin-top:16px"><h3>Расходы</h3><div class="chartbox"><canvas id="c1"></canvas></div></div>
  <div class="panel"><h3>Прибыль по дням</h3><div class="chartbox"><canvas id="c2"></canvas></div></div>`;
  if (!window.Chart) { toast('Chart.js не загружен (нужен интернет)', 'err'); return; }
  charts.a = new Chart($('#c1'), {type: 'doughnut', data: {labels: ['Закупка', 'Доставка от оптовика', 'Доставка клиентам', 'Реклама', 'Другое'], datasets: [{data: ex, backgroundColor: ['#111', '#444', '#777', '#aaa', '#ddd']}]}, options: {maintainAspectRatio: false}});
  charts.b = new Chart($('#c2'), {type: 'bar', data: {labels: days.map(d => dlabel(d)), datasets: [{label: 'Потенциальная', data: days.map(d => sumD(d, 'pot')), backgroundColor: '#bbb'}, {label: 'Реальная', data: days.map(d => sumD(d, 'real')), backgroundColor: '#111'}]}, options: {maintainAspectRatio: false}});
}

/* ---------- Резервная копия ---------- */
function exportData() {
  const b = new Blob([JSON.stringify({app: 'caseone', v: 1, date: new Date().toISOString(), suppliers: S, items: I})], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = `caseone-backup-${today()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('💾 Резервная копия сохранена');
}
async function importData(inp) {
  const f = inp.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.items) || !Array.isArray(d.suppliers)) throw new Error('Неверный формат файла');
    if (!(await confirmBox(`Заменить текущие данные (${I.length} товаров) данными из копии (${d.items.length})?`))) { inp.value = ''; return; }
    await safe(() => tx('items', 'readwrite', s => { s.clear(); d.items.forEach(i => s.put(i)); }));
    S = d.suppliers; await saveSup(); I = d.items;
    toast('✅ Данные восстановлены'); render();
  } catch (e) { toast('Ошибка импорта: ' + e.message, 'err'); }
  inp.value = '';
}

/* ---------- Запуск ---------- */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#layer').classList.contains('hidden')) closeLayer();
    else closeModal();
  }
});

(async function init() {
  try {
    if (!window.sb) {
      throw new Error('Supabase не подключён. Проверьте supabase-config.js');
    }

    const { data, error } = await window.sb.auth.getSession();

    if (error) throw error;

    if (!data.session) {
      showAuth();
      return;
    }

    DB = await openDB();

    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist();
    }

    I = (await tx('items', 'readonly', s => s.getAll())) || [];

    const m = await tx('meta', 'readonly', s => s.get('suppliers'));

    S = m
      ? m.value
      : [1, 2, 3, 4, 5].map(i => ({
          id: i,
          name: 'Поставщик №' + i
        }));

    if (!m) await saveSup();

    showApp(data.session.user);
    render();

  } catch (e) {
    document.querySelector('main').innerHTML =
      `<div class="panel">
        <h2>Ошибка запуска</h2>
        <p>${esc(e.message || e)}</p>
        <p>Проверьте подключение к интернету и настройки Supabase.</p>
      </div>`;

    document.querySelector('header.top').classList.remove('hidden');
    $('#auth-screen').classList.add('hidden');
  }
})();
