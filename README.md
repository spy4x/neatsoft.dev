# neatsoft.dev

The company card for NeatSoft PTE LTD, served at https://neatsoft.dev. One static HTML page:
what the company is, its registration details, and links to
[antonshubin.com](https://antonshubin.com) for offers, work and contact
([#2](https://github.com/spy4x/neatsoft.dev/issues/2) chose a card over a second sales site).

## Layout

```
site/          # the served files: index.html, anton.webp, og.png, fonts/, favicon, robots, sitemap
test/          # checks on the page (SEO tags, JSON-LD, links, no drifting claims)
scripts/       # deploy.ts, and lighthouse/ (the Lighthouse check)
compose.yml    # nginx behind the shared Traefik on the cloud server
nginx.conf     # routes and the Content-Security-Policy
.woodpecker.yml # CI: the Lighthouse check on pull requests and pushes to main
```

## Run locally

Open `site/index.html` in a browser, or serve it the way production does:

```bash
docker run --rm -p 8080:80 -v "$PWD/site:/usr/share/nginx/html:ro,z" -v "$PWD/nginx.conf:/etc/nginx/conf.d/default.conf:ro,z" nginx:1.29-alpine
```

## Tasks

```bash
deno task check       # fmt + lint + type-check + tests
deno task lighthouse  # Lighthouse mobile budget on site/ (needs Chromium)
deno task deploy      # rsync to the cloud server and docker compose up (clean origin/main only)
```

## Deploy

Merge the pull request, then run `deno task deploy` from a clean checkout of `origin/main` (the
script refuses anything else). It copies
`compose.yml`, `nginx.conf` and `site/` to `cloudlab:~/apps/neatsoft.dev/` and runs
`docker compose up -d` there. The container joins the external `proxy` network, and Traefik
routes `neatsoft.dev` to it and redirects `www.neatsoft.dev` to it. There are no secrets and no
env files.

The move off the old `neatsoft-landing` container is finished: this repository serves the site.

`site/anton.webp` is a crop of antonshubin.com's `static/img/photo-big.webp`, and `site/og.png`
(the link preview) is drawn from it with the fonts in `site/fonts/`. From the repository root, with
antonshubin.com checked out next to it:

```bash
magick ../antonshubin.com/static/img/photo-big.webp -crop 900x900+146+300 +repage -resize 400x400 -quality 82 -strip site/anton.webp
F=site/fonts
magick -size 1200x630 xc:'#15120f' \( site/anton.webp -resize 380x380 \( -size 380x380 xc:none -fill white -draw "roundrectangle 0,0,379,379,40,40" \) -compose DstIn -composite \) -gravity NorthWest -geometry +96+125 -compose Over -composite \
  -fill '#bcb7af' -font $F/ibm-plex-sans-latin-600-normal.woff2 -pointsize 30 -annotate +540+215 'NEATSOFT PTE LTD · SINGAPORE' \
  -fill '#efebe2' -font $F/literata-latin-600-normal.woff2 -pointsize 64 -annotate +540+305 'Anton Shubin' \
  -fill '#bcb7af' -font $F/ibm-plex-sans-latin-400-normal.woff2 -pointsize 34 -annotate +540+370 'Senior full-stack engineer' -annotate +540+418 'and tech lead' \
  -fill '#f97316' -font $F/ibm-plex-sans-latin-600-normal.woff2 -pointsize 30 -annotate +540+490 'UEN 202300222R' -strip site/og.png
magick site/og.png -depth 8 -define png:compression-level=9 PNG24:site/og.png
```
