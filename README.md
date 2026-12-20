# FINKI Hub / Theses Listing

A web dashboard for browsing bachelor's and master's theses, doctoral dissertations and their mentors at the Faculty of Computer Science and Engineering (FCSE).

- Search, filter, and sort thesis catalogs.
- Use the interface in Macedonian, English, Albanian, or Turkish.
- Explore catalog statistics and download thesis documents.

## Development

Install Node.js 22.12 or newer (required by Vite 8 and Solid 2) and npm. From the repository root, install dependencies and start the web app:

```sh
npm ci
npm run dev
```

## Project structure

- `web/` — SolidJS browser app.
- `bachelors-api/` and `masters-api/` — catalog API Workers; `shared/` contains common code. Doctoral dissertations are read directly from the FINKI Hub data API.

## Checks

```sh
npm test
npm run build
```

Browser smoke tests (Playwright, against mocked catalogs):

```sh
cd web
npx playwright install chromium
npm run test:e2e
```

## License

This project is licensed under the terms of the MIT license.
