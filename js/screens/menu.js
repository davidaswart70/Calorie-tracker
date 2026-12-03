// Week menu and shopping list (shown as tabs on the Cookbook screen).
import * as N from '../nutrition.js';
import { esc, fmt0, fmt1, kcal, kj, macroLine, sourceBadge, openSheet, icon, toast, prettyDate } from '../ui.js';
import { parsePlan, planDays, mealIngredients, shoppingList, amountLabel, parseTicks, ticksValue, GROUP_ORDER } from '../plan.js';
import { openLogSheet } from './log.js';

const noPlan = '<section class="card glass"><div class="empty"><p>No week menu yet. Ask Claude to make one and it will show up here.</p></div></section>';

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
      <p class="tiny" style="margin:10px 0 0">Tap a meal for its recipe and to log it. Calories update when you change a recipe in the Cookbook.</p>
    </section>
    ${days.map((d, i) => `
      <section class="card glass plan-day${d.date === today ? ' today' : ''}">
        <div class="card-head"><h2>${esc(d.day)}${d.date === today ? ' <span class="today-tag">Today</span>' : ''}</h2>
          <span class="small muted num">${fmt0(d.total.kcal)} kcal · ${fmt0(d.total.protein)} g protein</span></div>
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
      const m = days[li.dataset.day].meals[li.dataset.meal];
      if (m.item) openMealDetail(app, m);
    };
  });
}

function openMealDetail(app, m) {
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
      <div class="sheet-actions"><button class="btn block" id="log">${icon.plus} Log this</button></div>`;
    body.querySelector('#log').onclick = () => {
      close();
      setTimeout(() => openLogSheet(app, { type: m.type, item: m.item, qty: m.qty ?? 1, unit: m.unit || 'serving' }), 320);
    };
  });
}

// ---------- Shopping list ----------

let saveTimer = null;

export function renderShopping(el, app) {
  const plan = parsePlan(app.data.settings);
  if (!plan) { el.innerHTML = noPlan; return; }
  const { items, batches } = shoppingList(app.data, plan);
  const have = parseTicks(app.data.settings, plan);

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
        <p class="small muted" style="margin:-4px 0 10px">For the whole week menu. Tick what you already have; what's left is what to buy.</p>
        ${batches.length ? `<p class="tiny" style="margin:0 0 10px">${batches.map((b) => `${esc(b.name)}: cook ${b.times === 1 ? 'once' : `${b.times}×`} (makes ${fmt0(b.makes)}, menu uses ${fmt0(b.used)})`).join(' · ')}</p>` : ''}
        <div class="grid-2"><button class="btn ghost small" id="share">Share list</button>
          <button class="btn ghost small" id="reset">Untick all</button></div>
      </section>
      ${toBuy.length ? GROUP_ORDER.map((g) => {
        const rows = toBuy.filter((l) => l.group === g.id);
        return rows.length ? `<section class="card glass"><h2 class="small" style="margin:0 0 6px">${esc(g.label)}</h2><ul class="list">${rows.map(row).join('')}</ul></section>` : '';
      }).join('') : '<section class="card glass"><div class="empty"><p>You have everything for the week.</p></div></section>'}
      ${got.length ? `<section class="card glass"><h2 class="small" style="margin:0 0 6px">Got it</h2><ul class="list">${got.map(row).join('')}</ul></section>` : ''}`;

    el.querySelectorAll('.shop-item input').forEach((box) => {
      box.onchange = () => {
        const key = box.closest('.shop-item').dataset.key;
        if (box.checked) have.add(key); else have.delete(key);
        persist();
        draw();
      };
    });
    el.querySelector('#reset').onclick = () => {
      if (!have.size || !confirm('Untick everything on the list?')) return;
      have.clear();
      persist();
      draw();
    };
    el.querySelector('#share').onclick = () => shareList(toBuy);
  };

  // Ticks are saved quietly to the sheet (so they sync between devices) a moment after the last change.
  const persist = () => {
    const value = ticksValue(plan, have);
    app.data.settings.shoppingTicks = value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      app.store.saveSettings({ shoppingTicks: value }).catch((err) => toast(err.message || 'Ticks not saved.', 'error'));
    }, 1200);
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
