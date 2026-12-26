# Store listing (draft, not submitted)

**Name:** LocalSwitch: Redirect URLs to Localhost & Modify Headers
**Category:** Developer Tools

**Short description:** see `manifest.json`.

**Description**
Test your local code on the real site. LocalSwitch sends chosen API calls or single scripts to your computer, and sets the headers your server expects.

- Groups: one switch per project. "Only this" turns one on and all others off.
- Redirect by beginning of the address, wildcard or regular expression.
- Set, add or remove request and response headers, each with its own switch.
- Shared values: paste a new token once, use it in every rule. Shows when a JWT expires.
- "Try an address" shows which rule matches and why a rule does not work. "Check server" tells you whether your local server is ready for CORS.
- Imports ModHeader profiles.

No account, no ads, no tracking. Open source (GPL-3.0). It asks for access only to the sites in your rules.

**Single purpose:** Redirect web requests and change their headers for testing web applications.

**Permissions**
- `declarativeNetRequestWithHostAccess`: redirects requests and changes headers by the user's rules.
- `storage`: keeps the rules in the browser.
- `activeTab`: the popup shows which rules were used on the current page.
- Optional site access: requested for the sites in the user's rules, when the user clicks "Allow access".

**Data use:** nothing is collected or sent to the developer.

# Privacy policy
See `PRIVACY.md`.
