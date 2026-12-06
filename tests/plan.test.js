import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, planDays, shoppingList, amountLabel, parseTicks, ticksValue, swapOptions, withSwap, dayIndexFor, loggedFlags } from '../js/plan.js';

const foods = [
  { id: 'mince', name: 'Beef mince', unit: 'g', kcal: 250, protein: 17.5, carbs: 0, fat: 20, source: 'estimated' },
  { id: 'onion', name: 'Onion (raw)', unit: 'g', kcal: 40, protein: 1, carbs: 8, fat: 0, source: 'estimated' },
  { id: 'egg', name: 'Large egg', unit: 'g', servingSize: 50, kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5, source: 'estimated' },
  { id: 'biltong', name: 'Biltong sticks', unit: 'g', servingSize: 35, kcal: 338, protein: 64, carbs: 1, fat: 8.4, source: 'label' },
];
const recipes = [
  { id: 'pie', name: 'Cottage Pie', servings: 4 },
  { id: 'eggs', name: 'Eggs', servings: 1 },
];
const I = (parentId, itemId, quantity) => ({ parentType: 'recipe', parentId, itemType: 'food', itemId, quantity, unit: 'g' });
const ingredients = [I('pie', 'mince', 500), I('pie', 'onion', 400), I('eggs', 'egg', 100)];
const R = (id) => ({ slot: 'Dinner', type: 'recipe', id, qty: 1, unit: 'serving' });
const plan = {
  title: 'Week menu', start: '2026-12-07',
  days: [
    { day: 'Monday', meals: [R('pie'), R('eggs'), { slot: 'Snack', type: 'food', id: 'biltong', qty: 1, unit: 'serving' }] },
    { day: 'Tuesday', meals: [R('pie'), R('eggs'), { slot: 'Lunch', type: 'food', id: 'egg', qty: 50, unit: 'g' }, { slot: 'Snack', type: 'food', id: 'biltong', qty: 1, unit: 'serving' }] },
  ],
};
const data = { foods, drinks: [], recipes, ingredients, logs: [], weights: [], settings: { mealPlan: JSON.stringify(plan) } };

test('plan parses from settings and totals each day', () => {
  const p = parsePlan(data.settings);
  assert.equal(p.days.length, 2);
  assert.equal(parsePlan({ mealPlan: 'nope' }), null);
  const days = planDays(data, p);
  assert.equal(days[1].date, '2026-12-08');
  // ¼ pie (1250+160)/4 = 352.5, eggs 143, biltong 118.3
  assert.equal(Math.round(days[0].total.kcal), Math.round(352.5 + 143 + 118.3));
});

test('shopping list cooks whole batches and merges servings into weight', () => {
  const { items, batches } = shoppingList(data, plan);
  const by = Object.fromEntries(items.map((l) => [l.item.id, l]));
  // 2 servings of a 4-serving pie = 1 batch
  assert.equal(by.mince.qty, 500);
  assert.deepEqual(batches, [{ name: 'Cottage Pie', times: 1, makes: 4, used: 2 }]);
  // eggs: 2 × 100 g from the recipe + 50 g direct
  assert.equal(by.egg.qty, 250);
  assert.match(amountLabel(by.egg), /250 g \(≈ 5 eggs\)/);
  // biltong stays in servings (packs)
  assert.equal(by.biltong.unit, 'serving');
  assert.equal(amountLabel(by.biltong), '× 2 (35 g each)');
  assert.equal(by.onion.group, 'veg');
  assert.equal(by.mince.group, 'meat');
});

test('ticks belong to one plan', () => {
  const v = ticksValue(plan, new Set(['food:egg']));
  assert.deepEqual([...parseTicks({ shoppingTicks: v }, plan)], ['food:egg']);
  assert.equal(parseTicks({ shoppingTicks: v }, { ...plan, start: '2026-12-14' }).size, 0);
});

test('swap options keep the day under the maximum', () => {
  const p = {
    ...plan,
    options: { Dinner: [{ type: 'recipe', id: 'eggs' }, { type: 'food', id: 'biltong', unit: 'serving' }] },
  };
  // Monday: ¼ pie 352.5 + eggs 143 + biltong 118.3 = 613.8 kcal. Swap the pie (meal 0).
  const s = swapOptions(data, p, 0, 0, 700);
  assert.deepEqual(s.suggested.map((o) => o.item.id), ['eggs', 'biltong']); // closest to 352.5 first
  assert.ok(s.suggested.every((o) => o.fits));
  // A tight maximum blocks options that would push the day over.
  const tight = swapOptions(data, p, 0, 0, 450);
  assert.equal(tight.suggested.find((o) => o.item.id === 'eggs').fits, true); // 613.8 - 352.5 + 143 = 404
  // "More" offers the other recipes (the pie itself is excluded as it's the current meal).
  assert.deepEqual(s.more.map((o) => o.item.id), []);
  const swapped = withSwap(p, 0, 0, s.suggested[0].meal);
  assert.equal(swapped.days[0].meals[0].id, 'eggs');
  assert.equal(p.days[0].meals[0].id, 'pie'); // original untouched
});

test('shopping groups and raw weights for cooked meat', () => {
  const d2 = { ...data, foods: [...foods,
    { id: 'bun', name: 'Burger bun (white)', unit: 'g', kcal: 270 }, { id: 'cab', name: 'Cabbage (raw)', unit: 'g', kcal: 25 },
    { id: 'pp', name: 'Paddle Pop fruit ice lolly', unit: 'ml', servingSize: 57.5, kcal: 67.6 },
    { id: 'ck', name: 'Cooked chicken breast', unit: 'g', kcal: 149 }] };
  const p = { days: [{ day: 'Mon', meals: ['bun', 'cab', 'pp', 'ck'].map((id) => ({ slot: 'x', type: 'food', id, qty: 300, unit: 'g' })) }] };
  const by = Object.fromEntries(shoppingList(d2, p).items.map((l) => [l.item.id, l]));
  assert.equal(by.bun.group, 'pantry');
  assert.equal(by.cab.group, 'veg');
  assert.equal(by.pp.group, 'frozen');
  assert.equal(amountLabel(by.ck), '300 g (buy ≈ 400 g raw)');
});

test('today in the plan and which meals are logged', () => {
  assert.equal(dayIndexFor(plan, '2026-12-08'), 1);
  assert.equal(dayIndexFor(plan, '2026-12-06'), -1);
  assert.equal(dayIndexFor(plan, '2026-12-09'), -1); // plan has 2 days
  const meals = [{ type: 'recipe', id: 'eggs' }, { type: 'food', id: 'biltong' }, { type: 'recipe', id: 'eggs' }];
  assert.deepEqual(loggedFlags(meals, [{ type: 'recipe', itemId: 'eggs' }]), [true, false, false]);
  assert.deepEqual(loggedFlags(meals, [{ type: 'recipe', itemId: 'eggs' }, { type: 'recipe', itemId: 'eggs' }, { type: 'food', itemId: 'biltong' }]), [true, true, true]);
});

test('ticks: the newer of the sheet and this device wins', () => {
  const sheet = ticksValue(plan, new Set(['food:egg']), 100);
  const local = ticksValue(plan, new Set(['food:egg', 'food:onion']), 200);
  assert.deepEqual([...parseTicks({ shoppingTicks: sheet }, plan, local)], ['food:egg', 'food:onion']);
  assert.deepEqual([...parseTicks({ shoppingTicks: local }, plan, sheet)], ['food:egg', 'food:onion']);
  assert.deepEqual([...parseTicks({}, plan, sheet)], ['food:egg']);
});
