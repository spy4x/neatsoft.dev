import { assert, assertEquals, assertMatch } from "@std/assert"

const root = new URL("../site/", import.meta.url)
const html = await Deno.readTextFile(new URL("index.html", root))

function meta(attr: string, name: string): string | undefined {
  const re = new RegExp(`<meta\\s+${attr}="${name}"\\s+content="([^"]*)"`, "s")
  return html.match(re)?.[1]
}

function jsonLd(): Record<string, unknown>[] {
  const block = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1]
  assert(block, "JSON-LD block is missing")
  return JSON.parse(block)["@graph"]
}

Deno.test("describes the company for search engines in 120 to 160 characters", () => {
  const description = meta("name", "description")
  assert(description, "meta description is missing")
  assert(
    description.length >= 120 && description.length <= 160,
    `description is ${description.length} characters`,
  )
})

Deno.test("names its canonical URL and Open Graph preview", () => {
  assertMatch(html, /<link rel="canonical" href="https:\/\/neatsoft\.dev\/">/)
  assertEquals(meta("property", "og:url"), "https://neatsoft.dev/")
  assertEquals(meta("property", "og:image"), "https://neatsoft.dev/og.png")
})

Deno.test("the Open Graph image exists and is 1200x630", async () => {
  const png = await Deno.readFile(new URL("og.png", root))
  const view = new DataView(png.buffer)
  assertEquals([view.getUint32(16), view.getUint32(20)], [1200, 630])
})

Deno.test("shows Anton's photo with alt text and a fixed size", async () => {
  const img = html.match(/<img\s[^>]*src="\/anton\.webp"[^>]*>/s)?.[0]
  assert(img, "photo is missing")
  assertMatch(img, /alt="Anton Shubin[^"]*"/)
  // Fixed dimensions keep the text from jumping while the photo loads.
  assertMatch(img, /width="\d+"/)
  assertMatch(img, /height="\d+"/)
  assert((await Deno.stat(new URL("anton.webp", root))).size > 0)
})

Deno.test("every local file the page loads exists", async () => {
  for (const [, path] of html.matchAll(/(?:href=|src=|url\()["']?\/([\w./-]+\.\w+)/g)) {
    // /umami/ is served by the Umami container through Traefik, not from site/.
    if (path.startsWith("umami/")) continue
    await Deno.stat(new URL(path, root))
  }
})

Deno.test("loads Umami first-party and the CSP allows it", async () => {
  const script = html.match(/<script\s[^>]*src="\/umami\/script\.js"[^>]*>/s)?.[0]
  assert(script, "Umami script is missing or not first-party")
  assertMatch(script, /data-website-id="[0-9a-f-]{36}"/)
  assertMatch(script, /data-domains="neatsoft\.dev"/)
  const nginx = await Deno.readTextFile(new URL("../nginx.conf", import.meta.url))
  const csp = nginx.match(/set \$csp "([^"]+)"/)?.[1]
  assert(csp, "nginx.conf sets no CSP")
  // Exactly 'self': anything wider would let a third-party script or beacon in.
  assertMatch(csp, /script-src 'self';/)
  assertMatch(csp, /connect-src 'self';/)
  assertMatch(html, /data-umami-event="book-call"/)
  assertMatch(html, /data-umami-event="email"/)

  // Any of these missing and /umami/script.js answers 404 while the page looks fine.
  const compose = await Deno.readTextFile(new URL("../compose.yml", import.meta.url))
  const label = (key: string) => compose.match(new RegExp(`${key}=(.+?)"`))?.[1]
  assertMatch(label("routers\\.neatsoft-umami\\.rule") ?? "", /PathPrefix\(`\/umami\/`\)/)
  assertEquals(label("routers\\.neatsoft-umami\\.service"), "hl-umami@docker")
  assertMatch(label("routers\\.neatsoft-umami\\.middlewares") ?? "", /neatsoft-umami-strip/)
  assertEquals(label("middlewares\\.neatsoft-umami-strip\\.stripprefix\\.prefixes"), "/umami")
  // Traefik's default priority is the rule's length; the site router's must lose.
  const siteRule = label("routers\\.neatsoft\\.rule") ?? ""
  assert(Number(label("routers\\.neatsoft-umami\\.priority")) > siteRule.length)
})

Deno.test("Organization JSON-LD matches the id and UEN antonshubin.com points at", () => {
  const org = jsonLd().find((node) => node["@type"] === "Organization")
  assert(org, "Organization node is missing")
  // antonshubin.com's SEOHead links `worksFor` to this exact id.
  assertEquals(org["@id"], "https://neatsoft.dev/#org")
  assertEquals(org.legalName, "NeatSoft PTE LTD")
  assertEquals(org.identifier, { "@type": "PropertyValue", propertyID: "UEN", value: "202300222R" })
  const person = jsonLd().find((node) => node["@type"] === "Person")
  assertEquals(person?.["@id"], "https://antonshubin.com/#person")
})

Deno.test("sends offers, work and booking to antonshubin.com", () => {
  for (const path of ["how-i-work", "catalog", "work", "book"]) {
    assert(html.includes(`href="https://antonshubin.com/${path}"`), `no link to /${path}`)
  }
})

Deno.test("names the products the company runs, each with a link", () => {
  for (
    const [name, url] of [
      ["Pursekin", "https://pursekin.com/"],
      ["Seed", "https://seedsaas.com/"],
      ["Issuemill", "https://issuemill.com/"],
    ]
  ) {
    assertMatch(html, new RegExp(`href="${url}">\\s*<strong>${name}</strong>`))
  }
})

/** The `href` and text of every link to antonshubin.com's booking page in `page`. */
function bookingLinks(page: string): string[] {
  return [
    ...page.matchAll(/<a\s[^>]*href="https:\/\/antonshubin\.com\/book[^"]*"[^>]*>(.*?)<\/a>/gs),
  ]
    .map((m) => m[1].trim())
}

Deno.test("asks once, in antonshubin.com's wording, and links no retired URL", () => {
  // antonshubin.com retired /contact-me for /book; its BOOK_LABEL is this exact text.
  assert(!html.includes("/contact-me"), "a link still targets /contact-me")
  assertEquals(bookingLinks(html), ["Book a free 30-minute call"])
})

/** Every CSS rule in a page's `<style>` blocks, as selector and declarations. */
function cssRules(page: string): { selector: string; body: string }[] {
  const css = [...page.matchAll(/<style>(.*?)<\/style>/gs)].map((m) => m[1]).join("\n")
    .replace(/\/\*.*?\*\//gs, "")
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ selector: m[1].trim(), body: m[2] }))
}

for (const file of ["index.html", "404.html"]) {
  Deno.test(`${file}: only the Book button wears the accent`, async () => {
    const page = await Deno.readTextFile(new URL(file, root))
    // :root only defines the tokens; every other rule that uses one paints with it.
    const accented = cssRules(page)
      .filter((rule) => rule.selector !== ":root")
      .filter((rule) => /var\(--accent|#f97316|#fb923c/i.test(rule.body))
      .map((rule) => rule.selector)
    assertEquals(accented, [".button.primary", ".button.primary:hover"])
  })

  Deno.test(`${file}: buttons have 8px corners and cards 12px`, async () => {
    const page = await Deno.readTextFile(new URL(file, root))
    const rules = cssRules(page)
    const radius = (selector: string) => {
      const value = rules.find((rule) => rule.selector === selector)?.body
        .match(/border-radius:\s*([^;]+);/)?.[1]
      const token = value?.match(/^var\((--[\w-]+)\)$/)?.[1]
      return token
        ? rules.find((rule) => rule.selector === ":root")?.body
          .match(new RegExp(`${token}:\\s*([^;]+);`))?.[1]
        : value
    }
    assertEquals(radius(".button"), "8px")
    if (file === "index.html") {
      for (const card of [".cards a", ".details", ".hero img"]) assertEquals(radius(card), "12px")
    }
  })
}

Deno.test("mistyped URLs get a 404 page that links home and to booking", async () => {
  const page = await Deno.readTextFile(new URL("404.html", root))
  assertMatch(page, /<h1>This page does not exist\.<\/h1>/)
  assertMatch(page, /<a\s[^>]*href="\/"/)
  assertEquals(bookingLinks(page), ["Book a free 30-minute call"])
  // No script: the CSP needs nothing new and the page counts no visit.
  assert(!page.includes("<script"), "404.html loads a script")
  const nginx = await Deno.readTextFile(new URL("../nginx.conf", import.meta.url))
  assertMatch(nginx, /^\s*error_page 404 \/404\.html;$/m)
})

Deno.test("makes no price, refund or team claim that could drift from antonshubin.com", () => {
  // Meta tags count too: the old site's "14-day alignment guarantee" sat in its description.
  const metaText = [...html.matchAll(/<meta\s[^>]*content="([^"]*)"/g)].map((m) => m[1])
  const text = [html.replace(/<[^>]+>/g, " "), ...metaText].join(" ").toLowerCase()
  const phrases = [
    "$",
    "usd",
    "sgd",
    "refund",
    "guarantee",
    "hourly",
    "billing",
    "scope",
    "squad",
    "team",
    "we ",
    "we're",
    "we'll",
    " our ",
    "code monkey",
  ]
  for (const phrase of phrases) {
    assert(!text.includes(phrase), `page says "${phrase}"`)
  }
})

Deno.test("robots.txt and sitemap.xml list the one page", async () => {
  const robots = await Deno.readTextFile(new URL("robots.txt", root))
  const sitemap = await Deno.readTextFile(new URL("sitemap.xml", root))
  assertMatch(robots, /^Sitemap: https:\/\/neatsoft\.dev\/sitemap\.xml$/m)
  assertMatch(sitemap, /<loc>https:\/\/neatsoft\.dev\/<\/loc>/)
})
