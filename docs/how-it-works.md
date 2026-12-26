# How it works

## Code
| File | Purpose |
|---|---|
| `src/model.js` | Shape of the saved data |
| `src/compile.js` | Turns groups into Chrome's declarativeNetRequest rules, finds problems, simulates an address |
| `src/background.js` | Applies the rules when the saved data changes |
| `src/editor.*`, `src/popup.*` | The two pages |
| `src/io.js` | Import and export |
| `src/server-check.js` | The OPTIONS check |

`model.js`, `compile.js` and `io.js` use no Chrome APIs, so they are tested in Node.

## What Chrome really does
Measured with `node test/lab/probe.mjs` and `probe-fixes.mjs`: a fake production site, a second API domain and a local server.

- **Redirect to another site:** the page's own `Authorization` header is dropped, and a header rule on the original address has no effect. Header rules must match the target.
- **CORS after a redirect:** from the page's own site, `Origin` stays the same. From another site, Chrome sends `Origin: null`.
- **Preflight:** in that second case, the OPTIONS request carries no page name, so a rule limited to pages does not match it. If the server answers OPTIONS with an error, response headers cannot repair it.
- **CSP** blocks redirected scripts and calls. An **`integrity`** attribute blocks any changed script.
- **A target inside its own address** (`/api/` to `/api/v2/`) redirects forever without an `allow` rule on the target.

## Permissions
`declarativeNetRequestWithHostAccess`, `storage` and `activeTab` show no warning at install. Site access is optional and requested for the sites in the rules.

## Known limits
- A group without pages, a rule for `shop.example` and a page on `app.shop.example`: *Fix CORS* returns the wrong origin. Fill in *Only on these pages*.
- While a group with pages is on, *Fix CORS* also changes the answers to OPTIONS requests from other sites to the same local address.
