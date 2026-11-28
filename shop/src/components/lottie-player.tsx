"use client";

import { useLottie } from "lottie-react";

interface LottiePlayerProps {
  animationData: any;
  className?: string;
  loop?: boolean;
  autoplay?: boolean;
}

export function LottiePlayer({ animationData, className = "w-40 h-40", loop = true, autoplay = true }: LottiePlayerProps) {
  const options = {
    animationData,
    loop,
    autoplay,
  };

  const { View } = useLottie(options as any) as any;

  return <div className={`flex items-center justify-center ${className}`}>{View}</div>;
}
