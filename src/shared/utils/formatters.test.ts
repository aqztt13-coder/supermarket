import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatArabicGregorianDate,
  formatBaghdadTime,
  formatIQD,
  formatQuantity,
  formatTaxRateBps,
  normalizeSearchQuery,
  parseIQDToInteger,
} from './formatters';
import { initialAdminSetupSchema, loginSchema } from '../validation/auth.schema';
import { updateStoreSettingsSchema } from '../validation/store.schema';

test('formatIQD formats integer Iraqi Dinar values cleanly with Arabic symbol', () => {
  assert.equal(formatIQD(0), '0 د.ع');
  assert.equal(formatIQD(25000), '25,000 د.ع');
  assert.equal(formatIQD(1500000, { showSymbol: false }), '1,500,000');
});

test('parseIQDToInteger parses valid integers and rejects decimals or non-numbers', () => {
  assert.equal(parseIQDToInteger('25,000'), 25000);
  assert.equal(parseIQDToInteger('0'), 0);
  assert.equal(parseIQDToInteger('12.50'), null);
  assert.equal(parseIQDToInteger('abc'), null);
});

test('formatQuantity supports integer and decimal weighted items', () => {
  assert.equal(formatQuantity(3, 'قطعة'), '3 قطعة');
  assert.equal(formatQuantity(1.25, 'كغم'), '1.25 كغم');
  assert.equal(formatQuantity(0.375, 'كغم'), '0.375 كغم');
});

test('formatTaxRateBps formats basis points accurately', () => {
  assert.equal(formatTaxRateBps(0), '0%');
  assert.equal(formatTaxRateBps(500), '5%');
  assert.equal(formatTaxRateBps(1250), '12.5%');
});

test('Baghdad Gregorian date and time formatters return localized Arabic strings', () => {
  const sampleDate = new Date('2026-06-15T10:30:00.000Z');
  const formattedDate = formatArabicGregorianDate(sampleDate, 'Asia/Baghdad');
  const formattedTime = formatBaghdadTime(sampleDate, 'Asia/Baghdad');

  assert.ok(formattedDate.includes('2026'));
  assert.ok(formattedTime.includes('01:30:00'));
});

test('normalizeSearchQuery trims and collapses extra whitespace', () => {
  assert.equal(normalizeSearchQuery('   المخزون   العام  '), 'المخزون العام');
});

test('Zod schemas enforce Arabic validation errors for auth and store settings', () => {
  const badSetup = initialAdminSetupSchema.safeParse({
    storeName: 'أ',
    fullName: 'أحمد',
    username: 'a',
    password: '123',
    confirmPassword: '456',
  });
  assert.equal(badSetup.success, false);

  const badLogin = loginSchema.safeParse({ username: '', password: '' });
  assert.equal(badLogin.success, false);

  const validStore = updateStoreSettingsSchema.safeParse({
    storeName: 'سوبرماركت النور',
    defaultTaxRateBps: 0,
    lowStockThresholdDefault: 2.5,
  });
  assert.equal(validStore.success, true);
});
