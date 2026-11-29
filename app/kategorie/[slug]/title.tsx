'use client';
import { useEffect, useRef } from 'react';
export function CategoryHeading({ label }: { label: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <h1 ref={heading} tabIndex={-1}>{label}</h1>;
}
