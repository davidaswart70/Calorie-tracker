// Week menu and shopping list, built from the plan saved in Settings ("mealPlan").
// The plan only points at Cookbook recipes and Fridge/Bar items, so its calories
// and the shopping list always follow the current recipes.
import * as N from './nutrition.js';

/** The saved plan, or null. Shape: { title, start: 'YYYY-MM-DD', days: [{ day, prep, meals: [{ slot, type, id, qty, unit }] }] } */
export function parsePlan(settings = {}) {
  try {
    const plan = JSON.parse(settings.mealPlan || '');
    return plan && Array.isArray(plan.days) ? plan : null;
  } catch {
    return null;
  }
}

/** Nutrition of one planned meal (null item if it was deleted). */
export function mealNutrition(data, meal) {
  const item = N.findItem(data, meal.type, meal.id);
  if (!item) return { item: null, n: { kcal: 0, protein: 0, carbs: 0, fat: 0, source: 'estimated' } };
  return { item, n: N.nutritionFor(data, meal.type, item, meal.qty ?? 1, meal.unit || 'serving') };
}

/** Every day with its meals' nutrition, totals and date. */
export function planDays(data, plan) {
  return plan.days.map((d, i) => {
    const meals = d.meals.map((m) => ({ ...m, ...mealNutrition(data, m) }));
    const total = meals.reduce((t, m) => N.addTotals(t, m.n), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
    return { ...d, date: plan.start ? N.addDays(plan.start, i) : '', meals, total };
  });
}

/** The ingredients of one serving-amount of a recipe/drink, scaled to the planned amount. */
export function mealIngredients(data, meal, item) {
  if (!N.isComposite(data, meal.type, item)) return [];
  const per = meal.type === 'recipe' ? (N.num(meal.qty ?? 1) / (N.num(item.servings) || 1)) : N.num(meal.qty ?? 1);
  return N.ingredientsOf(data, meal.type, item.id).map((g) => ({
    item: N.findItem(data, g.itemType, g.itemId), quantity: N.num(g.quantity) * per, unit: g.unit,
  }));
}

const GROUPS = [
  ['frozen', 'Frozen & treats', /paddle|ice lolly|fruit ice|ice cream|\(raw\/frozen\)|frozen/i],
  ['pantry', 'Pantry & bakery', /paste|pur[eé]e|sauce|stock|cube|\boil\b|mustard|mayo|pasta|penne|rice|bread|tortilla|wrap|\broll|\bbun\b|muffin|weet|chia|popcorn|syrup|flour/i],
  ['dairy', 'Dairy & eggs', /milk|yoghurt|yogurt|cheese|cottage|\begg|butter|cream/i],
  ['meat', 'Meat & fish', /chicken|pork|beef|mince|hake|fish|\bham\b|bacon|biltong|sausage|russian|trout|salmon|tuna|steak/i],
  ['veg', 'Fruit & veg', /onion|potato|tomato|lettuce|spinach|avocado|avo|broccoli|cauliflower|cabbage|veg|carrot|bean|corn|pepper|fruit|apple|banana|lemon/i],
];
const ORDER = ['veg', 'meat', 'dairy', 'pantry', 'frozen'];
const LABELS = Object.fromEntries(GROUPS.map(([id, label]) => [id, label]));
export const GROUP_ORDER = [...ORDER.map((id) => ({ id, label: LABELS[id] })), { id: 'other', label: 'Other' }];
const groupOf = (name) => (GROUPS.find(([, , re]) => re.test(name)) || ['other'])[0];

/**
 * What to buy for the whole plan. Recipes that make several servings are counted in
 * whole batches (you cook the full recipe). Returns { items, batches }.
 */
export function shoppingList(data, plan) {
  const used = new Map(); // recipeId -> servings planned
  const direct = [];
  for (const d of plan.days) {
    for (const m of d.meals) {
      if (m.type === 'recipe') used.set(m.id, (used.get(m.id) || 0) + N.num(m.qty ?? 1));
      else direct.push(m);
    }
  }

  const lines = new Map(); // "type:id:unit" -> { type, item, qty, unit, usedIn:Set }
  const add = (type, id, qty, unit, from, depth = 0) => {
    const item = N.findItem(data, type, id);
    if (!item || !(N.num(qty) > 0)) return;
    if (depth < 3 && N.isComposite(data, type, item) && type === 'drink') {
      // A mixed drink: buy its ingredients.
      for (const g of N.ingredientsOf(data, 'drink', id)) add(g.itemType, g.itemId, N.num(g.quantity) * N.num(qty), g.unit, from, depth + 1);
      return;
    }
    const key = `${type}:${id}:${unit}`;
    const line = lines.get(key) || { type, item, qty: 0, unit, usedIn: new Set() };
    line.qty += N.num(qty);
    line.usedIn.add(from);
    lines.set(key, line);
  };

  const batches = [];
  for (const [id, servingsUsed] of used) {
    const recipe = N.findItem(data, 'recipe', id);
    if (!recipe) continue;
    const makes = N.num(recipe.servings) || 1;
    const times = makes > 1 ? Math.ceil(servingsUsed / makes - 1e-9) : servingsUsed;
    if (makes > 1) batches.push({ name: recipe.name, times, makes, used: servingsUsed });
    for (const g of N.ingredientsOf(data, 'recipe', id)) add(g.itemType, g.itemId, N.num(g.quantity) * times, g.unit, recipe.name);
  }
  for (const m of direct) {
    add(m.type, m.id, m.qty ?? 1, m.unit || 'serving', m.slot || '');
  }

  // One line per item: servings of a weighed item are merged into its weight when it is bought by weight too.
  const byItem = new Map();
  for (const l of lines.values()) {
    const k = `${l.type}:${l.item.id}`;
    const prev = byItem.get(k);
    if (!prev) { byItem.set(k, { ...l, usedIn: new Set(l.usedIn) }); continue; }
    const size = N.num(l.item.servingSize);
    const toBase = (x) => (x.unit === 'serving' && size > 0 && l.item.unit !== 'serving' ? { qty: x.qty * size, unit: l.item.unit } : x);
    const a = toBase(prev), b = toBase(l);
    prev.qty = a.qty + (a.unit === b.unit ? b.qty : 0);
    prev.unit = a.unit;
    l.usedIn.forEach((u) => prev.usedIn.add(u));
  }

  const items = [...byItem.entries()].map(([key, l]) => ({
    key, type: l.type, item: l.item, name: l.item.name, qty: l.qty, unit: l.unit,
    usedIn: [...l.usedIn].filter(Boolean), group: groupOf(l.item.name),
  })).sort((a, b) => a.name.localeCompare(b.name));
  return { items, batches };
}

/** "1.2 kg", "540 g", "× 7 (35 g each)", "≈ 6 eggs". */
export function amountLabel(line) {
  const { qty, unit, item } = line;
  const round = (v) => (v >= 100 ? Math.round(v / 5) * 5 : Math.round(v * 10) / 10);
  if (unit === 'serving') {
    const size = N.num(item.servingSize);
    return `× ${round(qty)}${size > 0 && item.unit !== 'serving' ? ` (${round(size)} ${item.unit} each)` : ''}`;
  }
  let text = unit === 'g' && qty >= 1000 ? `${Math.round(qty / 100) / 10} kg`
    : unit === 'ml' && qty >= 1000 ? `${Math.round(qty / 100) / 10} L`
      : `${round(qty)} ${unit}`;
  if (/\begg/i.test(item.name) && N.num(item.servingSize) > 0) text += ` (≈ ${Math.ceil(qty / N.num(item.servingSize) - 0.2)} eggs)`;
  // Meat is weighed cooked in the recipes but bought raw: it loses about a quarter of its weight.
  else if (unit === 'g' && /^cooked\b/i.test(item.name) && !/bone in/i.test(item.name)) { const raw = Math.round(qty / 0.75 / 10) * 10; text += ` (buy ≈ ${raw >= 1000 ? `${Math.round(raw / 100) / 10} kg` : `${raw} g`} raw)`; }
  return text;
}

/** Saved ticks for this plan: Set of item keys you already have. */
export function parseTicks(settings = {}, plan, localValue = '') {
  const read = (v) => {
    try {
      const t = JSON.parse(v || '');
      return t && t.plan === planKey(plan) && Array.isArray(t.have) ? { have: t.have, at: Number(t.at) || 0 } : null;
    } catch {
      return null;
    }
  };
  // The sheet syncs between devices; this device's copy wins when it is newer (e.g. saved offline).
  const sheet = read(settings.shoppingTicks);
  const local = read(localValue);
  const pick = local && (!sheet || local.at > sheet.at) ? local : sheet;
  return new Set(pick ? pick.have : []);
}
export const planKey = (plan) => `${plan.start || ''}|${plan.title || ''}`;
export const ticksValue = (plan, have, at = Date.now()) => JSON.stringify({ plan: planKey(plan), have: [...have], at });

/**
 * Things a planned meal can be swapped for. `plan.options[slot]` lists suggestions
 * ({ type, id }); every other Cookbook recipe is offered under "more". Each option says
 * what the day would total after the swap and whether that stays within `maxKcal`
 * (0 = no limit). Sorted by how close its calories are to the current meal.
 */
export function swapOptions(data, plan, dayIndex, mealIndex, maxKcal = 0) {
  const day = plan.days[dayIndex];
  const current = day.meals[mealIndex];
  const cur = mealNutrition(data, current).n;
  const dayTotal = day.meals.reduce((t, m) => t + mealNutrition(data, m).n.kcal, 0);
  const same = (o) => o.type === current.type && o.id === current.id;
  const build = (o) => {
    const meal = { slot: current.slot, type: o.type, id: o.id, qty: o.qty ?? 1, unit: o.unit || 'serving' };
    const { item, n } = mealNutrition(data, meal);
    if (!item) return null;
    const newTotal = dayTotal - cur.kcal + n.kcal;
    return { meal, item, n, diff: n.kcal - cur.kcal, newTotal, fits: !maxKcal || newTotal <= maxKcal + 0.5 };
  };
  const byCloseness = (a, b) => Math.abs(a.diff) - Math.abs(b.diff) || a.item.name.localeCompare(b.item.name);
  const pool = ((plan.options || {})[current.slot] || []).filter((o) => !same(o));
  const suggested = pool.map(build).filter(Boolean).sort(byCloseness);
  const taken = new Set([...pool.map((o) => `${o.type}:${o.id}`), `${current.type}:${current.id}`]);
  const more = data.recipes.filter((r) => !taken.has(`recipe:${r.id}`))
    .map((r) => build({ type: 'recipe', id: r.id })).filter(Boolean).sort(byCloseness);
  return { current: { ...current, n: cur }, dayTotal, suggested, more };
}

/** A copy of the plan with one meal replaced. */
export function withSwap(plan, dayIndex, mealIndex, meal) {
  const copy = JSON.parse(JSON.stringify(plan));
  copy.days[dayIndex].meals[mealIndex] = meal;
  return copy;
}

/** Index of the plan day that falls on `date`, or -1. */
export function dayIndexFor(plan, date) {
  if (!plan || !plan.start) return -1;
  const i = Math.round((Date.parse(`${date}T12:00:00`) - Date.parse(`${plan.start}T12:00:00`)) / 864e5);
  return i >= 0 && i < plan.days.length ? i : -1;
}

/**
 * Which planned meals already have a matching log entry that day (same item).
 * If an item is planned twice, it counts as done once for each matching entry.
 */
export function loggedFlags(meals, dayLogs) {
  const counts = new Map();
  for (const l of dayLogs) {
    const k = `${l.type}:${l.itemId}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return meals.map((m) => {
    const k = `${m.type}:${m.id}`;
    const n = counts.get(k) || 0;
    if (n > 0) counts.set(k, n - 1);
    return n > 0;
  });
}
