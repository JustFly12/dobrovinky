'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { allTopics, categories } from './categories';
import styles from './shell.module.css';

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;
const href = (id: string) => `/kategorie/${id}`;

export function Header() {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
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

  return <>
    <header className={styles.header}>
      <button ref={trigger} disabled={!hydrated} className={styles.menuButton} aria-label={open ? 'Zavřít hlavní menu' : 'Otevřít hlavní menu'} aria-expanded={open} aria-controls="main-menu" onClick={() => setOpen(!open)}>
        <span aria-hidden="true" className={open ? styles.closeIcon : styles.menuIcon} />
      </button>
      <Link ref={brand} className={styles.brand} href="/" aria-label="Dobrovinky — úvod" onClick={() => setOpen(false)}><span>Dobrovinky</span></Link>
      <span className={styles.tagline}>Dobré zprávy.<br />Lepší den.</span>
    </header>
    <nav ref={panel} id="main-menu" aria-label="Hlavní menu" className={styles.panel} hidden={!open}>
      <ul className={styles.menuList}>
        <li className={`${styles.row} ${styles.selected}`}><Link href="/" onClick={() => setOpen(false)}>Dobrovinky</Link></li>
        {categories.map(category => <li key={category.id}>
          <div className={styles.row}>
            <a href={href(category.id)} onClick={() => setOpen(false)}>{category.label}</a>
            {category.children && <button className={styles.branch} aria-label={`${expanded ? 'Sbalit' : 'Rozbalit'} ${category.label}`} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><span aria-hidden="true" className={expanded ? styles.chevronUp : styles.chevron} /></button>}
          </div>
          {category.children && expanded && <ul className={styles.submenu}>{category.children.map(child => <li className={styles.row} key={child.id}><a href={href(child.id)} onClick={() => setOpen(false)}>{child.label}</a></li>)}</ul>}
        </li>)}
      </ul>
    </nav>
  </>;
}

export function Footer() {
  return <footer className={styles.footer}>
    <nav aria-label="Kategorie v zápatí" className={styles.footerGrid}>
      {allTopics.map(link => <a key={link.id} href={href(link.id)}>{link.label}</a>)}
    </nav>
    <section className={styles.footerTopics} aria-label="Témata">
      <div className={styles.topicColumns}>
        <div><h2>Příroda a svět</h2>{allTopics.slice(0, 6).map(topic => <a key={topic.id} href={href(topic.id)}>{topic.label}</a>)}</div>
        <div><h2>Objevování</h2>{allTopics.slice(6, 12).map(topic => <a key={topic.id} href={href(topic.id)}>{topic.label}</a>)}</div>
      </div>
      <div className={styles.topicGroup}><h2>Další témata</h2>{allTopics.slice(12).map(topic => <a key={topic.id} href={href(topic.id)}>{topic.label}</a>)}</div>
    </section>
    <section className={styles.footerLegal} aria-label="O Dobrovinkách">
      <p>O Dobrovinkách</p><p>Soukromý projekt pro dobré zprávy.</p>
      <p className={styles.copyright} data-copyright>Dobrovinky<br />Dobré zprávy. Lepší den.<br />Soukromý projekt.</p>
    </section>
  </footer>;
}
