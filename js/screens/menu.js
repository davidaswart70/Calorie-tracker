// Week menu and shopping list (shown as tabs on the Cookbook screen).
import * as N from '../nutrition.js';
import { esc, fmt0, fmt1, kcal, kj, macroLine, sourceBadge, openSheet, icon, toast, prettyDate, saveInBackground } from '../ui.js';
import { parsePlan, planDays, mealIngredients, shoppingList, amountLabel, parseTicks, ticksValue, GROUP_ORDER, swapOptions, withSwap, dayIndexFor, loggedFlags } from '../plan.js';
import { openLogSheet } from './log.js';

const noPlan = '<section class="card glass"><div class="empty"><p>No week menu yet. Ask Claude to make one and it will show up here.</p></div></section>';

// ---------- Today's menu (Home) ----------

const nowTime = () => new Date().toTimeString().slice(0, 5);
const r1 = (v) => Math.round(v * 10) / 10;

/** Card on Home with today's planned meals; each can be logged with one tap. */
export function todayMenuCard(app) {
  const plan = parsePlan(app.data.settings);
  const today = N.dateStr();
  const i = dayIndexFor(plan, today);
  if (i < 0) return '';
  const day = planDays(app.data, plan)[i];
  const done = loggedFlags(day.meals, N.dayTotals(app.data.logs, today).entries);
  const left = day.meals.filter((m, j) => !done[j] && m.item);
  return `<section class="card glass" id="today-menu">
    <div class="card-head"><h2>Today’s menu</h2>
      <span class="small muted num">${fmt0(day.total.kcal)} kcal planned</span></div>
    ${day.prep ? `<div class="notice ok" style="margin-bottom:8px">${esc(day.prep)}</div>` : ''}
    <ul class="list">${day.meals.map((m, j) => `
      <li class="menu-row${done[j] ? ' done' : ''}">
        <div class="grow"><div class="sub">${esc(m.slot || '')}</div>
          <div class="title">${esc(m.item ? m.item.name : '(deleted item)')}${m.unit === 'serving' ? (N.num(m.qty) !== 1 ? ` × ${fmt1(m.qty)}` : '') : ` · ${fmt0(m.qty)} ${esc(m.unit)}`}</div></div>
        <div class="value num">${fmt0(m.n.kcal)}<small>kcal</small></div>
        ${done[j] ? '<span class="done-tag" aria-label="Logged">✓</span>'
          : m.item ? `<button class="btn small" data-plan-log="${j}">Log</button>` : ''}
      </li>`).join('')}</ul>
    ${left.length > 1 ? `<p class="tiny" style="margin:8px 0 0">${left.length} still to log · tap Log as you eat each one.</p>` : ''}
    <a class="tiny" href="#cookbook" id="open-week" style="display:inline-block;margin-top:6px">See the whole week →</a>
  </section>`;
}

export function wireTodayMenu(el, app) {
  const card = el.querySelector('#today-menu');
  if (!card) return;
  const plan = parsePlan(app.data.settings);
  const day = planDays(app.data, plan)[dayIndexFor(plan, N.dateStr())];
  card.querySelector('#open-week').onclick = () => { app.state.cookTab = 'menu'; };
  card.querySelectorAll('[data-plan-log]').forEach((btn) => {
    btn.onclick = () => {
      const m = day.meals[btn.dataset.planLog];
      btn.disabled = true;
      saveInBackground(app, () => app.store.add('logs', {
        date: N.dateStr(), time: nowTime(), type: m.type, itemId: m.item.id, name: m.item.name,
        quantity: N.num(m.qty ?? 1), unit: m.unit || 'serving',
        kcal: r1(m.n.kcal), protein: r1(m.n.protein), carbs: r1(m.n.carbs), fat: r1(m.n.fat), source: m.n.source,
      }), `Logged ${m.item.name}`);
    };
  });
}

// ---------- Week menu ----------

export function renderMenu(el, app) {
  const plan = parsePlan(app.data.settings);
  if (!plan) { el.innerHTML = noPlan; return; }
  const days = planDays(app.data, plan);
  const target = N.dailyTarget(app.data.settings);
  const avg = N.scale(days.reduce((t, d) => N.addTotals(t, d.total), { kcal: 0, protein: 0, carbs: 0, fat: 0 }), 1 / (days.length || 1));
  const today = N.dateStr();

  el.innerHTML = `
    <section class="card glass">
      <div class="card-head"><h2>${esc(plan.title || 'Week menu')}</h2>
        ${plan.start ? `<span class="small muted">${esc(prettyDate(plan.start, { day: 'numeric', month: 'short' }))} – ${esc(prettyDate(N.addDays(plan.start, days.length - 1), { day: 'numeric', month: 'short' }))}</span>` : ''}</div>
      <div class="grid-3" style="text-align:center">
        <div><div class="small muted">Per day</div><b class="num">${fmt0(avg.kcal)} kcal</b></div>
        <div><div class="small muted">Protein</div><b class="num">${fmt0(avg.protein)} g</b></div>
        <div><div class="small muted">Target</div><b class="num">${target.kcal ? `${fmt0(target.kcal)} kcal` : '—'}</b></div>
      </div>
      <p class="tiny" style="margin:10px 0 0">Tap a meal for its recipe, to log it, or to swap it for something with about the same calories.</p>
    </section>
    ${days.map((d, i) => `
      <section class="card glass plan-day${d.date === today ? ' today' : ''}">
        <div class="card-head"><h2>${esc(d.day)}${d.date === today ? ' <span class="today-tag">Today</span>' : ''}</h2>
          <span class="small num ${target.kcal && d.total.kcal > target.kcal + 0.5 ? 'over' : 'muted'}">${fmt0(d.total.kcal)} kcal · ${fmt0(d.total.protein)} g protein</span></div>
        ${d.prep ? `<div class="notice ok" style="margin-bottom:8px">${icon.pencil.replace('width="24" height="24"', 'width="14" height="14"')} ${esc(d.prep)}</div>` : ''}
        <ul class="list">${d.meals.map((m, j) => `
          <li class="tap" data-day="${i}" data-meal="${j}">
            <div class="grow"><div class="sub">${esc(m.slot || '')}</div>
              <div class="title">${esc(m.item ? m.item.name : '(deleted item)')}${m.unit === 'serving' && N.num(m.qty) !== 1 ? ` × ${fmt1(m.qty)}` : m.unit !== 'serving' ? ` · ${fmt0(m.qty)} ${esc(m.unit)}` : ''}</div></div>
            <div class="value num">${fmt0(m.n.kcal)}<small>${fmt0(m.n.protein)} g P</small></div>
          </li>`).join('')}</ul>
      </section>`).join('')}`;

  el.querySelectorAll('[data-meal]').forEach((li) => {
    li.onclick = () => {
      const di = Number(li.dataset.day), mi = Number(li.dataset.meal);
      const m = days[di].meals[mi];
      const swap = () => openSwapSheet(app, plan, di, mi, target.kcal);
      if (m.item) openMealDetail(app, m, swap); else swap();
    };
  });
}

function openMealDetail(app, m, swap) {
  const ings = mealIngredients(app.data, m, m.item);
  const method = m.type === 'recipe' ? String(m.item.notes || '').trim() : '';
  openSheet(m.item.name, (body, close) => {
    body.innerHTML = `
      <div class="small muted">${esc(m.slot || '')} · ${m.unit === 'serving' ? `${fmt1(m.qty ?? 1)} serving${N.num(m.qty ?? 1) === 1 ? '' : 's'}` : `${fmt0(m.qty)} ${esc(m.unit)}`}</div>
      <div class="preview">
        <div class="row"><div class="grow"><div class="big num">${kcal(m.n.kcal)}</div><div class="small muted num">${kj(m.n.kcal)}</div></div>${sourceBadge(m.n.source)}</div>
        <div class="small num" style="margin-top:6px">${macroLine(m.n)}</div>
      </div>
      ${ings.length ? `<div><h3 class="small" style="margin:4px 0 6px">Ingredients for this portion</h3>
        <ul class="list">${ings.map((g) => `<li><div class="grow"><div class="title">${esc(g.item ? g.item.name : '(deleted item)')}</div></div>
          <div class="value num">${g.unit === 'serving' ? `× ${fmt1(g.quantity)}` : `${fmt0(g.quantity)} ${esc(g.unit)}`}</div></li>`).join('')}</ul>
        ${N.num(m.item.servings) > 1 ? `<p class="tiny" style="margin:6px 0 0">The whole recipe makes ${fmt0(m.item.servings)} servings; these are the amounts for your portion.</p>` : ''}</div>` : ''}
      ${method ? `<div><h3 class="small" style="margin:4px 0 6px">Method & notes</h3><p class="small" style="margin:0;white-space:pre-line">${esc(method.replace(/ (\d+)\. /g, '\n$1. '))}</p></div>` : ''}
      <div class="sheet-actions"><button class="btn" id="log">${icon.plus} Log this</button>
        <button class="btn secondary" id="swap">Swap</button></div>`;
    body.querySelector('#swap').onclick = () => { close(); setTimeout(swap, 320); };
    body.querySelector('#log').onclick = () => {
      close();
      setTimeout(() => openLogSheet(app, { type: m.type, item: m.item, qty: m.qty ?? 1, unit: m.unit || 'serving' }), 320);
    };
  });
}

/** Pick something else for one meal; only options that keep the day within the target can be chosen. */
function openSwapSheet(app, plan, dayIndex, mealIndex, maxKcal) {
  const { current, dayTotal, suggested, more } = swapOptions(app.data, plan, dayIndex, mealIndex, maxKcal);
  const day = plan.days[dayIndex];
  const diffLabel = (o) => (Math.abs(o.diff) < 25 ? 'about the same' : `${o.diff > 0 ? '+' : '−'}${fmt0(Math.abs(o.diff))} kcal`);
  const row = (o, i, list) => `
    <li class="${o.fits ? 'tap' : 'disabled'}" data-list="${list}" data-i="${i}">
      <div class="grow"><div class="title">${esc(o.item.name)}</div>
        <div class="sub num">${o.fits ? `${esc(diffLabel(o))} · day ${fmt0(o.newTotal)} kcal` : `would put the day ${fmt0(o.newTotal - maxKcal)} kcal over`}</div></div>
      <div class="value num">${fmt0(o.n.kcal)}<small>${fmt0(o.n.protein)} g P</small></div>
    </li>`;
  const fitsMore = more.filter((o) => o.fits);

  openSheet(`Swap ${String(current.slot || 'meal').toLowerCase()}`, (body, close) => {
    body.innerHTML = `
      <p class="small muted" style="margin:0">${esc(day.day)} · now ${fmt0(current.n.kcal)} kcal · day ${fmt0(dayTotal)}${maxKcal ? ` of ${fmt0(maxKcal)}` : ''} kcal</p>
      ${suggested.length ? `<div><h3 class="small" style="margin:4px 0 6px">Suggestions</h3><ul class="list">${suggested.map((o, i) => row(o, i, 'suggested')).join('')}</ul></div>` : ''}
      ${fitsMore.length ? `<div><h3 class="small" style="margin:4px 0 6px">More from your Cookbook</h3><ul class="list">${fitsMore.map((o, i) => row(o, i, 'more')).join('')}</ul></div>` : ''}
      ${!suggested.length && !fitsMore.length ? '<p class="small muted">Nothing else fits this day.</p>' : ''}`;
    const lists = { suggested, more: fitsMore };
    body.querySelectorAll('li.tap').forEach((li) => {
      li.onclick = () => {
        const o = lists[li.dataset.list][li.dataset.i];
        const next = withSwap(plan, dayIndex, mealIndex, o.meal);
        app.data.settings.mealPlan = JSON.stringify(next);
        close();
        app.render();
        saveInBackground(app, () => app.store.saveSettings({ mealPlan: JSON.stringify(next) }), `${day.day}: ${o.item.name}`);
      };
    });
  });
}

// ---------- Shopping list ----------

const TICKS_KEY = 'calorie-tracker-shopping';
const readLocal = () => { try { return localStorage.getItem(TICKS_KEY) || ''; } catch { return ''; } };
const writeLocal = (v) => { try { localStorage.setItem(TICKS_KEY, v); } catch { /* private mode */ } };
let saveTimer = null;
let pending = null; // ticks not yet confirmed by the sheet

// If the app is closed right after a tick, send the last change anyway.
window.addEventListener('pagehide', () => {
  if (!pending || !app0) return;
  const conn = app0.store.getConnection?.();
  if (conn && navigator.sendBeacon) {
    navigator.sendBeacon(conn.url, JSON.stringify({ passcode: conn.passcode, action: 'saveSettings', values: { shoppingTicks: pending } }));
  }
});
let app0 = null;

export function renderShopping(el, app) {
  app0 = app;
  const plan = parsePlan(app.data.settings);
  if (!plan) { el.innerHTML = noPlan; return; }
  const { items, batches } = shoppingList(app.data, plan);
  const have = parseTicks(app.data.settings, plan, readLocal());
  let status = '';

  const row = (l) => `
    <li class="shop-item${have.has(l.key) ? ' got' : ''}" data-key="${esc(l.key)}">
      <label class="shop-check"><input type="checkbox" ${have.has(l.key) ? 'checked' : ''}><span aria-hidden="true"></span></label>
      <div class="grow"><div class="title">${esc(l.name)}</div>
        <div class="sub">${esc(l.usedIn.join(', '))}</div></div>
      <div class="value num">${esc(amountLabel(l))}</div>
    </li>`;

  const draw = () => {
    const toBuy = items.filter((l) => !have.has(l.key));
    const got = items.filter((l) => have.has(l.key));
    el.innerHTML = `
      <section class="card glass">
        <div class="card-head"><h2>Shopping list</h2><span class="small muted num">${toBuy.length} to buy · ${got.length} got</span></div>
        <p class="small muted" style="margin:-4px 0 10px">For the whole week menu. Tap an item to tick it off (already have it, or bought). Ticks are remembered and sync to your other devices.</p>
        <p class="tiny" id="tick-status" style="margin:-4px 0 10px">${esc(status)}</p>
        ${batches.length ? `<p class="tiny" style="margin:0 0 10px">${batches.map((b) => `${esc(b.name)}: cook ${b.times === 1 ? 'once' : `${b.times}×`} (makes ${fmt0(b.makes)}, menu uses ${fmt0(b.used)})`).join(' · ')}</p>` : ''}
        <div class="grid-2"><button class="btn ghost small" id="share">Share list</button>
          <button class="btn ghost small" id="reset">Untick all</button></div>
      </section>
      ${toBuy.length ? GROUP_ORDER.map((g) => {
        const rows = toBuy.filter((l) => l.group === g.id);
        return rows.length ? `<section class="card glass"><h2 class="small" style="margin:0 0 6px">${esc(g.label)}</h2><ul class="list">${rows.map(row).join('')}</ul></section>` : '';
      }).join('') : '<section class="card glass"><div class="empty"><p>You have everything for the week.</p></div></section>'}
      ${got.length ? `<section class="card glass"><h2 class="small" style="margin:0 0 6px">Got it</h2><ul class="list">${got.map(row).join('')}</ul></section>` : ''}`;

    const toggle = (key, on) => {
      if (on) have.add(key); else have.delete(key);
      persist();
      draw();
    };
    el.querySelectorAll('.shop-item').forEach((li) => {
      const box = li.querySelector('input');
      box.onchange = () => toggle(li.dataset.key, box.checked);
      // The whole row is a big tap target.
      li.onclick = (e) => { if (!e.target.closest('.shop-check')) toggle(li.dataset.key, !have.has(li.dataset.key)); };
    });
    el.querySelector('#reset').onclick = () => {
      if (!have.size || !confirm('Untick everything on the list?')) return;
      have.clear();
      persist();
      draw();
    };
    el.querySelector('#share').onclick = () => shareList(toBuy);
  };

  // Ticks are kept on this device straight away, then saved quietly to the sheet
  // (so they sync between devices) a moment after the last change.
  const setStatus = (text) => {
    status = text;
    const s = el.querySelector('#tick-status');
    if (s) s.textContent = text;
  };
  const persist = () => {
    const value = ticksValue(plan, have);
    writeLocal(value);
    app.data.settings.shoppingTicks = value;
    pending = value;
    setStatus('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      app.store.saveSettings({ shoppingTicks: value })
        .then(() => { if (pending === value) pending = null; setStatus('Saved ✓'); })
        .catch(() => setStatus('Saved on this phone. It will sync to the sheet next time you tick.'));
    }, 600);
  };

  draw();
}

async function shareList(toBuy) {
  const text = GROUP_ORDER.map((g) => {
    const rows = toBuy.filter((l) => l.group === g.id);
    return rows.length ? `${g.label}\n${rows.map((l) => `☐ ${l.name}: ${amountLabel(l)}`).join('\n')}` : '';
  }).filter(Boolean).join('\n\n') || 'Nothing to buy.';
  try {
    if (navigator.share) await navigator.share({ title: 'Shopping list', text });
    else { await navigator.clipboard.writeText(text); toast('Shopping list copied'); }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    try { await navigator.clipboard.writeText(text); toast('Shopping list copied'); } catch { toast('Could not share the list.', 'error'); }
  }
}
