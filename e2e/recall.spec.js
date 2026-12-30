import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const traceCode = async (page, code) => {
  await page.getByLabel('Lot or batch code').fill(code);
  await page.getByRole('button', { name: 'Trace', exact: true }).click();
};

test('a supplier lot is bad: find the batches and customers, download the recall list', async ({ page }) => {
  await page.goto('/');
  await traceCode(page, 'L-109');

  await expect(page.getByRole('heading', { level: 2 })).toHaveText('L-109 went into 4 finished batches and 4 mixes');
  const shipped = parseFloat(await page.locator('.shipped-figure strong').textContent());
  const inStock = parseFloat(await page.locator('.stock-figure strong').textContent());

  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download recall list' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('recall-L-109.csv');

  // The file must say the same as the screen.
  const lines = (await readFile(await download.path(), 'utf8')).trim().split('\r\n').slice(1);
  const kg = (action) => lines.filter((line) => line.startsWith(`"${action}"`))
    .reduce((total, line) => total + Number(line.split(',').at(-1)), 0);
  expect(kg('Call customer')).toBeCloseTo(shipped, 3);
  expect(kg('Block in warehouse')).toBeCloseTo(inStock, 3);
});

test('a pack came back: find its lots, then see where one lot went, on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.getByLabel('A pack came back').check();
  await traceCode(page, 'b-307');
  const heading = page.getByRole('heading', { level: 2 });
  await expect(heading).toHaveText('B-307 was made from 12 supplier lots');
  await expect(heading).toBeFocused();

  await page.getByRole('button', { name: 'L-109 see where it went' }).first().click();
  await expect(heading).toContainText('L-109 went into');
  await expect(page.getByRole('button', { name: 'B-307 see where it went' }).first()).toBeVisible();
  await expect(page.getByLabel('Lot or batch code')).toHaveValue('L-109');

  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(pageWidth).toBeLessThanOrEqual(375);

  await traceCode(page, 'L-999');
  await expect(page.getByRole('alert')).toHaveText('No lot or batch has the code "L-999".');
  await expect(heading).toBeHidden(); // the old answer must not stay under a new question
});

test('a loop in damaged data is drawn once, not forever', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  // The app refuses to record a loop, so add one to the real answer: B-305 feeds M-205, which it came from.
  await page.route('**/api/trace?*', async (route) => {
    const response = await route.fetch();
    const result = await response.json();
    result.links.push({ input_code: 'B-305', batch_code: 'M-205', used_g: 1000 });
    await route.fulfill({ response, json: result });
  });
  await page.goto('/');
  await traceCode(page, 'M-205');
  await expect(page.getByText('(loop, see above)')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('record a batch: too much is refused, the corrected batch is saved and traced', async ({ page }) => {
  await page.goto('/');
  const heading = page.getByRole('heading', { level: 2 });
  await traceCode(page, 'L-121');
  await expect(heading).toContainText('L-121');
  await page.getByRole('button', { name: 'Record a batch' }).click();
  await page.getByLabel('Batch code', { exact: true }).fill('B-900');
  await page.getByLabel('Product', { exact: true }).fill('Sample sauce');
  await page.getByLabel('Weight made (kg)').fill('5');
  await page.getByLabel('Use by').fill('2099-01-01');
  await page.getByRole('button', { name: 'Add ingredient' }).click();
  await page.getByRole('button', { name: 'Remove ingredient 2' }).click();
  await expect(page.getByRole('button', { name: 'Add ingredient' })).toBeFocused();
  await page.getByLabel('Lot or batch code').fill('L-121');
  await page.getByLabel('Weight used (kg)').fill('5000');
  await page.getByRole('button', { name: 'Save batch' }).click();
  await expect(page.getByRole('alert')).toContainText('L-121 has only');

  await page.getByLabel('Weight used (kg)').fill('0.5');
  await page.getByRole('button', { name: 'Save batch' }).click();
  await expect(page.getByRole('status')).toContainText('Saved B-900');

  await page.getByRole('button', { name: 'Trace a code' }).click();
  await expect(page.getByLabel('Lot or batch code')).toHaveValue('L-121');
  await expect(heading).toBeHidden(); // the answer from before B-900 is out of date
  await traceCode(page, 'L-121');
  await page.getByRole('button', { name: 'B-900 see where it went' }).first().click();
  await page.getByRole('button', { name: 'See what went into it' }).click();
  await expect(heading).toHaveText('B-900 was made from 1 supplier lot');
});
