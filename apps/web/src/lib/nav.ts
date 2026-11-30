import type { AccessRole } from "@internal-tool/shared";

export type NavItem = { href: string; label: string; children?: NavItem[] };

// The sidebar for each access role, from the Fa26 Member / Exec / Superuser navbar
// frames. Only pages that exist are listed; Projects, Reviews and the returning-member
// form join when they're built. The API checks access on every request regardless.
export function navItems(role: AccessRole | null): NavItem[] {
  const items: NavItem[] = [{ href: "/", label: "Home" }];
  if (role === "exec" || role === "superuser") {
    items.push(
      {
        href: "/recruitment",
        label: "Recruitment",
        children: [
          { href: "/recruitment/applications", label: "Applications" },
          { href: "/recruitment/project-round", label: "Project round" },
          { href: "/exec/interest-meetings", label: "Interest meetings" },
          { href: "/email-templates", label: "Email templates" },
        ],
      },
      { href: "/members", label: "Members" }
    );
  }
  if (role === "superuser") {
    items.push({
      href: "/semesters",
      label: "Admin",
      children: [{ href: "/semesters", label: "Semesters" }],
    });
  }
  return items;
}

// Whether a nav link is the current page (or a parent of it).
export function isActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
