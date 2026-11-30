import { maxReasonLength, type Rating } from "./ratings";
import type { TasteEstimate, TasteProfile } from "./profile";
import type { Story } from "./story";

const scores = ["Bad", "Poor", "Weak", "Good", "Great", "Amazing"] as const;

function html(value: string | number) {
  const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/gu, character => escapes[character]);
}

function plural(count: number, singular: string, pluralName = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralName}`;
}

function date(value: string, withTime = false) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", ...(withTime ? { timeStyle: "short" } : {}), timeZone: "Europe/Prague",
  }).format(new Date(value));
}

function layout(title: string, active: "review" | "rated" | "profile" | null, content: string) {
  const tabs = [["review", "Review"], ["rated", "Ratings"], ["profile", "Taste profile"]];
  const navigation = tabs.map(([id, label]) => (
    `<a href="/${id}"${active === id ? ' aria-current="page"' : ""}>${label}</a>`
  )).join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${html(title)} · Dobrovinky Editorial</title>
  <link rel="stylesheet" href="/review.css">
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="identity">
      <a href="/review" class="brand">Dobrovinky<span>.</span></a>
      <span class="section-name">Editorial review</span>
    </div>
    <nav aria-label="Editorial review">${navigation}</nav>
  </header>
  <main id="main" class="page">${content}</main>
</body>
</html>`;
}

export function errorPage(title: string, message: string, href = "/review") {
  return layout(title, null, `<section class="panel empty">
    <h1>${html(title)}</h1><p>${html(message)}</p>
    <a class="action" href="${html(href)}">Back to review</a>
  </section>`);
}

function scoreLabel(score: number) {
  return `${score} · ${scores[score]}`;
}

function savedNotice(saved: Rating | undefined, editing: boolean) {
  if (!saved) return "";
  return `<div class="saved" role="status">
    <strong>Saved ${scoreLabel(saved.score)}</strong>
    ${editing ? "" : `<a href="/rated?revision=${saved.revision}">Open previous story <span aria-hidden="true">↗</span></a>`}
  </div>`;
}

export function reviewUrl(story: Story) {
  return `/review?${new URLSearchParams({ story: story.id })}`;
}

export function reviewQueue({
  story, next, total, reviewed, saved, csrf,
}: {
  story: Story | undefined; next: Story | undefined; total: number; reviewed: number; saved?: Rating; csrf: string;
}) {
  const progress = total > 0 ? `<div class="progress">
    <label for="progress-count">${reviewed} of ${total} reviewed</label>
    <progress id="progress-count" value="${reviewed}" max="${total}"></progress>
  </div>` : "";
  if (story) return layout(story.title, "review", `${savedNotice(saved, false)}${progress}
    ${article(story, csrf, undefined, next ? reviewUrl(next) : undefined)}`);
  return layout("Review queue", "review", `${savedNotice(saved, false)}${progress}
    <section class="panel empty">
      <h1>${total ? "You’re all caught up" : "The review queue is empty"}</h1>
      <p>${total ? "Your ratings are saved and ready to revisit." : "Stories will appear here when the local review list is available."}</p>
      <a class="action" href="/rated">See your ratings</a>
    </section>`);
}

function article(story: Story, csrf: string, rating?: Rating, nextUrl?: string) {
  const links = [
    `<a href="${html(story.url)}" rel="noreferrer" target="_blank">Read original <span aria-hidden="true">↗</span></a>`,
    story.discoveryUrl
      ? `<a href="${html(story.discoveryUrl)}" rel="noreferrer" target="_blank">Discovery post <span aria-hidden="true">↗</span></a>`
      : "",
  ].join("");
  const dates = [
    story.publishedAt ? `<span>Published <time datetime="${html(story.publishedAt)}">${date(story.publishedAt)}</time></span>` : "",
    story.discoveredAt ? `<span>Shared <time datetime="${html(story.discoveredAt)}">${date(story.discoveredAt)}</time></span>` : "",
  ].filter(Boolean).join(' <span aria-hidden="true">·</span> ');
  const categories = story.tags.length ? `<ul class="tags" aria-label="Story tags">${story.tags.map(tag => (
    `<li>${html(tag.replaceAll("_", " "))}</li>`
  )).join("")}</ul>` : "";
  const scale = scores.map((label, value) => `<button class="score" data-score="${value}" type="submit"
    name="score" value="${value}"${value === rating?.score ? ' aria-describedby="current-rating" data-current="true"' : ""}>
    <span class="number">${value}</span><span>${label}</span>
  </button>`).join("");
  return `<article class="article">
    <div class="article-top">
      <div class="byline"><span>${html(story.publisher)}</span>${dates ? `<div class="story-dates">${dates}</div>` : ""}
        ${story.kind === "brief" ? '<span class="story-kind">Review brief</span>' : ""}
      </div>
      <h1 lang="${html(story.language)}">${html(story.title)}</h1>
      ${categories}
      <div class="article-links">${links}<a href="#rating">${rating ? "Edit rating" : "Rate story"} <span aria-hidden="true">↓</span></a></div>
    </div>
    <div class="article-body" lang="${html(story.language)}">
      ${story.body.map(paragraph => `<p>${html(paragraph)}</p>`).join("")}
    </div>
  </article>
  <section id="rating" class="rating-panel" aria-labelledby="rating-title">
    <h2 id="rating-title">${rating ? "Update your rating" : "How well does this story fit Dobrovinky?"}</h2>
    <p id="current-rating">${rating
      ? `Current rating <strong>${scoreLabel(rating.score)}</strong> · ${date(rating.ratedAt, true)}`
      : "Choose a score to save and move on."}</p>
    <form action="/rate" method="post" accept-charset="UTF-8">
      <input type="hidden" name="csrf" value="${html(csrf)}">
      <input type="hidden" name="id" value="${html(story.id)}">
      <input type="hidden" name="hash" value="${html(story.contentHash)}">
      <input type="hidden" name="previous" value="${rating?.revision ?? ""}">
      <label for="reason">Reason <span>(optional)</span></label>
      <textarea id="reason" name="reason" rows="2" maxlength="${maxReasonLength}" placeholder="What stood out?">${rating
        ? `\n${html(rating.reason)}` : ""}</textarea>
      <fieldset><legend class="visually-hidden">${rating ? "Save an updated score" : "Save a score from zero to five"}</legend>
        <div class="scale">${scale}</div>
      </fieldset>
    </form>
    ${nextUrl ? `<a class="skip-story" href="${html(nextUrl)}">Skip for now <span aria-hidden="true">→</span></a>` : ""}
  </section>`;
}

export function ratedList(ratings: Rating[]) {
  const rows = ratings.map((rating) => `<li>
    <a class="rated-row" href="/rated?revision=${rating.revision}">
      <span class="rating-count" aria-label="${scoreLabel(rating.score)}">${rating.score}</span>
      <span class="rated-story">
        <span class="rated-title" lang="${html(rating.story.language)}">${html(rating.story.title)}</span>
        <span class="rated-meta">${html(rating.story.publisher)} · ${date(rating.ratedAt)}</span>
      </span>
      <span class="chevron" aria-hidden="true">›</span>
    </a>
  </li>`).join("");
  return layout("Your ratings", "rated", `<section class="panel summary">
    <h1>Your ratings</h1>
    <p>${rows ? `${plural(ratings.length, "rated story", "rated stories")}. Open any story to review your score or reason.`
      : "Ratings will appear here when you save your first score."}</p>
  </section>
  ${rows ? `<ul class="rated-list">${rows}</ul>` : '<a class="action" href="/review">Go to review</a>'}`);
}

export function ratedStory(rating: Rating, csrf: string, saved: Rating | undefined) {
  return layout(rating.story.title, "rated", `<div class="story-return">
    <a href="/rated"><span aria-hidden="true">←</span> All ratings</a>
    <a href="/review">Back to review <span aria-hidden="true">→</span></a>
  </div>
  ${savedNotice(saved, true)}
  ${article(rating.story, csrf, rating)}`);
}

const statusCopy: Record<TasteEstimate["status"], string> = {
  no_ratings: "Save a few story ratings to start finding comparisons.",
  no_overlap: "None of your ratings share enough tags or headline terms with this story.",
  sparse_evidence: "Fewer than three related ratings are available. There’s too little evidence for an estimate.",
  estimated: "Weighted average of your related story ratings.",
};

export function profilePage(profile: TasteProfile, story?: Story, estimate?: TasteEstimate) {
  const bars = profile.histogram.map((count, score) => `<li>
    <span>${scoreLabel(score)}</span>
    <meter aria-label="${scoreLabel(score)}" min="0" max="${Math.max(profile.labelCount, 1)}" value="${count}"></meter>
    <span>${count}</span>
  </li>`).join("");
  const recurring = profile.tagSignals.map(signal => `<details>
    <summary>${html(signal.tag.replaceAll("_", " "))}
      <span>${signal.support} of ${signal.total} rated ${signal.direction === "high" ? "4–5" : "0–1"}</span>
    </summary>
    <ul class="evidence">${signal.evidence.map(row => `<li>
      <a href="/rated?revision=${row.revision}">${html(row.title)}</a>
      <p>${scoreLabel(row.score)}</p>${row.reason ? `<p>${html(row.reason)}</p>` : ""}
    </li>`).join("")}</ul>
  </details>`).join("");
  const notes = profile.labels.filter(rating => rating.reason).slice(0, 8).map(rating => `<li>
    <a href="/rated?revision=${rating.revision}">${html(rating.story.title)}</a>
    <p>${scoreLabel(rating.score)} · ${html(rating.reason)}</p>
  </li>`).join("");
  return layout("Taste profile", "profile", `
    <section class="panel summary">
      <h1>Taste profile</h1>
      <p>${profile.labelCount
        ? `Based on ${plural(profile.labelCount, "owner rating")} for distinct stories.`
        : "Start rating stories to build your taste profile."}</p>
      ${profile.labelCount ? `<ul class="distribution" aria-label="Rating distribution">${bars}</ul>` : ""}
      <a class="inline-link" href="/profile.json" download="dobrovinky-taste-profile.json">Download profile and rating history</a>
    </section>
    ${profile.labelCount ? `<section class="panel summary signals">
      <h2>Recurring preferences</h2>
      ${recurring || "<p>Patterns will appear once enough ratings agree on a shared story tag.</p>"}
    </section>` : ""}
    ${notes ? `<section class="panel summary notes">
      <h2>Recent rating notes</h2><ul class="evidence">${notes}</ul>
    </section>` : ""}
    ${story && estimate ? `<section class="panel summary comparison">
      <h2>Next story estimate</h2>
      <a class="comparison-title" href="${html(reviewUrl(story))}" lang="${html(story.language)}">${html(story.title)}</a>
      ${estimate.estimate == null ? "" : `<strong class="estimate">${estimate.estimate} / 5</strong>`}
      <p>${statusCopy[estimate.status]}</p>
      ${estimate.evidence.length ? `<ul class="evidence">${estimate.evidence.map(row => {
        const signals = [
          row.sharedTags.length ? `Tags: ${row.sharedTags.join(", ")}` : "",
          row.sharedTerms.length ? `Headline: ${row.sharedTerms.join(", ")}` : "",
        ].filter(Boolean).join(" · ");
        return `<li><a href="/rated?revision=${row.revision}">${html(row.title)}</a>
          <p>${scoreLabel(row.score)} · ${html(signals)}</p>${row.reason ? `<p>${html(row.reason)}</p>` : ""}</li>`;
      }).join("")}</ul>` : ""}
    </section>` : ""}
  `);
}
