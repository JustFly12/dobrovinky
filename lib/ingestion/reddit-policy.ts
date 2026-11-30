export const redditTokenUrl = "https://www.reddit.com/api/v1/access_token";
export const redditListingPath = "https://oauth.reddit.com/r/UpliftingNews/new";
export const redditListingUrl = redditListingPath + "?limit=100&raw_json=1";

export function redditPermalink(value: string, externalId: string) {
  const match = value.match(/^https:\/\/www\.reddit\.com\/r\/upliftingnews\/comments\/([a-z0-9]{1,16})\/(?:[a-z0-9_-]{1,200}\/)?$/i);
  return Boolean(match && "t3_" + match[1] === externalId);
}

export interface RedditOAuthConfig {
  clientId: string;
  clientSecret: string;
  username: string;
}

export function validRedditCredentials(value?: RedditOAuthConfig): value is RedditOAuthConfig {
  return Boolean(value && /^[A-Za-z0-9_-]{1,256}$/.test(value.clientId) &&
    /^[A-Za-z0-9_-]{1,256}$/.test(value.clientSecret) && /^[A-Za-z0-9_-]{3,20}$/.test(value.username));
}
