import { defineConfig } from "fumadocs-mdx/config";
import { remarkLinkPlaceholders } from "#lib/llms.ts";

export default defineConfig({
  mdxOptions: {
    remarkPlugins: [remarkLinkPlaceholders],
  },
});
