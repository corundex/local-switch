# Chrome Web Store: what to enter

Upload: `dist/localswitch-1.0.0.zip` (`npm run zip`). Name, short description and icon come from the package.

## Store listing tab
- **Category:** Developer Tools
- **Language:** English
- **Homepage:** https://www.krakenhub.org/extensions/local-switch
- **Support:** https://github.com/corundex/local-switch/issues
- **Screenshots:** `screenshot-1.png` to `screenshot-5.png` (1280x800)
- **Small promo tile:** `promo-440x280.png`

**Description:**

LocalSwitch lets you test your local code on the real site. It sends the API calls or scripts you choose to your computer and sets the headers your server expects.

GROUPS WITH ONE SWITCH
• Keep the rules of each project together and turn them on or off in one click
• "Only this" turns one group on and all others off
• Every rule, redirect and header also has its own switch

REDIRECT
• By the beginning of the address, a wildcard or a regular expression
• To localhost, staging or any other server
• Replace one script of a live site, whatever hash is in its name

HEADERS
• Set, append or remove request and response headers
• Your headers reach the new address, also after a redirect to another site
• Save a token once and use it in every rule. For a JWT you see when it expires

WHEN SOMETHING DOES NOT WORK
• "Try an address" shows which rule is used and what is missing
• "Check server" tells you whether your local server is ready for CORS
• Add CORS headers, or turn off the content security policy on the pages you test

ALSO
• Limit a group to the pages you test
• Import ModHeader profiles, export your rules without secrets
• Search, drag and drop, undo, light and dark theme

GOOD TO KNOW
• It cannot redirect WebSockets or edit the content of responses
• Turn a group off when you finish testing: without CSP or with CORS headers, pages are less safe

PRIVACY
No account, no ads, no tracking. Your rules stay in your browser, and the extension works only on the sites you allow. Open source under GPL-3.0: https://github.com/corundex/local-switch

ModHeader is a product of its owner and is not connected to LocalSwitch.

## Privacy tab
**Single purpose:** Redirect web requests and change their headers by the user's rules, for testing web applications.

| Permission | Justification |
|---|---|
| declarativeNetRequestWithHostAccess | This is the core function: Chrome redirects requests and changes headers by the rules the user created. It works only on sites the user has allowed. The extension does not see the requests. |
| storage | Stores the user's groups, rules, headers and shared values, on the device only. |
| activeTab | When the user clicks the icon, the popup shows how many times the rules were used on the current tab and whether the site is allowed. |
| Host permissions (optional; if there is no field, add this to the first answer) | Developers test any site, so the list cannot be known in advance. No site access is granted at installation. The user enters the sites in the rules and clicks "Allow access", and Chrome asks for these sites. Access to all sites is requested only if the user chooses it or a rule needs it. |

- **Remote code:** No, all code is in the package.
- **Data usage:** tick none of the data types, and tick the three certifications. Nothing reaches the developer; headers and tokens the user enters stay on the device and go only to servers the user chose. Google's pages do not say clearly how to declare this case, so read the wording in the form. If it also counts data that is only stored or sent to servers the user chose, tick "Authentication information" and add a sentence about it to the privacy page, because both must agree.
- **Privacy policy:** https://www.krakenhub.org/extensions/local-switch/privacy

## Distribution tab
Free, public, all regions.

## Notes for the reviewer
No account or local server is needed.
1. Click the icon, then "Edit rules". Create a group and add a rule: Starts with `https://example.com/`, Redirect to `https://www.iana.org/`.
2. Click "Allow access" and accept.
3. Open https://example.com/. It opens iana.org instead.
4. Turn the group off in the popup and open https://example.com/ again: the normal page opens.

## After it is published
Set `storeUrl` in krakenhub.org, `app/[lang]/extensions/local-switch/config.ts`, and deploy. Change "Install" in `README.md` to the store link.
