'use client';

import { useState } from 'react';
import styles from './article.module.css';

type Version = { headline: string; perex: string; caption: string; body: string[] };
type Story = { image: { src: string; width: number; height: number; alt: string; credit: string; sourceUrl: string } };
type Translation = { language: string; languageName: string; publisher: string; sourceUrl: string; original: Version };

export default function Article({ story, czech, translated }: { story: Story; czech: Version; translated?: Translation }) {
  const [original, setOriginal] = useState(false);
  const version = original && translated ? translated.original : czech;
  return <main className={styles.main}>
    <article>
      <div className={styles.intro}>
        <p className={styles.demo}>Fiktivní ukázkový článek</p>
        <h1 lang={original ? translated?.language : 'cs'}>{version.headline}</h1>
        {translated && <div className={styles.language} role="group" aria-label="Jazyk článku">
          <span>Jazyk článku:</span>{' '}
          <button type="button" aria-pressed={!original} onClick={() => setOriginal(false)}>Čeština</button>
          <span aria-hidden="true"> | </span>
          <button type="button" aria-pressed={original} onClick={() => setOriginal(true)}>Originál ({translated.languageName})</button>
        </div>}
        <p className={styles.attribution}>Vydavatel: {translated?.publisher ?? 'Dobrovinky – ukázka'}</p>
        {translated && <p className={styles.notice}>Strojově asistovaný překlad do češtiny. Jde o fiktivní ukázku.</p>}
        <a className={styles.source} href={translated?.sourceUrl ?? 'https://example.com/demo'}>Přejít na zdroj článku</a>
      </div>
      <figure className={styles.figure}>
        {/* The source fixture supplies a stable local image and its attribution. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={story.image.src} width={story.image.width} height={story.image.height} alt={story.image.alt} />
        <figcaption><span data-caption lang={original ? translated?.language : 'cs'}>{version.caption}</span> <span>Foto: <a href={story.image.sourceUrl}>{story.image.credit}</a></span></figcaption>
      </figure>
      <div lang={original ? translated?.language : 'cs'}>
        <p className={styles.perex} data-perex>{version.perex}</p>
        <div className={styles.body} data-body>{version.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
      </div>
    </article>
  </main>;
}
