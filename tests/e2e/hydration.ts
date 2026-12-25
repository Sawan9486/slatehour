import type { Locator } from "@playwright/test";

/**
 * Waits until React has hydrated this element (it then carries React's props key), so a click
 * isn't lost on server HTML with no handlers yet. Under load the production build can take
 * seconds to hydrate /styleguide, and a click before that does nothing.
 */
export async function hydrated(locator: Locator): Promise<Locator> {
  await locator.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        const check = () =>
          Object.keys(el).some((k) => k.startsWith("__reactProps"))
            ? resolve()
            : setTimeout(check, 50);
        check();
      }),
  );
  return locator;
}
