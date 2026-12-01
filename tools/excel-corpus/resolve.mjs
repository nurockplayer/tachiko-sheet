import { existsSync } from "node:fs";

export async function resolve(specifier, context, next) {
  if (specifier.startsWith("/core-kit/")) {
    return next(new URL(`../../public${specifier}`, import.meta.url).href, context);
  }
  if (context.parentURL && specifier.startsWith(".") && specifier.endsWith(".js")) {
    const url = new URL(specifier, context.parentURL);
    if (!existsSync(url)) {
      url.pathname = url.pathname.replace(/\.js$/, ".ts");
      if (existsSync(url)) return next(url.href, context);
    }
  }
  return next(specifier, context);
}
