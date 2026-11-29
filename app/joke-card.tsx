import styles from './joke-card.module.css';

export type PrototypeJoke = { text: string; source_page: string };

// These two source fixtures are a static prototype, not an approved production pool.
export function JokeCard({ joke }: { joke?: PrototypeJoke | null }) {
  if (!joke || typeof joke.text !== 'string' || !joke.text.trim() || /[\r\n]/.test(joke.text) || typeof joke.source_page !== 'string' || !/^https:\/\/www\.alik\.cz\/v\/kratke(?:\/2)?$/.test(joke.source_page)) return null;
  return <aside className={styles.card} data-joke-card aria-label="Ukázkový vtip">
    <span className={styles.label}>Vtip · ukázka</span>
    <p className={styles.text} data-joke-text>{joke.text}</p>
    <a className={styles.source} href={joke.source_page}>Zdroj: Alík.cz</a>
  </aside>;
}
