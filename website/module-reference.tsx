import { useEffect, useId, useRef, useState, type Ref } from 'react';
import {
  MODULES,
  MINI_APPS_DOCS_ENTRY,
  type ModuleEntry,
} from '../src/client/src/registry/modules';
import { groupFeatures, matchesFeature } from '../src/client/src/registry/featureNavigation';
import english from '../src/client/src/i18n/locales/modules.en.json';
import { groups, screens } from './catalog';
import { articles } from './articles';
import { lockKeys, lockPresets } from '../src/client/src/registry/locks';
import { guides } from './guides';
import { deploymentGroups, deploymentHref } from './deployment';
import { ScreenshotButton } from './screenshot-viewer';

type EnglishEntry = {
  name?: string;
  description?: string;
  searchTerms?: string;
  fields?: Record<string, { label?: string; help?: string }>;
};

const labels: Record<string, EnglishEntry> = english;
const entries = [...MODULES, MINI_APPS_DOCS_ENTRY].map((entry) => {
  const text = labels[entry.key];
  return {
    ...entry,
    name: text?.name ?? entry.name,
    description: text?.description ?? entry.description,
    searchTerms: text?.searchTerms ?? entry.name,
  };
});
const moduleGroups = groupFeatures(entries);

export const moduleTitle = (key: string) => entries.find((entry) => entry.key === key)?.name;
export const moduleHref = (key: string) => '#modules/' + key;
export const hasModuleGuide = (key: string) => Object.hasOwn(articles, key);

interface DocsLocation {
  current: string;
  moduleKey?: string;
}

function DocsLinks({
  current,
  moduleKey,
  navRef,
  onNavigate,
}: DocsLocation & { navRef: Ref<HTMLElement>; onNavigate?: () => void }) {
  return (
    <nav className="docs-nav" aria-label="Documentation" ref={navRef}>
      {guides.map((guide) => (
        <div key={guide.id} className={guide.id === 'deploy' ? 'docs-module-tree' : undefined}>
          <a
            href={'#guide/' + guide.id}
            aria-current={guide.id === current ? 'page' : undefined}
            onClick={onNavigate}
          >
            {guide.title}
          </a>
          {guide.id === 'deploy' &&
            deploymentGroups.map(({ title, topics }) => (
              <details
                key={title}
                open={current === 'deploy' || topics.some(([slug]) => current === 'deploy/' + slug)}
              >
                <summary>{title}</summary>
                <ul>
                  {topics.map(([slug, name]) => (
                    <li key={slug}>
                      <a
                        href={deploymentHref(slug)}
                        aria-current={current === 'deploy/' + slug ? 'page' : undefined}
                        onClick={onNavigate}
                      >
                        {name}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
        </div>
      ))}
      <div className="docs-module-tree">
        <a
          href="#modules"
          aria-current={current === 'modules' && !moduleKey ? 'page' : undefined}
          onClick={onNavigate}
        >
          Module reference
        </a>
        {moduleGroups.map(([group, modules]) => {
          const active = modules.some((module) => module.key === moduleKey);
          return (
            <details key={group} open={active}>
              <summary>{groups[group]}</summary>
              <ul>
                {modules.map(({ key, name }) => (
                  <li key={key}>
                    <a
                      href={moduleHref(key)}
                      aria-current={key === moduleKey ? 'page' : undefined}
                      onClick={onNavigate}
                    >
                      {name}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </nav>
  );
}

function revealCurrent(nav: HTMLElement | null) {
  const active = nav?.querySelector('[aria-current="page"]');
  if (!nav || !active || !nav.clientHeight) return;
  const panel = nav.getBoundingClientRect();
  const link = active.getBoundingClientRect();
  const inset = 8;
  if (link.top < panel.top + inset) {
    nav.scrollTop += link.top - panel.top - inset;
  } else if (link.bottom > panel.bottom - inset) {
    nav.scrollTop += link.bottom - panel.bottom + inset;
  }
}

export function DocsNav({
  back,
  ...location
}: DocsLocation & { back: { href: string; label: string } }) {
  const desktopNav = useRef<HTMLElement>(null);
  const mobileNav = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const drawerId = useId();
  const closeDrawer = () => drawer.current?.close();

  useEffect(() => {
    revealCurrent(desktopNav.current);
    const compact = window.matchMedia('(max-width: 740px)');
    function onResize() {
      if (compact.matches) return;
      drawer.current?.close();
      revealCurrent(desktopNav.current);
    }
    compact.addEventListener('change', onResize);
    return () => compact.removeEventListener('change', onResize);
  }, []);

  return (
    <>
      <div className="docs-toolbar">
        <a className="docs-parent" href={back.href}>
          <span aria-hidden="true">‹</span> {back.label}
        </a>
        <button
          type="button"
          aria-label="Browse documentation"
          aria-haspopup="dialog"
          aria-controls={drawerId}
          className="docs-menu-trigger"
          onClick={(event) => {
            const menu = drawer.current;
            if (!menu) return;
            const button = event.currentTarget.getBoundingClientRect();
            menu.style.setProperty('--docs-menu-top', button.bottom + 4 + 'px');
            menu.showModal();
            revealCurrent(mobileNav.current);
          }}
        >
          Contents <span className="docs-caret" aria-hidden="true" />
        </button>
        <dialog
          ref={drawer}
          id={drawerId}
          aria-labelledby={titleId}
          className="docs-drawer"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeDrawer();
          }}
        >
          <div className="docs-drawer-header">
            <strong id={titleId}>Documentation</strong>
            <button
              type="button"
              aria-label="Close documentation menu"
              autoFocus
              onClick={closeDrawer}
            >
              ×
            </button>
          </div>
          <DocsLinks {...location} navRef={mobileNav} onNavigate={closeDrawer} />
        </dialog>
      </div>
      <aside className="docs-sidebar">
        <div className="docs-sidebar-panel">
          <strong>Documentation</strong>
          <DocsLinks {...location} navRef={desktopNav} />
        </div>
      </aside>
    </>
  );
}

export function ModuleIndex() {
  const [query, setQuery] = useState<string>(() => history.state?.moduleQuery ?? '');
  useEffect(() => {
    history.replaceState({ ...history.state, moduleQuery: query }, '');
  }, [query]);
  const filtered = entries.filter((entry) => matchesFeature(entry, query));
  return (
    <section className="inside">
      <div className="columns">
        <DocsNav current="modules" back={{ href: '#guide/start', label: 'Documentation' }} />
        <article className="module-reference">
          <h1>Module reference</h1>
          <p className="doc-intro">
            Setup, settings and examples for each Studio module, Mini App Studio and the AI member
            profiles editor.
          </p>
          <label className="module-search">
            Find a module
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <p className="count" role="status">
            {filtered.length} of {entries.length} guides
          </p>
          {groupFeatures(filtered).map(([group, modules]) => (
            <section className="step" key={group}>
              <h2>{groups[group]}</h2>
              <ul className="module-index">
                {modules.map((entry) => (
                  <li key={entry.key}>
                    <a href={moduleHref(entry.key)}>{entry.name}</a>
                    <p>{entry.description}</p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {filtered.length === 0 && (
            <button type="button" onClick={() => setQuery('')}>
              Clear search
            </button>
          )}
        </article>
      </div>
    </section>
  );
}

type Field =
  | NonNullable<ModuleEntry['configFields']>[number]
  | NonNullable<ModuleEntry['crud']>['formFields'][number];

function LockReference() {
  const { picker, types } = english.locks;
  return (
    <section className="step">
      <h2>Ready-made selections</h2>
      <ul>
        {Object.entries(lockPresets).map(([key, values]) => (
          <li key={key}>
            <strong>{picker[key as keyof typeof lockPresets]}</strong> —{' '}
            {values.map((value) => types[value]).join(', ')}
          </li>
        ))}
      </ul>
      <p>{picker.files}</p>
      <details className="lock-reference">
        <summary>All {lockKeys.length} lock types and command codes</summary>
        <p>
          Use a code after /lock or /unlock. Take care with <code>all</code>. {picker.all}
        </p>
        <dl className="module-fields">
          {lockKeys.map((code) => (
            <div key={code}>
              <dt>{types[code]}</dt>
              <dd>
                <code>{code}</code>
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}

function Fields({
  title,
  moduleKey,
  fields,
}: {
  title: string;
  moduleKey: string;
  fields?: Field[];
}) {
  if (!fields?.length) return null;
  return (
    <section className="step">
      <h2>{title}</h2>
      <dl className="module-fields">
        {fields.map((field) => {
          const text = labels[moduleKey]?.fields?.[field.key];
          const help = text?.help ?? field.help;
          return (
            <div key={field.key}>
              <dt>{text?.label ?? field.label}</dt>
              <dd>
                {help && <p>{help}</p>}
                <code>{field.key}</code>
                {field.options?.length ? (
                  <span className="field-options"> {field.options.join(' · ')}</span>
                ) : null}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

const references: Record<string, { href: string; title: string }> = {
  bot2bot: {
    href: 'https://core.telegram.org/bots/api#setmysettings',
    title: 'Telegram’s bot communication settings',
  },
  'vip-subs': {
    href: 'https://core.telegram.org/bots/api#createchatsubscriptioninvitelink',
    title: 'Telegram’s subscription invite link requirements',
  },
  'paid-media': {
    href: 'https://core.telegram.org/bots/api#sendpaidmedia',
    title: 'Telegram’s paid media requirements',
  },
  'mini-apps': {
    href: 'https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app',
    title: 'Telegram’s Mini App launch validation',
  },
  'group-moderation': {
    href: 'https://core.telegram.org/bots/api#deletemessage',
    title: 'Telegram’s message deletion limits',
  },
};

export function ModulePage({ moduleKey }: { moduleKey: string }) {
  const entry = entries.find((item) => item.key === moduleKey);
  const article = articles[moduleKey];
  if (!entry || !hasModuleGuide(moduleKey)) {
    return (
      <section className="inside">
        <h1>Module guide not found</h1>
        <a href="#modules">Browse the module reference</a>
      </section>
    );
  }
  const mainScreen = entry.key === 'mini-apps' ? 'mini-studio' : entry.key;
  const preview = screens.find((screen) => screen.id === mainScreen);
  const reference = references[moduleKey];
  const gallery = [mainScreen, ...(article.extraScreens ?? [])];
  return (
    <section className="inside">
      <div className="columns">
        <DocsNav
          current="modules"
          moduleKey={moduleKey}
          back={{ href: '#modules', label: 'Module reference' }}
        />
        <article className="module-reference">
          <h1>{entry.name}</h1>
          <p className="doc-intro">{entry.description}</p>
          <section className="step">
            <h2>Before you start</h2>
            <p>{article.prerequisites}</p>
          </section>
          <section className="step">
            <h2>Setup</h2>
            <ol>
              {article.setup.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
          <section className="step">
            <h2>How it works</h2>
            {article.operation.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </section>
          {entry.key === 'locks' && <LockReference />}
          <Fields title="Module settings" moduleKey={entry.key} fields={entry.configFields} />
          <Fields title="Editor fields" moduleKey={entry.key} fields={entry.crud?.formFields} />
          <section className="step">
            <h2>Example</h2>
            <p>{article.example}</p>
          </section>
          <section className="step">
            <h2>Troubleshooting</h2>
            <ul>
              {article.troubleshooting.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            {reference && (
              <p>
                <a href={reference.href}>{reference.title} ↗</a>
              </p>
            )}
          </section>
          <section className="step">
            <h2>Screenshots</h2>
            {preview && <ScreenshotButton image={preview} className="module-preview" preview />}
            <ul className="module-links">
              {gallery.map((id) => (
                <li key={id}>
                  <a href={'#screen/' + id}>{screens.find((screen) => screen.id === id)?.title}</a>
                </li>
              ))}
            </ul>
          </section>
          <section className="step">
            <h2>Related modules</h2>
            <ul className="module-links">
              {article.related.map((key) => (
                <li key={key}>
                  <a href={moduleHref(key)}>{moduleTitle(key)}</a>
                </li>
              ))}
            </ul>
          </section>
        </article>
      </div>
    </section>
  );
}
