import type { PublicJoke } from '../lib/db/types';
import styles from './joke-card.module.css';

function sourceUrl(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null;
  } catch { return null; }
}

export function JokeCard({ joke }: { joke?: PublicJoke | null }) {
  if (!joke || typeof joke.text !== 'string' || !joke.text.trim() || /[\r\n]/.test(joke.text) || !joke.label?.trim()) return null;
  const href = sourceUrl(joke.attributionUrl);
  if (!href) return null;
  const fixture = joke.id.startsWith('g2-fixture:');
  return <aside className={styles.card} data-joke-card aria-label={fixture ? 'Ukázkový vtip' : 'Vtip'}>
    <span className={styles.label}>{fixture ? 'Vtip · ukázka' : 'Vtip'}</span>
    <p className={styles.text} data-joke-text>{joke.text}</p>
    <a className={styles.source} href={href}>Zdroj: {joke.label}</a>
  </aside>;
}
