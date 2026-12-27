<img src="icons/128.png" width="64" align="left" alt="">

# LocalSwitch

**Switch a website between production and your local server in one click.** A Chrome extension for web developers ([Chrome Web Store](https://chromewebstore.google.com/detail/lebkkigmkdceeocdefbaompcjndcmlfb)): redirect API calls or single scripts to localhost, and set the headers your server expects.

![The rule editor: a project group with an API rule, two headers and a script rule](docs/images/editor.png)

## Why another one?
- **Groups first.** One switch per project. **Only this** turns one group on and all others off, so a long list stays manageable.
- **It tells you why.** Rules of such extensions often fail silently. *Try an address* shows which rule matches and what is missing, *Check server* tells you whether your local server is ready.
- **Headers survive the redirect.** Chrome drops `Authorization` when it redirects to another site. LocalSwitch sets your headers on the target.
- **Private.** No account, ads or tracking, and access only to the sites you allow. See [PRIVACY.md](PRIVACY.md).

<img src="docs/images/popup.png" width="340" alt="The popup with three project groups">

## Features
- Redirect by beginning of the address, wildcard or regular expression
- Set, append or remove request and response headers, each with its own switch
- Shared values: paste a new token once, use it everywhere as `{{token}}`; shows when a JWT expires
- Limit a group to the pages you test, add CORS headers, turn off CSP on those pages
- Import from ModHeader, export without secrets
- Search, drag and drop, undo, light and dark theme

## Install
**[Add LocalSwitch from the Chrome Web Store](https://chromewebstore.google.com/detail/lebkkigmkdceeocdefbaompcjndcmlfb)**. Updates arrive on their own.

Or run it from the source:
1. Download this repository (**Code**, **Download ZIP**) and unpack it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder. The rule editor opens.

Needs Chrome 121 or newer. Tested on macOS with Chrome 148 and 159.

## Documentation
- [User guide](docs/guide.md)
- [How it works, and what Chrome really does](docs/how-it-works.md)

## Development
There is no build step, and the extension has no dependencies. Tests need Node 22 or newer and Chrome for Testing (`CHROME=<path>`, or the one installed by Playwright on macOS).

```
npm install
npm test          # logic
npm run e2e       # the extension in a real browser
npm run zip       # package in dist/
```

## License
[GPL-3.0](LICENSE). You may use, change and share it; a published modified version must share its source under the same license. The license does not cover the name "LocalSwitch" and its icon: please use your own for a modified version.
