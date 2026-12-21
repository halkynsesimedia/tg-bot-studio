import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MODULES, MINI_APPS_DOCS_ENTRY } from '../modules';
import { lockKeys, lockPresets } from '../locks';
import english from '../../i18n/locales/modules.en.json';
import { articles } from '../../../../../website/articles';
import { groups, screens } from '../../../../../website/catalog';
import { guides } from '../../../../../website/guides';
import { deploymentGroups, deploymentHref } from '../../../../../website/deployment';

const website = new URL('../../../../../website/', import.meta.url);
const entries = [...MODULES, MINI_APPS_DOCS_ENTRY];
const keys = entries.map(({ key }) => key);
const ids = screens.map(({ id }) => id);
const topics = deploymentGroups.flatMap(({ topics }) => [...topics].map(([slug]) => slug));

test('Pages has a complete guide for each Studio module and reachable related content', () => {
  expect(Object.keys(articles).sort()).toEqual([...keys].sort());
  for (const key of keys) {
    const article = articles[key];
    expect(english).toHaveProperty(key);
    for (const section of [
      article.prerequisites,
      article.example,
      ...article.setup,
      ...article.operation,
      ...article.troubleshooting,
    ])
      expect(section.trim().length).toBeGreaterThan(0);
    for (const list of [article.setup, article.operation, article.troubleshooting, article.related])
      expect(list.length).toBeGreaterThan(0);
    for (const other of article.related) expect(keys).toContain(other);
    for (const id of [key === 'mini-apps' ? 'mini-studio' : key, ...(article.extraScreens ?? [])])
      expect(ids).toContain(id);
  }
});

test('Every screen has a preview, full image and gallery category', () => {
  expect(new Set(ids).size).toBe(ids.length);
  for (const { id, group } of screens) {
    expect(groups).toHaveProperty(group);
    for (const file of [id + '.jpg', 'preview/' + id + '.webp']) {
      expect(existsSync(new URL('public/screens/' + file, website)), file).toBe(true);
    }
  }
});

test('Task guides link to registered modules and screenshots', () => {
  expect(new Set(guides.map((g) => g.id)).size).toBe(guides.length);
  for (const { sections } of guides)
    for (const step of sections) {
      if ('screen' in step && step.screen) expect(ids).toContain(step.screen);
      if ('modules' in step) for (const key of step.modules ?? []) expect(keys).toContain(key);
    }
});

test('Deployment articles match the navigation and their internal links resolve', () => {
  const folder = new URL('deployment/', website);
  expect(
    readdirSync(folder)
      .filter((file) => file.endsWith('.md'))
      .sort(),
  ).toEqual(topics.map((id) => id + '.md').sort());
  const hrefs = [
    '#screens',
    '#modules',
    '#releases',
    ...guides.map((g) => '#guide/' + g.id),
    ...topics.map(deploymentHref),
    ...keys.map((key) => '#modules/' + key),
    ...ids.map((id) => '#screen/' + id),
  ];
  for (const topic of topics) {
    const markdown = readFileSync(new URL(topic + '.md', folder), 'utf8');
    for (const [, href] of markdown.matchAll(/\]\((#[^)]+)\)/g))
      expect(hrefs, topic).toContain(href);
  }
});

test('The lock reference has labels for all supported codes and presets', () => {
  for (const key of lockKeys) expect(english.locks.types[key].trim()).not.toBe('');
  for (const preset of Object.keys(lockPresets))
    expect(english.locks.picker).toHaveProperty(preset);
});
