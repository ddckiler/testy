# Contributing

Bug reports and pull requests are welcome, in Ukrainian or English.

1. Run `npm install`, then `npx playwright install chromium` for the browser tests.
2. Make the change and add a test for it.
3. Run `npm run gate`: types, lint, unit tests, production build and browser tests. No model is needed, because the tests replay recorded AI answers.

A few rules the code depends on:

- No network requests while the app runs: no CDNs, web fonts or telemetry. A test enforces this.
- The teacher's server listens on 127.0.0.1 only.
- The pupil page has to work on old phones (iOS 15), so it is ES2017 without Tailwind.
- Do not attach real pupils' data or presentations you have no right to share. Make up an example instead.
