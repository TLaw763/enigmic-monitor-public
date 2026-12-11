import type { WordPressInventory } from "@/lib/wordpress-inventory";
import type { InstalledComponent } from "@/lib/security/types";

/** Flatten a WordPress inventory into the components we can match. */
export function inventoryComponents(
  inventory: WordPressInventory,
): InstalledComponent[] {
  const components: InstalledComponent[] = [];
  const seen = new Set<string>();

  function add(component: InstalledComponent) {
    const key = `${component.type}:${component.slug}`;
    if (seen.has(key)) return;
    seen.add(key);
    components.push(component);
  }

  if (inventory.core) {
    add({
      type: "core",
      slug: "wordpress",
      name: "WordPress",
      version: inventory.core.version,
      active: true,
    });
  }

  if (inventory.php) {
    add({
      type: "php",
      slug: "php",
      name: "PHP",
      version: inventory.php.version,
      active: true,
    });
  }

  // Inactive plugins and themes still count: their files stay reachable.
  for (const item of [
    ...inventory.plugins,
    ...inventory.themes,
    ...(inventory.activeTheme ? [inventory.activeTheme] : []),
  ]) {
    if (!item.slug) continue;
    add({
      type: item.type === "theme" ? "theme" : "plugin",
      slug: item.slug.toLowerCase(),
      name: item.name,
      version: item.version,
      active: item.active,
    });
  }

  return components;
}
