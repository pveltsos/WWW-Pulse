# Pulse

**Pulse** gathers the latest news, blog posts, videos and research on:

- digital health
- open source (FOSS)
- digital public goods (DPGs)
- artificial intelligence (AI)
- digital public infrastructure (DPI)

It shows them on one bilingual page, in English and French.

It replaces the news aggregator of the old Drupal 7 site (veltsos.com/news).

- **No server, no database.** Every hour (in practice every 1 to 3 hours, as GitHub skips some scheduled runs), a GitHub Actions job reads the sources and publishes a static site on GitHub Pages.
- **One file to edit.** Topics, keywords and sources all live in [`config/pulse.yml`](config/pulse.yml).
- **Followable.** The site publishes Atom feeds, one for everything and one per topic.

## How it works

```
config/pulse.yml ──► bin/pulse.js build ──► public/
  topics, keywords     reads every source       index.html, app.js, style.css  (from site/)
  sources              tags items by keyword    data/feed.json                 (all items)
                       removes duplicates       feeds/all.xml, feeds/<topic>.xml
                       merges the previous run
```

1. **Read.** Every enabled source is read, six at a time. There are four types of source:
   - RSS or Atom feeds
   - YouTube channels
   - Google News searches
   - OpenAlex searches, for research papers

   A source that fails is reported and skipped. Its earlier items stay on the site.
2. **Tag.** Each item gets its source's topics, plus any topic whose keywords appear in its title or summary. Broad sources can be set to keep only items that match their keywords (`match: keywords`).
3. **Remove duplicates.** Items are compared by link (tracking parameters removed) and by title. A publisher's own feed wins over the same story found through Google News.
4. **Merge.** The previous run's data is kept on the `data` branch. Items stay for `max_age_days` (120 by default), even after they drop out of the source's feed. At most `max_items` (900) are kept, but each topic always keeps its newest `min_items_per_topic` (150), so a busy topic cannot push a quiet one off the site.
5. **Publish.** `site/` is copied to `public/`, together with `data/feed.json` and the Atom feeds. The front end is plain HTML, CSS and JavaScript, with no framework and no build step.

## The page

- English or French, switched with the **FR / EN** button. The choice is remembered. Without a choice, the browser's language is used.
- A **word cloud** at the top shows the words and phrases most used in the titles of the last 14 days. Each word takes the colour of the topic it appears in most (the same colours as the topic filters), and its size follows how often it appears. Clicking a word searches for it; clicking it again clears the search. The cloud follows the topic, type and language filters. Common words in English and French, and the topic names themselves, are left out: the list is at the top of `site/cloud.js`.
- Filters by **topic**, **type** (news, posts, videos, research) and **language of the items** (EN, FR or both), plus a **search** box.
- Every filter is kept in the address, so a filtered view can be shared or bookmarked. For example, `?lang=fr&topic=dpi&kind=paper` shows research on DPI with the page in French.
- A small menu at the top (and in the footer) links to philippe.veltsos.com, in a new window. Change or add links under `site.links` in `config/pulse.yml`.
- Light and dark mode follow the system setting. The colours and the Public Sans font match Philippe's CV site.

## Editing topics and sources

Everything is in [`config/pulse.yml`](config/pulse.yml). Comments in that file explain each field. In short:

```yaml
topics:
  - id: dpi
    label: { en: Digital public infrastructure, fr: Infrastructures publiques numériques }
    color: "#C4481F"
    keywords: [digital public infrastructure, DPI, MOSIP, infrastructure publique numérique]

sources:
  - id: my-blog                 # unique, lower-case
    name: My favourite blog      # shown on each item
    type: rss                    # rss | youtube | googlenews | openalex
    url: https://example.org/feed
    kind: post                   # news | post | video | paper
    lang: en                     # en | fr
    topics: [dpi]
    match: keywords              # optional: keep only items that mention a keyword of `topics`
    exclude: [Senior, Officer]   # optional: drop items whose title has one of these words (e.g. job ads)
```

How keywords match:

- They match whole words only.
- They ignore case and accents.
- A space in a keyword also matches a dash.
- A keyword written in **CAPITALS** (`AI`, `DPI`, `IA`) only matches in capitals. So `AI` does not match "said" or "Ai".

How each type of source is set up:

| type | needs | notes |
| --- | --- | --- |
| `rss` | `url` | Any RSS 1.0/2.0 or Atom feed. Most WordPress sites have one at `/feed/`. |
| `youtube` | `handle` (`@name`), `channel_id` (`UC…`) or `playlist_id` | A handle is looked up on each run. `npm run check` prints the channel id it finds, which you can paste in as `channel_id`. Shorts are skipped. |
| `googlenews` | `query` | Supports `"exact phrase"`, `OR`, `site:example.org` and `when:7d`. Use `site:` for organisations without a feed. |
| `openalex` | `query` | Searches titles and abstracts of papers from the last 90 days. Quote phrases. Commas are not allowed. |

To find a site's feed, or the `channel_id` behind a YouTube handle:

```bash
npm run discover -- https://example.org @SomeChannel
```

You can run the same `check` and `discover` commands from GitHub, without installing anything. Open **Actions → Check or discover sources → Run workflow**, and type for example `discover https://example.org @SomeChannel` or `check --source cdpi`. The results are in the run's log. Some sites block other networks, so trying from GitHub is the most reliable test.

After editing, test before you push:

```bash
npm run check                      # validates the file and tries every source
```

```bash
npm run check -- --source my-blog  # one source, with the items it would keep
```

## Running it locally

You need Node.js 20 or newer.

```bash
npm install
```

```bash
npm test
```

```bash
npm run build       # writes public/
```

```bash
npm run serve       # http://localhost:8080
```

## Publishing (one-time setup)

1. In the repository, open **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
2. Open **Actions → Update and publish Pulse** and click **Run workflow**. It then runs every hour and on every push to `main`.
3. Custom domain (optional), for example `pulse.veltsos.com`:
   - Add a DNS `CNAME` record pointing `pulse` to `pveltsos.github.io`.
   - Enter the domain under **Settings → Pages → Custom domain**, then tick **Enforce HTTPS**.
   - Keep `site.url` in `config/pulse.yml` in step: it is used in the Atom feeds.
4. Optional: add an `OPENALEX_API_KEY` secret under **Settings → Secrets and variables → Actions**. OpenAlex works without one, but with lower limits.

Notes:

- **Scheduled jobs and inactivity.** GitHub turns off scheduled workflows in public repositories after 60 days without activity. Each run pushes to the `data` branch, which should count as activity. If GitHub ever emails that the schedule was turned off, one click on **Enable workflow** turns it back on.
- **Google News.** Google's feed terms limit its RSS to personal, non-commercial feed reading. The Google News sources only show headlines that link to the original publisher. If that does not fit how the site is used, set `enabled: false` on those sources and add publishers' own feeds instead.
- **Checking sources.** The **Sources** panel on the page shows which sources answered at the last update. The Actions log also lists every failure.

## Retiring the old Drupal site

Things to do before Jan 31, 2027:

- [ ] Run the workflow once, then check the **Sources** panel. Fix or turn off any source that fails.
- [ ] Point `pulse.veltsos.com`, or another name, to GitHub Pages (see above).
- [ ] Redirect `veltsos.com/news` and `veltsos.com/news/feed` to the new site and to `feeds/all.xml`.
- [ ] Move the old site's other pages ("The Name", Members, links to the gallery) to www.veltsos.com, and redirect their old addresses.
- [ ] Shut down the Drupal 7 site.

## Layout of the repository

```
config/pulse.yml          topics, keywords and sources
bin/pulse.js              command line: build, check, serve
src/config.js             loads and validates the config
src/sources.js            readers for rss, youtube, googlenews, openalex
src/feed-parser.js        RSS/Atom parsing
src/tagger.js             keyword matching
src/build.js              collect → tag → dedupe → merge → write
src/atom.js               Atom feeds the site publishes
src/discover.js           finds feeds and YouTube channel ids (discover command)
site/                     the page: index.html, style.css, app.js (EN/FR texts are in app.js), cloud.js (word cloud)
test/                     tests with feed fixtures (npm test)
.github/workflows/        scheduled build and GitHub Pages deployment
```
