import { FEATURE_ICONS } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { featureIconName } from '../../src/data/feature-icon.ts';

const feature = (name: string, icon?: (typeof FEATURE_ICONS)[number]) => ({
  name,
  ...(icon ? { icon } : {}),
});

describe('featureIconName', () => {
  it('uses the icon written in the .cgraph', () => {
    expect(featureIconName(feature('Orders', 'mail'))).toBe('mail');
  });

  it.each([
    ['Auth', 'lock'],
    ['Login flow', 'lock'],
    ['Users', 'user'],
    ['Database', 'database'],
    ['Repo layer', 'database'],
    ['API routes', 'api'],
    ['Cron jobs', 'clock'],
    ['Billing', 'card'],
    ['Emails', 'mail'],
    ['Uploads', 'file'],
    ['Search', 'search'],
    ['CLI', 'terminal'],
    ['Settings', 'settings'],
    ['Dashboard UI', 'window'],
  ] as const)('guesses %s as %s', (name, icon) => {
    expect(featureIconName(feature(name))).toBe(icon);
  });

  it.each([
    'Build',
    'Guide',
    'Review',
    'Preview',
    'Status',
    'State',
    'Border',
    'Recorder',
    'Binary',
    'Rapid',
    'Approval',
    'Payload',
    'Authors',
    'Pagination',
    'Flowers',
  ])('does not mistake the word inside "%s" for a keyword', (name) => {
    expect(featureIconName(feature(name))).toBe('folder');
  });

  it.each([
    ['user-auth', 'lock'],
    ['orderHistory', 'card'],
    ['send_email', 'mail'],
    ['billing/invoices', 'card'],
    ['Notifications', 'mail'],
    ['Analytics', 'chart'],
    ['Migrations', 'database'],
    ['apiRoutes', 'api'],
    ['APIRoutes', 'api'],
    ['Stats', 'chart'],
    ['Preview UI', 'window'],
    ['weeklyReports', 'chart'],
    ['Reports', 'chart'],
    ['Authentication', 'lock'],
    ['Payments', 'card'],
    ['Repositories', 'database'],
    ['Repo', 'database'],
    ['dailyCron', 'clock'],
  ] as const)('reads %s as separate words and picks %s', (name, icon) => {
    expect(featureIconName(feature(name))).toBe(icon);
  });

  it('falls back to a folder', () => {
    expect(featureIconName(feature('Misc'))).toBe('folder');
  });

  it('always answers with a name from FEATURE_ICONS', () => {
    for (const name of ['Auth', 'xyz', 'Orders', 'Workflow', 'Metrics']) {
      expect(FEATURE_ICONS).toContain(featureIconName(feature(name)));
    }
  });
});
