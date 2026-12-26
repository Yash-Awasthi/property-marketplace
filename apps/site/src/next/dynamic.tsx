import { type ComponentType, lazy, Suspense, useEffect, useState } from "react";

/** Loads a part when it is first drawn. With ssr: false the server draws nothing. */
export default function dynamic<P extends object>(load: () => Promise<ComponentType<P>>, options?: { ssr: false }) {
  const Part = lazy(() => load().then((part) => ({ default: part }))) as unknown as ComponentType<P>;
  // biome-ignore lint/correctness/noComponentHookFactories: next/dynamic has this shape, and each part is made once.
  return function Dynamic(props: P) {
    const [ready, setReady] = useState(options?.ssr !== false);
    useEffect(() => setReady(true), []);
    return ready ? (
      <Suspense>
        <Part {...props} />
      </Suspense>
    ) : null;
  };
}
