# User guide

## Your first rule
1. Click the icon, then **Edit rules**, and create a group for your project.
2. Add a rule. **Starts with** `https://shop.example/api/`, **Redirect to** `http://localhost:3000/api/`.
3. Click **Allow access**. Without it, Chrome ignores the rule.
4. Reload the page you test. Chrome may ask whether the site may reach your local network: choose **Allow**.

`https://shop.example/api/users` now goes to `http://localhost:3000/api/users`.

![A group with rules](images/editor.png)

## Groups
The switch of a group turns all its rules on or off; the rules keep their own switches. **Only this** turns one group on and all others off. Drag a rule onto a group to move it.

**Only on these pages** limits the group to the sites you test, so other tabs stay untouched. Fill it in when your page and your API are on different sites.

## Matching an address
| | Address | Target | Result |
|---|---|---|---|
| Starts with | `https://shop.example/api/` | `http://localhost/api2/` | `/api/users` becomes `/api2/users` |
| Wildcard | `https://shop.example/static/main.*.js` | `http://localhost:3000/main.js` | One script, whatever its hash |
| Regular expression | `^https://shop\.example/v(\d)/(.*)` | `http://localhost:3000/$2?v=$1` | `/v2/me` becomes `/me?v=2` |

The first matching rule wins. Chrome does not support lookahead and backreferences.

## Headers and shared values
Turn **Redirect** off to only change headers on the original address. With a redirect, headers are set on the target.

Save a token under **Shared values** and use it as `Bearer {{token}}`. When it expires, replace it in one place.

![Shared values with the time a token is still valid](images/values.png)

## When something does not work
Paste the address from the Network tab into **Try an address**, then click **Check server**.

![Try an address explains which rule is used](images/try.png)

| What you see | What to do |
|---|---|
| No `Authorization` on your server | Chrome removes the page's token on a redirect to another site. Add the header to the rule. |
| CORS error, GET works, POST fails | Your server answers OPTIONS with an error. Turn on CORS in your server; no header change can fix this. |
| CORS error about a header | *Fix CORS* allows common headers. For others, add a **response** header `Access-Control-Allow-Headers`. |
| "Permission was denied ... `loopback`" | Click the icon left of the address in Chrome and allow local network access. |
| "violates the following Content Security Policy" | Fill in *Only on these pages* and turn off CSP for the group. |
| "Failed to find a valid digest in the 'integrity' attribute" | A changed file is always refused there. This cannot be fixed. |

## Import and export
ModHeader and LocalSwitch files are supported. Imported groups are off until you turn them on. Exports leave out shared values and headers that look like tokens.

## Limits
WebSockets cannot be redirected, and response bodies cannot be edited.
