# T-307 independent review

Reviewed 2026-11-28 against [T-307](T-307.md) and implementation plan sections 3.1 and 3.2. Reviewed the access-gate changes against base `60bc0ed` in the working tree and the installed Next.js 16.4.6 behavior.

- Spec compliance — changes requested. Canonical routes enforce the gate and robots directives. Next.js trailing-slash redirects omit `X-Robots-Tag`.
- Code quality — changes requested. Next.js can mark authenticated optimized images publicly cacheable. There is also a smaller request-processing gap in the login handler.
- Critical findings — none.

## Important

1. [proxy.ts:4–8](../../proxy.ts#L4) attaches robots directives only after Next.js invokes Proxy. The production routes manifest declares a catch-all trailing-slash 308 ahead of Proxy and has no global headers. A local production run with the gate configuration absent confirmed that `/robots.txt/` and `/missing-article/` return 308 with no `X-Robots-Tag`. Apply `X-Robots-Tag` globally through Next.js response headers, or make trailing-slash handling reach Proxy, and assert the first response without following the redirect. Next.js also emits malformed-path normalization responses before configured headers. Platform-level coverage of those responses belongs in the deployment verification at G4.
2. [proxy.ts:24–25](../../proxy.ts#L24) passes authenticated image requests through with `Cache-Control: no-store`, but the installed Next.js optimizer overwrites that header with `public` on successful `/_next/image` responses (`next/dist/server/image-optimizer.js:842–844`). A conforming shared cache could serve protected image bytes without another request reaching the gate. The current placeholder has no eligible image and [e2e/access.spec.ts:3–8](../../e2e/access.spec.ts#L3) exercises a missing optimizer source, so current content exposure was not observed. Disable the default optimizer for this private site and serve private image URLs through a gated same-origin route with non-cacheable responses. In this installed version, `images.unoptimized` disables the optimizer route itself (`next/dist/server/next-server.js:192–196`). Verify the authenticated delivery and response headers when a protected image is available.

## Minor

- [proxy.ts:16–18](../../proxy.ts#L16) accepts a media-type prefix and checks a decoded character limit only after reading the whole body. [lib/access.ts:13–17](../../lib/access.ts#L13) also runs synchronous scrypt for empty input and blocks the Node event loop for each accepted guess. Match the URL-encoded media type exactly while allowing parameters, bound the encoded bytes read, reject absent or empty inputs before hashing, and use asynchronous scrypt. Next.js separately bounds the request clone, with a documented default of 10 MB.
- [tests/access.test.ts:17–22](../../tests/access.test.ts#L17) changes the token format or expiry alongside the signature check. Use a same-length MAC mutation and a correctly signed expired cookie to independently cover both cases. A focused Node assertion against the actual module confirmed both cases are rejected today.

## Verified behavior

- `ACCESS_GATE=off` is the sole opt-out. With missing configuration, the existing production build returned the gate with 503 for `/`, `/missing-image.jpg`, and `/_next/image`; `/robots.txt` returned 200 and `Disallow: /`. These canonical responses all carried `X-Robots-Tag: noindex, nofollow, noarchive` and `Cache-Control: no-store`.
- The server derives the passphrase hash with salted scrypt and compares fixed-length buffers with `timingSafeEqual`. The cookie signs the expiry and random nonce with HMAC-SHA-256 and sets `Secure`, `HttpOnly`, `SameSite=Lax`, `/` scope and a 30-day lifetime. The focused module check verified missing settings, explicit opt-out, a fresh signed cookie, a same-length MAC mutation and a correctly signed expired cookie.
- The login checks the browser `Origin` against protocol and host, posts the passphrase in the body, and builds the redirect with a fixed `/` path. Reviewed files contain empty environment templates or fake test data, and the auth module is used by server-side Proxy. Deployment-facing host and forwarded protocol behavior over HTTPS remains for G4 verification.
- The hub reported lint, typecheck, 14 unit tests, five Playwright tests and a production build passing for this package. This review independently inspected local framework documentation and source, ran the production header smoke and checked cookie validation directly.
