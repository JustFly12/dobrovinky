# T-307 password removal review

Reviewed 2026-11-28. **Accept the removal within the application scope.** The owner's new decision supersedes the passphrase requirement in the adopted plan. Proxy now handles crawler directives, cache policy and canonical redirects. Active runtime and test configuration contain no access environment variables, password validation, cookie creation or login route. The only former gate references in the active test suite are assertions that the input and cookie are absent. The hashing helper and validator files are gone. [Current access decision](../access.md) · [Proxy](../../proxy.ts) · [Next config](../../next.config.ts) · [Browser tests](../../e2e/access.spec.ts)

## Independent checks

- An anonymous HTTP probe of the running loopback preview returned 200 for the home feed, a category, an article, a direct WebP and `/robots.txt`. The feed contained the demo heading, the image response was `image/webp` and robots disallowed all crawlers. Both `GET /access` and `POST /access` returned 404.
- `/clanek/demo-02/?story=1` and `/robots.txt/` returned same-origin 308 redirects to their canonical paths and preserved the article query. All nine responses carried `noindex, nofollow, noarchive` and `Cache-Control: no-store`, with no `Set-Cookie` header.
- `npm test` passed 13 tests in four files. `./node_modules/.bin/tsc --noEmit --incremental false` and `git diff --check` exited 0. The hub reported nine passing browser scenarios across access, home and article. The independent review reused the preview for HTTP checks and left it running.

## Findings

No Critical or Important findings. One Minor coverage gap remains. The redirect browser test checks the destination pathname but drops the query from its assertion. The access regression also checks `noindex` only on the redirect. Assert the complete canonical URL and retained headers on ordinary successful responses to cover the behavior independently verified above. [Redirect browser check](../../e2e/access.spec.ts#L16) · [Anonymous unit check](../../tests/access.test.ts#L5)

Production and hosted behavior were outside this review. The access runbook records that crawler directives do not restrict readers who can reach a future deployment. [Access runbook](../access.md)
