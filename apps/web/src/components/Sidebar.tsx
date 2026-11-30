"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { isActive, navItems } from "@/lib/nav";
import { useMe } from "@/lib/use-me";

// Left sidebar for signed-in users (decided Nov 30: sidebar, not a top navbar). Shows
// only what the viewer's access role allows.
export function Sidebar() {
  const pathname = usePathname() ?? "/";
  const me = useMe();
  const role = me.status === "ready" ? me.me.accessRole : null;

  return (
    <nav
      aria-label="Main"
      className="w-full shrink-0 border-b border-neutral-200 bg-neutral-50 md:min-h-screen md:w-56 md:border-r md:border-b-0"
    >
      <div className="px-5 py-4 text-lg font-bold text-navy">CSSG</div>
      <ul className="flex flex-wrap gap-1 px-3 pb-3 md:block md:space-y-1">
        {navItems(role).map((item) => (
          <li key={item.label}>
            <Button
              asChild
              variant={isActive(item.href, pathname) ? "default" : "ghost"}
              className="w-full justify-start"
            >
              <Link href={item.href} aria-current={pathname === item.href ? "page" : undefined}>
                {item.label}
              </Link>
            </Button>
            {item.children && isActive(item.href, pathname) && (
              <ul className="mt-1 ml-3 hidden space-y-1 md:block">
                {item.children.map((child) => (
                  <li key={child.href + child.label}>
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className={`w-full justify-start ${
                        isActive(child.href, pathname)
                          ? "font-semibold text-navy"
                          : "text-muted-foreground"
                      }`}
                    >
                      <Link
                        href={child.href}
                        aria-current={pathname === child.href ? "page" : undefined}
                      >
                        {child.label}
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
