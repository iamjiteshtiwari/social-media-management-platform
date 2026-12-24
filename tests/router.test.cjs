"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const ROUTER_SRC = fs.readFileSync(path.join(ROOT, "js", "router.js"), "utf8");

function createRouterHarness({ initialHref = "https://social.iamjiteshtiwari.in/dashboard.html", fetchImpl } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const replacedUrls = [];
  const pushedUrls = [];
  const scrollCalls = [];
  let dashboardInitCount = 0;

  const navLinks = [
    { href: "https://social.iamjiteshtiwari.in/dashboard.html", attrs: new Map() },
    { href: "https://social.iamjiteshtiwari.in/content-planner.html", attrs: new Map() },
    { href: "https://social.iamjiteshtiwari.in/media-library.html", attrs: new Map() },
    { href: "https://social.iamjiteshtiwari.in/brand-management.html", attrs: new Map() }
  ].map((item) => ({
    href: item.href,
    getAttribute(name) { return item.attrs.has(name) ? item.attrs.get(name) : null; },
    setAttribute(name, val) { item.attrs.set(name, String(val)); },
    removeAttribute(name) { item.attrs.delete(name); },
    hasAttribute(name) { return item.attrs.has(name); }
  }));

  const mainEl = {
    id: "main-content",
    className: "container dashboard-main",
    hidden: false,
    dataset: {},
    innerHTML: "<p>Initial</p>"
  };

  const locationObj = new URL(initialHref);
  locationObj.replace = (nextUrl) => {
    replacedUrls.push(nextUrl);
  };

  const documentObj = {
    title: "Dashboard | Social Media Management Platform",
    scripts: [{ src: "https://social.iamjiteshtiwari.in/js/dashboard-ui.js" }],
    body: { className: "dashboard-page" },
    head: { appendChild() {} },
    querySelector(selector) {
      if (selector === "#main-content") return mainEl;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === "#workspace-navigation a, #dashboard-navigation a") return navLinks;
      if (selector === 'link[rel="stylesheet"][href]') return [];
      return [];
    },
    getElementById() { return null; },
    addEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      list.push(fn);
      docListeners.set(type, list);
    }
  };

  const windowObj = {
    SMMPageInitializers: {
      dashboard() { dashboardInitCount += 1; }
    },
    scrollTo(opts) { scrollCalls.push(opts); },
    addEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      list.push(fn);
      winListeners.set(type, list);
    }
  };

  const context = {
    URL,
    Set,
    Map,
    Promise,
    Object,
    location: locationObj,
    document: documentObj,
    window: windowObj,
    history: {
      pushState(state, title, nextUrl) {
        pushedUrls.push({ state, title, nextUrl });
      }
    },
    fetch: fetchImpl || (async () => ({ ok: false, text: async () => "" })),
    DOMParser: class {
      parseFromString(html) {
        const titleMatch = html.match(/<title>(.*?)<\/title>/);
        const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/);
        const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => ({
          getAttribute(name) { return name === "src" ? m[1] : null; }
        }));
        return {
          title: titleMatch ? titleMatch[1] : "",
          body: { className: "dashboard-page" },
          querySelector(sel) {
            if (sel === "#main-content" && mainMatch) {
              return { className: "container dashboard-main", hidden: false, dataset: {}, innerHTML: mainMatch[1] };
            }
            return null;
          },
          querySelectorAll(sel) {
            if (sel === "script[src]") return scripts;
            if (sel === 'link[rel="stylesheet"][href]') return [];
            return [];
          }
        };
      }
    }
  };

  vm.runInNewContext(ROUTER_SRC, context, { filename: "js/router.js" });

  async function clickLink(href, { target = "_self", download = false } = {}) {
    const link = {
      href,
      target,
      hasAttribute(name) { return name === "download" && download; }
    };
    let prevented = false;
    const event = {
      defaultPrevented: false,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: { closest(sel) { return sel === "a[href]" ? link : null; } },
      preventDefault() { prevented = true; }
    };
    for (const fn of docListeners.get("click") || []) {
      fn(event);
    }
    await new Promise((r) => setTimeout(r, 15));
    return { prevented };
  }

  return {
    replacedUrls,
    pushedUrls,
    navLinks,
    mainEl,
    documentObj,
    getDashboardInitCount: () => dashboardInitCount,
    clickLink
  };
}

test("media-library.html is no longer redirected on initial load or SPA navigation", async () => {
  const initial = createRouterHarness({
    initialHref: "https://social.iamjiteshtiwari.in/media-library.html"
  });
  assert.deepEqual(initial.replacedUrls, []);

  const fetchedUrls = [];
  const spa = createRouterHarness({
    initialHref: "https://social.iamjiteshtiwari.in/dashboard.html",
    fetchImpl: async (url) => {
      fetchedUrls.push(url);
      return {
        ok: true,
        text: async () => `<!doctype html><html><head><title>Media library | Social Media Management Platform</title><script src="js/dashboard-ui.js" defer></script></head><body><main id="main-content"><h1>Media library</h1></main></body></html>`
      };
    }
  });

  const { prevented } = await spa.clickLink("https://social.iamjiteshtiwari.in/media-library.html");
  assert.equal(prevented, true);
  assert.deepEqual(fetchedUrls, ["https://social.iamjiteshtiwari.in/media-library.html"]);
  assert.equal(spa.pushedUrls.length, 1);
  assert.equal(spa.pushedUrls[0].nextUrl, "https://social.iamjiteshtiwari.in/media-library.html");
  assert.equal(spa.documentObj.title, "Media library | Social Media Management Platform");
  assert.equal(spa.mainEl.innerHTML, "<h1>Media library</h1>");
  assert.equal(spa.getDashboardInitCount(), 1);
  assert.equal(spa.navLinks[2].getAttribute("aria-current"), "page");
  assert.equal(spa.navLinks[1].getAttribute("aria-current"), null);
});

test("other existing legacy redirects continue to work on initial load and SPA navigation", async () => {
  const cases = [
    ["social-accounts.html", "brand-management.html"],
    ["publishing-queue.html", "dashboard.html"],
    ["post-editor.html", "content-planner.html#calendar-post-composer"]
  ];

  for (const [legacyPage, targetPage] of cases) {
    const initial = createRouterHarness({
      initialHref: `https://social.iamjiteshtiwari.in/${legacyPage}?tab=1`
    });
    const expected = new URL(targetPage, "https://social.iamjiteshtiwari.in/").href;
    const expectedWithQuery = new URL(expected);
    expectedWithQuery.search = "?tab=1";
    assert.deepEqual(initial.replacedUrls, [expectedWithQuery.href]);

    const fetchedUrls = [];
    const spa = createRouterHarness({
      initialHref: "https://social.iamjiteshtiwari.in/dashboard.html",
      fetchImpl: async (url) => {
        fetchedUrls.push(url);
        return {
          ok: true,
          text: async () => `<!doctype html><html><head><title>Target</title></head><body><main id="main-content"><p>Target</p></main></body></html>`
        };
      }
    });
    const { prevented } = await spa.clickLink(`https://social.iamjiteshtiwari.in/${legacyPage}`);
    assert.equal(prevented, true);
    assert.deepEqual(fetchedUrls, [expected]);
  }
});

test("existing router behavior is preserved for external and non-workspace links", async () => {
  const fetchedUrls = [];
  const spa = createRouterHarness({
    fetchImpl: async (url) => {
      fetchedUrls.push(url);
      return { ok: true, text: async () => "" };
    }
  });

  const external = await spa.clickLink("https://iamjiteshtiwari.in/");
  assert.equal(external.prevented, false);

  const login = await spa.clickLink("https://social.iamjiteshtiwari.in/login.html");
  assert.equal(login.prevented, false);

  assert.deepEqual(fetchedUrls, []);
});