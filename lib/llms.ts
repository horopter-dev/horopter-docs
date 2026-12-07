import type { LLMsOptions } from "fumadocs-core/mdx-plugins/remark-llms";
import {
  type PlaceholderData,
  renderPlaceholder,
} from "fumadocs-core/mdx-plugins/remark-llms.runtime";
import { replaceSource } from "fumadocs-core/mdx-plugins/stringifier";
import type { Nodes, Root } from "mdast";
import { fileRelative } from "#lib/links.ts";

type SourceFile = Parameters<typeof replaceSource>[0];

function placeholder(data: PlaceholderData): string {
  return `\0${JSON.stringify(data)}\0`;
}

export const llmsMarkdown: LLMsOptions = {
  mdxAsPlaceholder: ["Card"],
};

function replaceWithPlaceholder(file: SourceFile, node: Nodes): void {
  if (node.type === "link") {
    replaceSource(
      file,
      node,
      (s) => placeholder({ name: "a", attributes: { href: node.url }, children: s.inner(node) }),
      "markdown",
    );
  } else if (node.type === "definition") {
    const attributes = { href: node.url, label: node.label ?? node.identifier };
    replaceSource(
      file,
      node,
      placeholder({ name: "definition", attributes, children: "" }),
      "markdown",
    );
  }
  if ("children" in node) {
    for (const child of node.children) {
      replaceWithPlaceholder(file, child);
    }
  }
}

// The processed markdown is written at build time, before any page has a URL, so links, link
// definitions and Cards leave it as placeholders that resolveLinks renders once the loader can
// resolve them.
export function remarkLinkPlaceholders() {
  return (tree: Root, file: SourceFile): void => {
    replaceWithPlaceholder(file, tree);
  };
}

function stringAttribute(attributes: Record<string, unknown>, name: string): string {
  const value = attributes[name];
  return typeof value === "string" ? value : "";
}

function renderCard(
  { attributes, children }: PlaceholderData,
  resolve: (href: string) => string,
): string {
  const title = stringAttribute(attributes, "title");
  const href = stringAttribute(attributes, "href");
  const name = href === "" ? title : `[${title}](${resolve(href)})`;
  const about = [stringAttribute(attributes, "description"), children.trim()]
    .filter((text) => text !== "")
    .join(" ");
  return about === "" ? name : `${name}: ${about}`;
}

/**
 * Renders the link, link definition and Card placeholders in a page's processed markdown as
 * markdown.
 *
 * Args:
 *   markdown: The page's processed markdown, from `getText("processed")`.
 *   resolve: Maps a link's href as written in the page to the href a reader can follow.
 *
 * Returns:
 *   The markdown with every placeholder rendered.
 */
export function resolveLinks(markdown: string, resolve: (href: string) => string): Promise<string> {
  return renderPlaceholder(markdown, {
    a: ({ attributes, children }) =>
      `[${children}](${resolve(stringAttribute(attributes, "href"))})`,
    definition: ({ attributes }) => {
      const href = resolve(stringAttribute(attributes, "href"));
      return `[${stringAttribute(attributes, "label")}]: ${href}`;
    },
    Card: (data) => renderCard(data, resolve),
  });
}

/**
 * Maps an href as written in a page to one that resolves on the published site.
 *
 * Args:
 *   href: The href as written.
 *   basePath: The path the site is served under, e.g. `/horopter-docs`.
 *   resolveRelative: Resolves a file-relative href, such as `../tutorials/index.mdx`; a bare
 *     one, such as `metrics.md`, reaches it as `./metrics.md`.
 *
 * Returns:
 *   A root path under the base path, a resolved file-relative link, or the href unchanged.
 */
export function siteHref(
  href: string,
  basePath: string,
  resolveRelative: (href: string) => string,
): string {
  const relative = fileRelative(href);
  if (relative.startsWith("./") || relative.startsWith("../")) {
    return resolveRelative(relative);
  }
  if (href.startsWith("/") && !href.startsWith("//")) {
    return `${basePath}${href}`;
  }
  return href;
}
