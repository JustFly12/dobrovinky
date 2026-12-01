export interface LocalDatabaseTarget { kind: "local"; filename: string }
export interface HostedDatabaseTarget { kind: "hosted"; primaryUrl: string; token: string }
export type DatabaseTarget = LocalDatabaseTarget | HostedDatabaseTarget;

export interface DbState {
  incarnation: string;
  revision: number;
  visibilityEpoch: number;
  lastReleaseSeq: number;
  lastReleaseAt: number | null;
}
export interface Fence { job: string; owner: string; token: number; incarnation: string }
export interface ClaimInput { job: string; dueAt: number; owner: string; ttlMs: number }
export type Decision = "pass" | "reject" | "hold";
export type SourceKind = "news" | "link" | "joke" | "image";
export type ItemStage =
  "discovered" | "prefiltered" | "summary-passed" | "extracted" | "full-passed" |
  "ready" | "held" | "rejected" | "blocked";

export interface PublisherInput {
  id: string;
  domain: string;
  name: string;
  language: string;
  enabled?: boolean;
  revision: number;
  notes?: string;
}
export interface SourceInput {
  id: string;
  kind: SourceKind;
  adapterKey: string;
  adapterVersion: string;
  url: string;
  language: string;
  attribution: string;
  termsUrl?: string;
  rank?: number;
  enabled?: boolean;
  periodMs?: number;
  hostPaths?: string[];
  categories?: string[];
  minimumDelayMs?: number;
  robotsException?: { origin: string; path: string; at: number; reason: string };
  revision: number;
}
export interface SourceItemInput {
  id: string;
  publisherId: string;
  canonicalUrl: string;
  externalId?: string;
  aliases?: string[];
  discoveryUrl?: string;
  discoveryPublishedAt?: number;
  score?: number;
  headline: string;
  description?: string;
  leadUrl?: string;
  language: string;
  publishedAt?: number;
  observedAt: number;
  contentDigest: string;
  cluster: { id: string; fingerprint: string; headlineTokens: string; digest?: string };
  prefilter?: { decision: Decision; reason?: string };
}
export interface SourceItemState {
  id: string;
  clusterId: string;
  stage: ItemStage;
  revision: number;
  inputDigest: string;
}
export interface PollCommitInput {
  sourceId: string;
  expectedWatermark: number;
  expectedSourceRevision?: number;
  nextDueAt: number;
  result: ({ kind: "items"; items: SourceItemInput[] } | { kind: "not-modified" }) &
    { etag?: string; lastModified?: string } |
    { kind: "failure"; reason: string } | { kind: "pacing-deferred" };
}
export interface IngestionOrigin {
  lastStartedAt: number | null;
  retryAt: number;
  failures: number;
}
export interface PollState {
  watermark: number;
  nextDueAt: number;
  failures: number;
  etag: string | null;
  lastModified: string | null;
}
export interface TextVersion {
  language: string;
  headline: string;
  perex: string;
  paragraphs: string[];
  captions: string[];
}
export type ArticleFetchReceipt =
  | { kind: "received"; bodyDigest: string }
  | { kind: "failed" | "unknown"; reason: string };
export interface ExtractionMedia {
  url?: string;
  caption?: string;
  credit?: string;
  creditUrl?: string;
  creditUrls?: string[];
  alt?: string;
  lead: boolean;
}
export interface ExtractionInput extends TextVersion {
  id: string;
  fetchAttemptId: string;
  adapterVersion: string;
  bodyDigest: string;
  extractedDigest: string;
  outcome: "clean" | "incomplete" | "contaminated";
  sourceUrl: string;
  imageCreditUrl?: string;
  figures?: ExtractionMedia[];
  byline?: string;
  publishedAt?: number;
}
export interface ReviewInput {
  id: string;
  rubricVersion: string;
  promptVersion: string;
  model: string;
  schemaVersion: number;
  attempt: 0 | 1;
  stress: number;
  interest: number;
  credibility: number;
  novelty: number;
  confidence: number;
  flags: string[];
  tags: string[];
  reasons: string[];
  imageDecision?: Decision;
  rawDecision: Decision;
  decision: Decision;
  usageId?: string;
}
export interface StageCommitInput {
  itemId: string;
  expectedStage: ItemStage;
  expectedRevision: number;
  inputDigest: string;
  result:
    | { kind: "prefilter"; decision: Decision; reason?: string }
    | { kind: "summary" | "full"; review: ReviewInput }
    | { kind: "extraction"; extraction: ExtractionInput }
    | { kind: "defer-extraction"; nextEligibleAt: number }
    | { kind: "hold" | "reject"; reason: string; nextEligibleAt?: number };
}
export interface CategoryInput {
  id: string;
  slug: string;
  label: string;
  parentId?: string;
  active: boolean;
}
export interface ImageInput {
  id: string;
  origin: "publisher" | "commons" | "stock";
  sourceId: string;
  itemId?: string;
  sourcePageUrl: string;
  assetUrl: string;
  normalizedUrl: string;
  digest: string;
  dHash: string;
  width: number;
  height: number;
  focalX: number;
  focalY: number;
  credit: string;
  creator?: string;
  license?: string;
  licenseUrl?: string;
  illustration: boolean;
  alt: string;
  family: string;
}
export const renditionRoles = ["thumb", "portrait", "small-wide", "card-wide", "article-lead"] as const;
export const renditionByteCaps = {
  thumb: 20_000, portrait: 40_000, "small-wide": 60_000, "card-wide": 100_000, "article-lead": 180_000,
} as const;
export type RenditionRole = (typeof renditionRoles)[number];
export interface RenditionInput {
  role: RenditionRole;
  objectKey: string;
  url: string;
  digest: string;
  bytes: number;
  width: number;
  height: number;
  recipeVersion: string;
}
export interface ImageCommitInput {
  selection?: { categoryId: string; sourceRevision: number; storyAlt: string };
  image: ImageInput;
  renditions: RenditionInput[];
  review: ReviewInput;
  item: SourceItemState;
}
export interface ImageUse {
  imageId: string;
  digest: string;
  dHash: string;
  normalizedUrl: string;
  family: string;
  releaseSeq: number;
  usedAt: number;
  categoryId: string;
}
export interface PreparedTranslation extends TextVersion {
  id: string;
  model: string;
  modelVersion: string;
  extractionId: string;
  extractionDigest: string;
  fullReviewId: string;
  fidelityDigest: string;
  deterministicFidelity: "pass";
  semanticFidelity: "pass";
  escalationUsageId?: string;
}

export interface PreparedCzechEdition extends PreparedTranslation {
  scope: "full" | "shortened";
  fidelityUsageId: string;
}

export interface ArticlePreparation {
  id: string;
  slug: string;
  item: SourceItemState;
  categoryId: string;
  imageId: string;
  imageReviewId: string;
  summaryReviewId: string;
  fullReviewId: string;
  policyVersion: string;
  tags: string[];
  originalId: string;
  translation?: PreparedTranslation;
  edition?: PreparedCzechEdition;
}
export interface HoldArticleInput { articleId: string; expectedRevision: number; reason: string }
export interface ScheduleInput { articleId: string; expectedRevision: number; dueAt: number; policyVersion: string }
export interface ReleaseInput {
  articleId: string;
  expectedRevision: number;
  policyVersion: string;
  minimumGapMs?: number;
  dailyLimit?: { tag: string; utcStart: number; utcEnd: number; max: number };
}
export interface PublicCategory { id: string; slug: string; label: string; parentId: string | null }
export const illustrativeImageCaption = "Ilustrační foto";

export interface PublicImage {
  id: string;
  alt: string;
  credit: string;
  sourcePageUrl: string;
  creator: string | null;
  license: string | null;
  licenseUrl: string | null;
  illustration: boolean;
  illustrationCaption?: typeof illustrativeImageCaption;
  digest: string;
  dHash: string;
  normalizedUrl: string;
  renditions: Array<Pick<RenditionInput, "role" | "url" | "width" | "height" | "digest">>;
}
export interface PublicCard {
  id: string;
  slug: string;
  categoryId: string;
  releaseSeq: number;
  releasedAt: number;
  headline: string;
  perex: string;
  image: PublicImage;
}
export interface PublicArticle extends PublicCard {
  category: PublicCategory;
  publisher: { name: string; url: string; publishedAt: number | null; byline: string | null };
  czech: TextVersion;
  original: TextVersion | null;
  translationNotice: string | null;
  editionScope?: PreparedCzechEdition["scope"];
}
export type RefreshKind = "release" | "withdraw" | "source-off" | "publisher-off" | "feature" | "categories" | "jokes" | "restore";
export interface PublicChange {
  id: string;
  incarnation: string;
  revision: number;
  kind: RefreshKind;
  slugs: string[];
  categoryIds: string[];
}
export interface ScanInput {
  categoryId?: string;
  head?: number;
  before?: number;
  limit: number;
  expectedVisibility?: Pick<DbState, "incarnation" | "visibilityEpoch">;
}
export interface PublicJoke {
  id: string;
  text: string;
  label: string;
  attributionUrl: string;
}
export interface PublicJokePool {
  revision: number;
  activationBucket: number;
  algorithmVersion: string;
  checkpoint: string[];
  members: PublicJoke[];
}
export interface JokeInput {
  id: string;
  sourceId: string;
  itemKey: string;
  attributionUrl: string;
  label: string;
  text: string;
  digest: string;
  canonicalDigest: string;
  similaritySignature: string;
  provenance: string;
  fitRulesVersion: string;
  fit: "pass" | "fail";
}
export type ObservedJokeInput = Pick<JokeInput, "id" | "sourceId" | "itemKey" | "attributionUrl" | "label" | "text" | "provenance"> & {
  expectedSourceRevision?: number;
};
export interface BuildJokePoolInput {
  activationBucket: number;
  seed: string;
  jokeIds: readonly string[];
}
export interface JokePoolInput {
  activationBucket: number;
  algorithmVersion: string;
  checkpoint: string[];
  jokeIds: string[];
}
export interface UsageReservation {
  requestId: string;
  logicalWorkId: string;
  purpose: string;
  model: string;
  priceVersion: string;
  maxInputTokens: number;
  maxOutputTokens: number;
  otherBillableUnits: number;
  evidenceDigest?: string;
  boundMicroUsd: number;
  possibleChargedDays: string[];
}
export type UsageSettlement =
  { kind: "unknown" } |
  { kind: "confirmed"; chargedDay: string; inputTokens: number; cachedTokens: number;
    outputTokens: number; actualOtherBillableUnits: number | null; actualMicroUsd: number; evidence: string };
export interface CostBalance {
  period: string;
  limit: number;
  confirmed: number;
  reserved: number;
  unknown: number;
  frozen: boolean;
}
export interface QuotaObservation {
  period: string;
  startsAt: number;
  endsAt: number;
  measuredAt: number;
  validUntil: number;
  allocatedBytes: number;
  measuredPhysicalBytes: number;
  historicalPeakBytes: number;
  classALimit: number;
  classBLimit: number;
  usedAUpperBound: number;
  usedBUpperBound: number;
  recoveryA: number;
  recoveryB: number;
}
export type ObjectOperation =
  | { id: string; period: string; kind: "put" | "copy"; key: string; digest: string; bytes: number;
      prospectiveLive?: { key: string; bytes: number }[] }
  | { id: string; period: string; kind: "delete" | "get" | "head"; key: string }
  | { id: string; period: string; kind: "list"; key: string };
export interface QuotaBalance {
  period: string;
  measuredAt: number;
  validUntil: number;
  allocatedBytes: number;
  knownPhysicalBytes: number;
  historicalPeakBytes: number;
  reservedPutBytes: number;
  liveBytes: number;
  usedA: number;
  usedB: number;
  frozen: boolean;
}
export interface WithdrawalIntent {
  requestId: string;
  actor: string;
  targetKind: "article" | "source" | "publisher";
  targetId: string;
  publisherDomain?: string;
  reason: string;
}
export interface WithdrawalReceipt extends WithdrawalIntent {
  affectedArticles: number;
  at: number;
  revision: number;
  incarnation: string;
  eventId: string;
}

export interface RestoreInputs {
  withdrawals?: WithdrawalIntent[];
  unknownUsage?: Array<{ at: number; attempt: UsageReservation }>;
  unknownObjects?: Array<{ at: number; attempt: ObjectOperation; recovery?: boolean }>;
}
