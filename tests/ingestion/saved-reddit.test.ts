import { expect, it } from "vitest";
import { savedRedditPublisherLinks } from "../../lib/ingestion/saved-reddit";

it("returns the destination of each saved feed post in document order", () => {
  const html = `
    <a href="https://menu.example/">Page navigation</a>
    <shreddit-feed>
      <article>
        <shreddit-post content-href="https://first.example/story?edition=en&amp;section=news">
          <a href="/r/UpliftingNews/comments/abc/first/">Post title</a>
          <a href="https://first.example/story?edition=en&amp;section=news">Thumbnail link</a>
          <a href="https://comment.example/unrelated">Comment link</a>
        </shreddit-post>
      </article>
      <faceplate-batch>
        <article><shreddit-post content-href="http://second.example/story"></shreddit-post></article>
        <article><shreddit-post content-href="https://first.example/story?edition=en&amp;section=news"></shreddit-post></article>
      </faceplate-batch>
    </shreddit-feed>
    <shreddit-post content-href="https://sidebar.example/story"></shreddit-post>
  `;
  expect(savedRedditPublisherLinks(html)).toEqual([
    "https://first.example/story?edition=en&section=news",
    "http://second.example/story",
    "https://first.example/story?edition=en&section=news",
  ]);
});

it("skips feed cards without a direct HTTP(S) publisher link", () => {
  const html = `
    <shreddit-feed>
      <shreddit-post content-href="/r/UpliftingNews/comments/abc/gallery/"></shreddit-post>
      <shreddit-post content-href="https://www.reddit.com/r/UpliftingNews/"></shreddit-post>
      <shreddit-post content-href="https://i.redd.it/example.jpeg"></shreddit-post>
      <shreddit-post content-href="javascript:void(0)"></shreddit-post>
      <shreddit-post content-href="https://user@publisher.example/article"></shreddit-post>
      <shreddit-post content-href="https://[malformed"></shreddit-post>
      <shreddit-post></shreddit-post>
    </shreddit-feed>
  `;
  expect(savedRedditPublisherLinks(html)).toEqual([]);
});
