import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkExport } from "#scripts/check-export.ts";

const basePath = "/horopter-docs";

const goodHtml = `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="/horopter-docs/_next/static/css/a.css"/>
<script src="/horopter-docs/_next/static/chunks/b.js" async=""></script>
</head><body><a href="/horopter-docs/">Home</a><a href="https://example.com/">x</a></body></html>`;

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function exportDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "check-export-"));
  created.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function goodExport(overrides: Record<string, string> = {}): string {
  return exportDir({
    "index.html": goodHtml,
    "robots.txt": "User-Agent: *\nAllow: /\n",
    "_next/static/css/a.css": "",
    "_next/static/chunks/b.js": "",
    ...overrides,
  });
}

describe("checkExport", () => {
  it("accepts an export open to search whose assets resolve under the base path", () => {
    expect(checkExport(goodExport(), basePath)).toEqual([]);
  });

  it("reports a missing robots.txt", () => {
    const dir = exportDir({
      "index.html": goodHtml,
      "_next/static/css/a.css": "",
      "_next/static/chunks/b.js": "",
    });
    expect(checkExport(dir, basePath)).toEqual(["robots.txt is missing"]);
  });

  it("reports a robots.txt that disallows all crawling", () => {
    const dir = goodExport({ "robots.txt": "User-Agent: *\nDisallow: /\n" });
    expect(checkExport(dir, basePath)).toEqual([
      "robots.txt disallows all crawling: User-Agent: * / Disallow: /",
    ]);
  });

  it("reports a robots.txt whose wildcard group shares Disallow: / with a named crawler", () => {
    const dir = goodExport({ "robots.txt": "User-Agent: Bot\nUser-Agent: *\nDisallow: /\n" });
    expect(checkExport(dir, basePath)).toEqual([
      "robots.txt disallows all crawling: User-Agent: Bot / User-Agent: * / Disallow: /",
    ]);
  });

  it("accepts a robots.txt that disallows only one crawler", () => {
    const dir = goodExport({ "robots.txt": "User-Agent: Googlebot\nDisallow: /\n" });
    expect(checkExport(dir, basePath)).toEqual([]);
  });

  it("reports a page with a robots noindex meta tag", () => {
    const html = goodHtml.replace("<head>", '<head><meta name="robots" content="noindex"/>');
    expect(checkExport(goodExport({ "index.html": html }), basePath)).toEqual([
      'index.html has a <meta name="robots"> containing noindex',
    ]);
  });

  it.each(["404.html", "404/index.html", "_not-found/index.html"])(
    "accepts noindex on Next's not-found page at %s",
    (page) => {
      const html = goodHtml.replace("<head>", '<head><meta name="robots" content="noindex"/>');
      expect(checkExport(goodExport({ [page]: html }), basePath)).toEqual([]);
    },
  );

  it("reports an asset referenced outside the base path", () => {
    const html = goodHtml.replace(
      "/horopter-docs/_next/static/css/a.css",
      "/_next/static/css/a.css",
    );
    expect(checkExport(goodExport({ "index.html": html }), basePath)).toEqual([
      "index.html references /_next/static/css/a.css, outside the base path /horopter-docs",
    ]);
  });

  it("reports an asset under the base path that the export does not contain", () => {
    const html = goodHtml.replace("chunks/b.js", "chunks/missing.js");
    expect(checkExport(goodExport({ "index.html": html }), basePath)).toEqual([
      "index.html references /horopter-docs/_next/static/chunks/missing.js, " +
        "which is not in the export",
    ]);
  });

  it("resolves a directory link to its index.html and ignores query strings and fragments", () => {
    const html = goodHtml.replace(
      '<a href="/horopter-docs/">Home</a>',
      '<a href="/horopter-docs/concepts/?x=1#top">Concepts</a>',
    );
    const dir = goodExport({ "index.html": html, "concepts/index.html": goodHtml });
    expect(checkExport(dir, basePath)).toEqual([]);
  });

  it("reports a relative link in a page, which resolves against the page's own URL", () => {
    const html = goodHtml.replace(
      '<a href="/horopter-docs/">Home</a>',
      '<a href="configuration.md#horo">Configuration</a><a href="#exit-codes">Exit Codes</a>' +
        '<a href="mailto:a@example.com">Mail</a>',
    );
    expect(checkExport(goodExport({ "reference/horo/index.html": html }), basePath)).toEqual([
      "reference/horo/index.html links configuration.md#horo, a relative link that " +
        "resolves against the page's URL",
    ]);
  });

  it("checks every html page in the export, not only the root", () => {
    const html = goodHtml.replace("<head>", '<head><meta name="robots" content="noindex"/>');
    const dir = goodExport({ "concepts/index.html": html });
    expect(checkExport(dir, basePath)).toEqual([
      'concepts/index.html has a <meta name="robots"> containing noindex',
    ]);
  });

  it("reports a markdown link in a text file that points outside the base path", () => {
    const dir = goodExport({
      "llms.txt": "# Docs\n\n- [Horopter](/horopter-docs/): ok\n- [Concepts](/concepts): wrong\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms.txt references /concepts, outside the base path /horopter-docs",
    ]);
  });

  it("checks a bare parenthesised path in a text file, as llms-full.txt writes them", () => {
    const dir = goodExport({ "llms-full.txt": "# Horopter (/horopter-docs/)\n\n# Concepts (/)\n" });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt references /, outside the base path /horopter-docs",
    ]);
  });

  it("reports a JSX href in an llms file that points outside the base path", () => {
    const dir = goodExport({
      "llms-full.txt": '<Card title="Try it" href="/tutorials" description="x" />\n',
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt references /tutorials, outside the base path /horopter-docs",
    ]);
  });

  it("reports a relative link in an llms file, which names a source file", () => {
    const dir = goodExport({
      "llms-full.txt":
        "See the [guide](./style-guide.mdx), [tutorials](../tutorials/index.mdx) " +
        "and [how-to](how-to/index.mdx).\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt links ./style-guide.mdx, a relative link no reader can follow",
      "llms-full.txt links ../tutorials/index.mdx, a relative link no reader can follow",
      "llms-full.txt links how-to/index.mdx, a relative link no reader can follow",
    ]);
  });

  it("checks a reference-style link definition in an llms file", () => {
    const dir = goodExport({
      "llms-full.txt": "See [a][a] and [b][b].\n\n[a]: ./a.mdx\n[b]: /concepts\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt references /concepts, outside the base path /horopter-docs",
      "llms-full.txt links ./a.mdx, a relative link no reader can follow",
    ]);
  });

  it("reads a link destination in angle brackets as the destination inside them", () => {
    const dir = goodExport({
      "llms-full.txt":
        "![ok](</horopter-docs/_next/static/css/a.css>)\n\n" +
        '![titled](</horopter-docs/_next/static/chunks/b.js> "A title")\n\n' +
        "![outside](</_next/static/media/c.png>)\n\n" +
        "![missing](</horopter-docs/_next/static/media/d.png>)\n\n" +
        "![relative](<./e.png>)\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt references /_next/static/media/c.png, outside the base path /horopter-docs",
      "llms-full.txt references /horopter-docs/_next/static/media/d.png, which is not in the export",
      "llms-full.txt links ./e.png, a relative link no reader can follow",
    ]);
  });

  it("accepts fragments, URLs and footnotes in an llms file", () => {
    const dir = goodExport({
      "llms-full.txt":
        "[top](#top), [site](https://example.com/x), [mail](mailto:a@b.c) and a note[^1].\n\n" +
        "[^1]: a footnote, not a link\n",
    });
    expect(checkExport(dir, basePath)).toEqual([]);
  });

  it("ignores link-shaped text in an llms file's code", () => {
    const dir = goodExport({
      "llms-full.txt":
        'Write `[a](./a.mdx)` or ``<a href="/x">``.\n\n' +
        '```md\n[b](../b.mdx)\n[c]: /c\n<Card href="/d" />\n(/e)\n```\n',
    });
    expect(checkExport(dir, basePath)).toEqual([]);
  });

  it("ends a code span only at a backtick run of its own length", () => {
    const dir = goodExport({
      "llms-full.txt":
        "Open a step with `` ```bash run ``, fenced with backticks.\n\n" +
        "Then read [a](./a.mdx) and `b`.\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt links ./a.mdx, a relative link no reader can follow",
    ]);
  });

  it("does not pair a stray backtick with one in a later paragraph", () => {
    const dir = goodExport({
      "llms-full.txt": "A lone ` backtick.\n\nSee [a](./a.mdx), then `b`.\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt links ./a.mdx, a relative link no reader can follow",
    ]);
  });

  it("strips a fenced block whole, whatever backticks it holds", () => {
    const dir = goodExport({
      "llms-full.txt":
        "````md\nA `` ` `` span and ```bash run\n[a](./a.mdx)\n````\n\n" +
        "~~~\n[b](./b.mdx) `\n~~~\n\nSee [c](./c.mdx).\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt links ./c.mdx, a relative link no reader can follow",
    ]);
  });

  it("reads a line opening with a backtick span as prose, not an unclosed fence", () => {
    const dir = goodExport({
      "llms-full.txt": "```js``` is inline code.\n\nSee [a](./a.mdx).\n",
    });
    expect(checkExport(dir, basePath)).toEqual([
      "llms-full.txt links ./a.mdx, a relative link no reader can follow",
    ]);
  });

  it("reports a placeholder an llms file left unrendered", () => {
    const dir = goodExport({ "llms-full.txt": 'Text \0{"name":"Card"}\0 more\n' });
    expect(checkExport(dir, basePath)).toEqual([
      'llms-full.txt holds an unrendered placeholder: {"name":"Card"}',
    ]);
  });

  it("ignores text files other than llms ones, such as Next's page payloads", () => {
    const dir = goodExport({ "index.txt": "page text mentioning (/elsewhere)\n" });
    expect(checkExport(dir, basePath)).toEqual([]);
  });

  it("reports an export with no html pages", () => {
    const dir = exportDir({ "robots.txt": "User-Agent: *\nAllow: /\n" });
    expect(checkExport(dir, basePath)).toEqual(["the export holds no html pages"]);
  });
});
