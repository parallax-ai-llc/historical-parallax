"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "@/components/i18n-provider";

export interface RecentArticle {
  id: string;
  name: string;
  nationality?: string;
  lastUpdated?: string;
}

interface RecentArticlesProps {
  articles: RecentArticle[];
}

function getRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "1 day ago";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} months ago`;
  return `${Math.floor(diffDays / 365)} years ago`;
}

export function RecentArticles({ articles }: RecentArticlesProps) {
  const { t } = useTranslations();
  // Relative time depends on the visitor's clock, so it only renders after hydration.
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <ul className="border-t border-border">
      {articles.slice(0, 10).map((article) => (
        <li key={article.id} className="border-b border-border">
          <Link
            href={`/a/${article.id}`}
            className="group grid grid-cols-1 items-baseline gap-x-6 gap-y-1 py-4 transition-[padding] duration-300 ease-out hover:ps-2 sm:grid-cols-[minmax(0,1fr)_auto]"
          >
            <span className="min-w-0 truncate text-lg text-foreground">{article.name}</span>
            <span className="flex items-baseline gap-3 font-mono text-xs text-muted-foreground">
              <span>{article.nationality || t("home.historicalFigure")}</span>
              {mounted && article.lastUpdated && (
                <time dateTime={article.lastUpdated}>{getRelativeTime(article.lastUpdated)}</time>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
