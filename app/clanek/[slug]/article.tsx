'use client';

import { useState } from 'react';
import type { TextVersion } from '../../../lib/db/types';
import styles from './article.module.css';

type Photo = { src: string; width: number; height: number; alt: string; credit: string; creator: string | null;
  sourceUrl: string; license: string | null; licenseUrl: string | null; illustrationCaption?: string };
type Publisher = { name: string; url: string; byline: string | null };
type Translation = { languageName: string; original: TextVersion };

export default function Article({ photo, publisher, czech, translated, notice, fixture, date }: {
  photo: Photo; publisher: Publisher; czech: TextVersion; translated?: Translation; notice: string | null; fixture: boolean;
  date?: { iso: string; label: string };
}) {
  const [original, setOriginal] = useState(false);
  const version = original && translated ? translated.original : czech;
  const captions = version.captions.join(' · ');
  const separateSourceCaptions = Boolean(photo.illustrationCaption) && !fixture;
  return <main className={styles.main}>
    <article>
      <div className={styles.intro}>
        {fixture && <p className={styles.demo}>Fiktivní ukázkový článek</p>}
        <h1 lang={version.language}>{version.headline}</h1>
        {translated && <div className={styles.language} role="group" aria-label="Jazyk článku">
          <span>Jazyk článku:</span>{' '}
          <button type="button" aria-pressed={!original} onClick={() => setOriginal(false)}>Čeština</button>
          <span aria-hidden="true"> | </span>
          <button type="button" aria-pressed={original} onClick={() => setOriginal(true)}>Originál ({translated.languageName})</button>
        </div>}
        <p className={styles.attribution}>Vydavatel: {publisher.name}</p>
        {date && <p className={styles.attribution}>{publisher.byline && <>{publisher.byline} · </>}<time dateTime={date.iso}>{date.label}</time></p>}
        {notice && <p className={styles.notice}>{notice}</p>}
        <a className={styles.source} href={publisher.url}>Přejít na zdroj článku</a>
      </div>
      <figure className={styles.figure}>
        <div className={styles.imageFrame}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.src} width={photo.width} height={photo.height} alt={photo.alt} aria-describedby={photo.illustrationCaption ? 'article-photo-type' : undefined} />
          {photo.illustrationCaption && <span id="article-photo-type" className={styles.illustration}>{photo.illustrationCaption}</span>}
        </div>
        <figcaption>
          {captions && !separateSourceCaptions && <><span data-caption lang={version.language}>{captions}</span>{' '}</>}
          <span>Foto: <a href={photo.sourceUrl}>{photo.credit}</a></span>
          {!fixture && photo.creator && !photo.credit.includes(photo.creator) && <>{' · '}{photo.creator}</>}
          {!fixture && photo.license && <>{' · '}{photo.licenseUrl ? <a href={photo.licenseUrl}>{photo.license}</a> : photo.license}</>}
        </figcaption>
      </figure>
      <div lang={version.language}>
        <p className={styles.perex} data-perex>{version.perex}</p>
        <div className={styles.body} data-body>{version.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
      </div>
      {captions && separateSourceCaptions && <p className={styles.sourceCaptions}>
        <strong>Popisky fotografií ze zdrojového článku:</strong>{' '}
        <span data-caption lang={version.language}>{captions}</span>
      </p>}
    </article>
  </main>;
}
