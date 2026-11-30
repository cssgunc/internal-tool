"use client";

import Link from "next/link";
import { Card } from "@/components/ui/card";
import { navItems } from "@/lib/nav";
import { useMe } from "@/lib/use-me";

// Home: shortcuts to what the viewer's access role can use (TDD 2.1 Signing In).
export default function Home() {
  const me = useMe();
  const role = me.status === "ready" ? me.me.accessRole : null;
  const name = me.status === "ready" ? (me.me.member?.label ?? me.me.name) : null;
  const links = navItems(role).filter((item) => item.href !== "/");

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-bold text-navy">
        {name ? `Welcome, ${name}` : "CSSG Internal Tool"}
      </h1>
      <p className="mt-2 text-neutral-600">
        Recruiting, roster, and project management for CS + Social Good at UNC.
      </p>
      {me.status === "ready" && role === null && (
        <p className="mt-6 rounded-lg border bg-muted p-4 text-sm text-muted-foreground">
          You don&apos;t hold a position this semester yet, so there&apos;s nothing to manage here.
          An exec can assign your position.
        </p>
      )}
      {links.length > 0 && (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {links
            .flatMap((item) => [item, ...(item.children ?? [])])
            .filter(
              (item, index, all) => all.findIndex((other) => other.href === item.href) === index
            )
            .map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="block rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <Card className="px-4 font-semibold text-navy transition-colors hover:bg-muted">
                    {item.label}
                  </Card>
                </Link>
              </li>
            ))}
        </ul>
      )}
    </main>
  );
}
