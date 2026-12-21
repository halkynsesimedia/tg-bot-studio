import React, { lazy, Suspense, useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

import { groups, screens, type Screen } from './catalog';
import { guides } from './guides';
import { deploymentGroups, deploymentHref, deploymentTopic } from './deployment';
import {
  DocsNav,
  ModuleIndex,
  ModulePage,
  hasModuleGuide,
  moduleHref,
  moduleTitle,
} from './module-reference';
import { ScreenshotButton, ScreenshotViewer, screenshotUrl } from './screenshot-viewer';
import { ReleaseArchive, ReleaseArticle, Releases } from './releases';
import './style.css';

const DeploymentArticle = lazy(() => import('./deployment-article'));

const repo = 'https://github.com/sametcn99/tg-bot-studio';
const screenLink = (id: string) => '#screen/' + id;
const getRoute = () => location.hash.slice(1) || 'home';

function Header({ route }: { route: string }) {
  const [dark, setDark] = useState(() => localStorage.getItem('guide-theme') === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('guide-theme', dark ? 'dark' : 'light');
  }, [dark]);
  return (
    <header className="mast">
      <nav aria-label="Primary">
        {[
          ['home', 'Home'],
          ['guide/start', 'Docs'],
          ['screens', 'Screens'],
        ].map(([to, label]) => (
          <a
            key={to}
            aria-current={
              (
                to === 'guide/start'
                  ? route.startsWith('guide/') ||
                    route === 'modules' ||
                    route.startsWith('modules/')
                  : to === 'screens'
                    ? route === 'screens' || route.startsWith('screen/')
                    : route === to
              )
                ? 'page'
                : undefined
            }
            href={'#' + to}
          >
            {label}
          </a>
        ))}
        <a className="repo" href={repo}>
          GitHub ↗
        </a>
        <button
          aria-label={dark ? 'Use light theme' : 'Use dark theme'}
          title={dark ? 'Use light theme' : 'Use dark theme'}
          onClick={() => setDark(!dark)}
        >
          {dark ? '☀' : '☾'}
        </button>
      </nav>
    </header>
  );
}
function Devices({ kind, ids }: { kind: string; ids: string[] }) {
  return (
    <div className={'devices ' + kind}>
      {ids.map((id) => {
        const screen = screens.find((item) => item.id === id);
        return (
          screen && (
            <ScreenshotButton image={screen} className="device" key={id} preview={!screen.mobile} />
          )
        );
      })}
    </div>
  );
}
function Home() {
  return (
    <>
      <section className="intro">
        <div className="identity">
          <span className="studio-mark" aria-hidden="true">
            TS
          </span>
          <h1>Telegram Bot Studio</h1>
          <p>Self-hosted bot and Mini App management</p>
        </div>
        <Releases repo={repo} />
      </section>
      <div className="platforms">
        <div>
          <Devices kind="phones" ids={['app-spin', 'app-profile']} />
          <a href={screenLink('app-profile')}>
            <i className="mobile-icon" aria-hidden="true" />
            Member <b>Mini Apps</b>
          </a>
        </div>
        <div>
          <Devices kind="tablet" ids={['flow-canvas', 'operator']} />
          <a href={screenLink('operator')}>
            <i className="mobile-icon" aria-hidden="true" />
            Studio for <b>operators</b>
          </a>
        </div>
      </div>
      <div className="desktop-link">
        <Devices kind="desktops" ids={['dashboard', 'flows']} />
        <a href={screenLink('dashboard')}>
          Studio for <b>desktop browsers</b>
        </a>
      </div>
      <section className="home-docs">
        <h2>
          <a href="#guide/start">Documentation</a>
        </h2>
        <div className="article-grid">
          {guides.map((g) => (
            <a href={'#guide/' + g.id} key={g.id}>
              <strong>{g.title}</strong>
              <p>{g.intro}</p>
            </a>
          ))}
          <a href="#modules">
            <strong>Module reference</strong>
            <p>Browse all module guides, settings and examples.</p>
          </a>
        </div>
      </section>
      <section className="home-docs">
        <h2>
          <a href="#screens">Inside the Studio</a>
        </h2>
        <div className="featured">
          {['fleet', 'flow-canvas', 'mini-shop'].map((id) => (
            <Card key={id} screen={screens.find((s) => s.id === id)!} />
          ))}
        </div>
        <a className="more" href="#screens">
          Browse all {screens.length} screens ›
        </a>
      </section>
    </>
  );
}
function Card({ screen }: { screen: Screen }) {
  return (
    <div className={'card ' + (screen.mobile ? 'phone' : '')}>
      <ScreenshotButton image={screen} className="thumb" preview />
      <a className="card-title" href={screenLink(screen.id)}>
        {screen.title}
      </a>
      <div className="card-meta">{groups[screen.group]}</div>
    </div>
  );
}
function Index() {
  const [query, setQuery] = useState<string>(() => history.state?.screenQuery ?? '');
  const [group, setGroup] = useState<string>(() => history.state?.screenGroup ?? 'all');
  useEffect(() => {
    history.replaceState({ ...history.state, screenQuery: query, screenGroup: group }, '');
  }, [query, group]);
  const filtered = screens.filter(
    (s) =>
      (group === 'all' || s.group === group) &&
      (s.title + ' ' + s.description + ' ' + groups[s.group])
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="inside screen-index">
      <a className="back" href="#home">
        ← Overview
      </a>
      <h1>Screen gallery</h1>
      <p className="lede">
        Explore the Studio with a fictional workshop community. Open a screen for its full capture
        and operating notes.
      </p>
      <div className="filters">
        <label>
          Find a screen
          <input
            type="search"
            placeholder="Search by feature or task"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          Collection
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="all">All collections</option>
            {Object.entries(groups).map(([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="count" role="status">
        {filtered.length} {filtered.length === 1 ? 'screen' : 'screens'}
      </p>
      <div className="featured">
        {filtered.map((screen) => (
          <Card key={screen.id} screen={screen} />
        ))}
      </div>
      {!filtered.length && (
        <p>
          No screens match this search.{' '}
          <button
            onClick={() => {
              setGroup('all');
              setQuery('');
            }}
          >
            Clear filters
          </button>
        </p>
      )}
    </section>
  );
}
function Guide({ id, topic }: { id: string; topic?: string }) {
  const guide = guides.find((g) => g.id === id);
  const deployment = id === 'deploy' ? deploymentTopic(topic) : undefined;
  if (!guide || (topic && !deployment)) return <Missing />;
  return (
    <section className="inside">
      <div className="columns">
        <DocsNav
          current={deployment ? id + '/' + deployment[0] : id}
          back={
            deployment
              ? { href: '#guide/deploy', label: guide.title }
              : { href: '#home', label: 'Home' }
          }
        />
        <article>
          {deployment && (
            <a className="deployment-parent" href="#guide/deploy">
              ‹ Deploy &amp; maintain
            </a>
          )}
          <h1>{deployment?.[1] ?? guide.title}</h1>
          <p className="doc-intro">{deployment?.[2] ?? guide.intro}</p>
          {deployment ? (
            <Suspense fallback={<p role="status">Loading guide…</p>}>
              <DeploymentArticle topic={deployment[0]} />
            </Suspense>
          ) : (
            id === 'deploy' && (
              <>
                <p>
                  Production serves the dashboard, API and Mini Apps from one process. Use one
                  instance, persistent storage for SQLite and its companion files, and a public
                  HTTPS origin for features opened through Telegram.
                </p>
                {deploymentGroups.map(({ title, topics }) => (
                  <section className="step" key={title}>
                    <h2>{title}</h2>
                    <ul className="module-index">
                      {topics.map(([slug, name, description]) => (
                        <li key={slug}>
                          <a href={deploymentHref(slug)}>{name}</a>
                          <p>{description}</p>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </>
            )
          )}
          {guide.sections.map((s) => (
            <section className="step" key={s.title}>
              <h2>{s.title}</h2>
              <p>{s.text}</p>
              {'code' in s && (
                <pre>
                  <code>{s.code}</code>
                </pre>
              )}
              {s.modules && (
                <ul className="module-links">
                  {s.modules.map((key) => (
                    <li key={key}>
                      <a href={moduleHref(key)}>{moduleTitle(key)}</a>
                    </li>
                  ))}
                </ul>
              )}
              {'screen' in s && s.screen && (
                <a className="text-link" href={screenLink(s.screen)}>
                  See the screen ↗
                </a>
              )}
            </section>
          ))}
        </article>
      </div>
    </section>
  );
}
function Detail({ s }: { s: Screen }) {
  const group = screens.filter((x) => x.group === s.group);
  const next = group[(group.indexOf(s) + 1) % group.length];
  return (
    <section className="inside">
      <a className="back" href="#screens">
        ← Screen index
      </a>
      <div className="eyebrow">{groups[s.group]}</div>
      <h1>{s.title}</h1>
      <p className="lede">{s.description}</p>
      <figure className={'capture ' + (s.mobile ? 'portrait' : '')}>
        <ScreenshotButton image={s} />
        <figcaption>
          English interface · Sample workspace
          <a href={screenshotUrl(s.id)} target="_blank" rel="noreferrer">
            Full resolution ↗
          </a>
        </figcaption>
      </figure>
      {hasModuleGuide(s.id === 'mini-studio' ? 'mini-apps' : s.id) && (
        <p>
          <a href={moduleHref(s.id === 'mini-studio' ? 'mini-apps' : s.id)}>
            Read the module guide →
          </a>
        </p>
      )}
      <a className="text-link" href={screenLink(next.id)}>
        Next in {groups[s.group]} · {next.title} →
      </a>
    </section>
  );
}
function Missing() {
  return (
    <section className="inside">
      <h1>Page not found.</h1>
      <a href="#screens">Browse the screen index →</a>
    </section>
  );
}
function decodeReleaseTag(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function App() {
  const [route, setRoute] = useState(getRoute);
  useEffect(() => {
    const update = () => setRoute(getRoute());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const [pathname, search] = route.split('?');
  const [kind, id, topic] = pathname.split('/');
  const releaseTag = kind === 'releases' && id ? decodeReleaseTag(id) : undefined;
  const page = Number(new URLSearchParams(search).get('page'));
  const archivePage = Number.isSafeInteger(page) && page >= 1 ? page : 1;
  const screen = screens.find((s) => s.id === id);
  useEffect(() => {
    const titles: Record<string, string | undefined> = {
      home: 'Home',
      screens: 'Screen gallery',
      screen: screen?.title,
      guide: topic
        ? id === 'deploy'
          ? deploymentTopic(topic)?.[1]
          : undefined
        : guides.find((guide) => guide.id === id)?.title,
      modules: id ? moduleTitle(id) : 'Module reference',
      releases: releaseTag ?? 'Studio releases',
    };
    document.title = (titles[kind] ?? 'Page not found') + ' · Telegram Bot Studio';
    window.scrollTo(0, 0);
  }, [route, kind, id, topic, screen, releaseTag]);
  return (
    <>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          document.querySelector<HTMLElement>('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <Header route={route} />
      <main id="content" tabIndex={-1}>
        <ScreenshotViewer key={route}>
          {kind === 'home' ? (
            <Home />
          ) : kind === 'screens' ? (
            <Index />
          ) : kind === 'guide' ? (
            <Guide id={id} topic={topic} />
          ) : kind === 'releases' ? (
            releaseTag ? (
              <ReleaseArticle repo={repo} tag={releaseTag} />
            ) : (
              <ReleaseArchive repo={repo} page={archivePage} />
            )
          ) : kind === 'modules' ? (
            id ? (
              <ModulePage moduleKey={id} />
            ) : (
              <ModuleIndex />
            )
          ) : kind === 'screen' && screen ? (
            <Detail s={screen} />
          ) : (
            <Missing />
          )}
        </ScreenshotViewer>
      </main>
      <footer>
        <div>
          <strong>Telegram Bot Studio</strong>
          <p>
            An unofficial, independent open-source project for managing Telegram bots and Mini Apps.
          </p>
        </div>
        <div>
          <strong>Documentation</strong>
          <a href="#guide/start">Getting started</a>
          <a href="#guide/deploy">Deployment</a>
          <a href="#modules">Module reference</a>
        </div>
        <div>
          <strong>Application</strong>
          <a href="#screens">Screen gallery</a>
          <a href="#guide/access">Operator access</a>
        </div>
        <div>
          <strong>Project</strong>
          <a href={repo}>GitHub</a>
          <a href="#releases">Releases</a>
        </div>
      </footer>
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
