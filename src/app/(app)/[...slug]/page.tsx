import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PlaceholderPage } from "@/components/shell/placeholder-page";
import { MODULES, type ModuleEntry } from "@/config/modules";

// One "coming soon" page per future module, generated from the registry (kickoff §8.2-8.3).
// Adding a coming_soon entry to src/config/modules.ts adds its page; no other file changes.

function comingSoonModule(slug: string[]): ModuleEntry | undefined {
  const path = `/${slug.join("/")}`;
  return MODULES.find((m) => m.status === "coming_soon" && m.path === path);
}

export function generateStaticParams() {
  return MODULES.filter((m) => m.status === "coming_soon").map((m) => ({
    slug: m.path.split("/").filter(Boolean),
  }));
}

export async function generateMetadata({ params }: PageProps<"/[...slug]">): Promise<Metadata> {
  const { slug } = await params;
  const entry = comingSoonModule(slug);
  return { title: entry ? `${entry.label} | MOMS` : "Not found | MOMS" };
}

export default async function ComingSoonPage({ params }: PageProps<"/[...slug]">) {
  const { slug } = await params;
  const entry = comingSoonModule(slug);
  if (!entry) notFound();
  return <PlaceholderPage module={entry} />;
}
