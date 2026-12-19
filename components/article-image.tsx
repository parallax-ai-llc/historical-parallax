"use client";

import * as React from "react";
import Image from "next/image";

interface ArticleImageProps {
  src: string;
  alt: string;
  priority?: boolean;
  /** Attribution shown under the image (author and license). */
  credit?: string;
  /** Image file page the credit links to. */
  source?: string;
}

export function ArticleImage({ src, alt, priority = false, credit, source }: ArticleImageProps) {
  const [hasError, setHasError] = React.useState(false);

  if (hasError) {
    return null;
  }

  return (
    <figure className="mb-8">
      <Image
        src={src}
        alt={alt}
        width={320}
        height={420}
        className="object-cover rounded-lg"
        unoptimized
        onError={() => setHasError(true)}
        // LCP 최적화: 첫 번째 이미지는 priority 설정
        priority={priority}
        // CLS 방지: 로딩 중 공간 확보
        placeholder="empty"
        loading={priority ? "eager" : "lazy"}
        sizes="(max-width: 768px) 100vw, 320px"
      />
      {credit ? (
        <figcaption className="mt-2 max-w-[320px] text-xs text-muted-foreground">
          <span className="sr-only">{alt}. </span>
          {source ? (
            <a href={source} target="_blank" rel="noopener noreferrer" className="hover:underline">
              {credit}
            </a>
          ) : (
            credit
          )}
        </figcaption>
      ) : (
        <figcaption className="sr-only">{alt}</figcaption>
      )}
    </figure>
  );
}
