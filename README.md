# Portfolio

Personal portfolio site: a homepage with a short overview of each project, plus a separate in-depth write-up page for every project.

**Live:** [junaydelahi.dev](https://junaydelahi.dev)

## Stack

Plain HTML, CSS and JavaScript. No framework, no build step and no dependencies. Fonts are self-hosted in `fonts/`, and Cloudflare Web Analytics is the only third-party script. `js/main.js` loads it on every page unless the visitor has opted out on `privacy.html`. If you change what the site collects, update `privacy.html`.

- Responsive layout with a prescription-green light theme (default) and a dark green theme
- Three motion moments (the hero build, the ECG line and the toolkit star schema), all skipped under `prefers-reduced-motion`
- Readable without JavaScript: every animation is progressive enhancement
- Project filtering, scrollspy navigation and an auto-generated contents list on project pages
- A GP practice lookup on the NHS project page, built from the NHS pipeline's results
- Structured data (JSON-LD) on every page, plus `sitemap.xml`, `robots.txt` and `llms.txt` for search engines and AI tools
- Hosted on GitHub Pages with a custom domain

## Structure

```
.
├── index.html            Homepage: overview, projects, about, experience, toolkit, contact
├── 404.html              Not-found page
├── privacy.html          Privacy notice and analytics opt-out
├── projects/             One write-up page per project
├── css/style.css         All styles. Design tokens (colours, type scale, spacing) are at the top
├── js/main.js            Interactions and animations
├── js/build.js           Hero build: cursor agents assemble the hero on load
├── js/schema.js          Toolkit as a star schema: tap a tool or project to run the join
├── js/typing-demo.js     Live keystroke-timing demo on the Parkinson's page
├── js/practice-lookup.js GP practice lookup on the NHS project page
├── data/                 NHS pipeline results for the practice lookup. Written by the script below
├── scripts/nhs_site_data.py   Turns the NHS pipeline's database into the files in data/
├── fonts/                Self-hosted WOFF2 fonts
├── assets/               Images, social preview images (assets/og/) and CV
├── sitemap.xml           Pages for search engines
├── robots.txt            Allows all crawlers and points to the sitemap
├── llms.txt              Plain-text summary of the site for AI tools
├── google14ac1c2eb73a8113.html   Google Search Console verification. Do not delete
└── CNAME                 Custom domain for GitHub Pages
```

## Run locally

Any static file server works, for example:

```bash
python -m http.server 8000
```

Then open http://localhost:8000.

## Customising

- **Colours, fonts, type scale and spacing** are CSS variables at the top of `css/style.css`. Change them there rather than in individual rules.
- **Add a project:** copy an `<article class="entry">` row in the projects register in `index.html` and one of the pages in `projects/`, then link the row to the new page. The "On this page" list builds itself from the page's `h2` headings. Also add the page to `sitemap.xml` and `llms.txt`.
- **Update a project page:** change `dateModified` in its JSON-LD, the date in its byline and its `lastmod` in `sitemap.xml`.
- **Project filters** use the row's `data-tags` attribute, for example `data-tags="healthcare ml"`.

## Deployment

Pushing to `main` deploys automatically through GitHub Pages. The custom domain is set in `CNAME` and points to GitHub Pages through DNS A records.

## GP practice lookup data

`data/nhs-practices.json` comes from the [nhs-antibiotic-prescribing](https://github.com/junayd-elahi/nhs-antibiotic-prescribing) pipeline. NHS Digital refuses automated downloads of practice list sizes from servers such as GitHub Actions, so the pipeline runs on your own computer. Its 24 months must match the write-up (Sep 2024 to Aug 2026).

In the pipeline folder:

```powershell
python -m ingestion.backfill 202409 202608
python -m transform.build
```

Then in this folder:

```powershell
python scripts/nhs_site_data.py ../nhs-antibiotic-prescribing
```

Commit and push `data/nhs-practices.json`. The lookup appears on the NHS page once the file is live.
