"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
            <Link
              href={item.href}
              aria-current={pathname === item.href ? "page" : undefined}
              className={`block rounded-lg px-3 py-2 text-sm font-medium ${
                isActive(item.href, pathname)
                  ? "bg-navy text-white"
                  : "text-neutral-700 hover:bg-neutral-200"
              }`}
            >
              {item.label}
            </Link>
            {item.children && isActive(item.href, pathname) && (
              <ul className="mt-1 ml-3 hidden space-y-1 md:block">
                {item.children.map((child) => (
                  <li key={child.href + child.label}>
                    <Link
                      href={child.href}
                      aria-current={pathname === child.href ? "page" : undefined}
                      className={`block rounded-lg px-3 py-1.5 text-sm ${
                        isActive(child.href, pathname)
                          ? "font-semibold text-navy"
                          : "text-neutral-600 hover:bg-neutral-200"
                      }`}
                    >
                      {child.label}
                    </Link>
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
