"use client";

import { useState } from "react";
import Image from "next/image";

type SafeImageProps = {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  priority?: boolean;
};

const FALLBACK_IMAGE = "/icon.png";

export function SafeImage({ src, alt, width, height, className, priority = false }: SafeImageProps) {
  const [failedSources, setFailedSources] = useState<Record<string, boolean>>({});
  const requestedSource = src || FALLBACK_IMAGE;
  const currentSrc = failedSources[requestedSource] ? FALLBACK_IMAGE : requestedSource;

  return (
    <Image
      src={currentSrc}
      alt={alt || "Alojamiento"}
      width={width}
      height={height}
      className={className}
      priority={priority}
      unoptimized={true}
      onError={() =>
        setFailedSources((prev) => ({
          ...prev,
          [requestedSource]: true,
        }))
      }
    />
  );
}
