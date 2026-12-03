import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, planDays, shoppingList, amountLabel, parseTicks, ticksValue } from '../js/plan.js';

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
