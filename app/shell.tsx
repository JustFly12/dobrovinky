'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PublicCategory } from '../lib/db/types';
import styles from './shell.module.css';

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;
const href = (id: string) => `/kategorie/${id}`;

type NavTopic = PublicCategory & { children: NavTopic[] };

export function Header({ categories }: { categories: NavTopic[] }) {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const trigger = useRef<HTMLButtonElement>(null);
  const brand = useRef<HTMLAnchorElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const covered = [...document.querySelectorAll<HTMLElement>('main, footer')];
    const previousOverflow = document.body.style.overflow;
    covered.forEach(element => { element.inert = true; });
    document.body.style.overflow = 'hidden';
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); return; }
      if (event.key !== 'Tab') return;
      const items = [trigger.current, brand.current, ...Array.from(panel.current?.querySelectorAll<HTMLElement>('a, button') ?? [])].filter((item): item is HTMLElement => !!item);
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      covered.forEach(element => { element.inert = false; });
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function renderTopic(category: NavTopic) {
    const isExpanded = expanded.includes(category.id);
    return <li key={category.id}>
      <div className={styles.row}>
        <a href={href(category.slug)} onClick={() => setOpen(false)}>{category.label}</a>
        {category.children.length > 0 && <button className={styles.branch} aria-label={`${isExpanded ? 'Sbalit' : 'Rozbalit'} ${category.label}`} aria-expanded={isExpanded} onClick={() => setExpanded(current => isExpanded ? current.filter(id => id !== category.id) : [...current, category.id])}><span aria-hidden="true" className={isExpanded ? styles.chevronUp : styles.chevron} /></button>}
      </div>
      {isExpanded && <ul className={styles.submenu}>{category.children.map(child => child.children.length ? renderTopic(child) : <li className={styles.row} key={child.id}><a href={href(child.slug)} onClick={() => setOpen(false)}>{child.label}</a></li>)}</ul>}
    </li>;
  }

  return <>
    <header className={styles.header}>
      <button ref={trigger} disabled={!hydrated} className={styles.menuButton} aria-label={open ? 'Zavřít hlavní menu' : 'Otevřít hlavní menu'} aria-expanded={open} aria-controls="main-menu" onClick={() => setOpen(!open)}>
        <span aria-hidden="true" className={open ? styles.closeIcon : styles.menuIcon} />
      </button>
      {/* A document navigation rechecks publication state. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a ref={brand} className={styles.brand} href="/" aria-label="Dobrovinky — úvod" onClick={() => setOpen(false)}><span>Dobrovinky</span></a>
      <span className={styles.tagline}>Dobré zprávy.<br />Lepší den.</span>
    </header>
    <nav ref={panel} id="main-menu" aria-label="Hlavní menu" className={styles.panel} hidden={!open}>
      <ul className={styles.menuList}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <li className={`${styles.row} ${styles.selected}`}><a href="/" onClick={() => setOpen(false)}>Dobrovinky</a></li>
        {categories.map(renderTopic)}
      </ul>
    </nav>
  </>;
}

export function Footer({ allTopics }: { allTopics: PublicCategory[] }) {
  return <footer className={styles.footer}>
    {allTopics.length > 0 && <><nav aria-label="Kategorie v zápatí" className={styles.footerGrid}>
      {allTopics.map(link => <a key={link.id} href={href(link.slug)}>{link.label}</a>)}
    </nav>
    <section className={styles.footerTopics} aria-label="Témata">
      <div className={styles.topicColumns}>
        <div><h2>Příroda a svět</h2>{allTopics.slice(0, 6).map(topic => <a key={topic.id} href={href(topic.slug)}>{topic.label}</a>)}</div>
        {allTopics.length > 6 && <div><h2>Objevování</h2>{allTopics.slice(6, 12).map(topic => <a key={topic.id} href={href(topic.slug)}>{topic.label}</a>)}</div>}
      </div>
      {allTopics.length > 12 && <div className={styles.topicGroup}><h2>Další témata</h2>{allTopics.slice(12).map(topic => <a key={topic.id} href={href(topic.slug)}>{topic.label}</a>)}</div>}
    </section></>}
    <section className={styles.footerLegal} aria-label="O Dobrovinkách">
      <p>O Dobrovinkách</p><p>Soukromý projekt pro dobré zprávy.</p>
      <p className={styles.copyright} data-copyright>Dobrovinky<br />Dobré zprávy. Lepší den.<br />Soukromý projekt.</p>
    </section>
  </footer>;
}
