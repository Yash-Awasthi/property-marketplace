import { type ComponentType, lazy, Suspense, useEffect, useState } from "react";

/** What next/dynamic does with ssr: false: nothing on the server, the part itself once the page runs. */
export default function dynamic<P extends object>(load: () => Promise<ComponentType<P>>, _options?: { ssr: false }) {
  const Part = lazy(() => load().then((part) => ({ default: part }))) as unknown as ComponentType<P>;
  // biome-ignore lint/correctness/noComponentHookFactories: next/dynamic has this shape, and each part is made once.
  return function Dynamic(props: P) {
    const [ready, setReady] = useState(false);
    useEffect(() => setReady(true), []);
    return ready ? (
      <Suspense>
        <Part {...props} />
      </Suspense>
    ) : null;
  };
}
