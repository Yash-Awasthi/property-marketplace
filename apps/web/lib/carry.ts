/** Like fetch for a request with a file, and it says how many bytes have gone. Browsers cannot tell that of a fetch. */
export function carry(url: string, request: RequestInit, gone: (bytes: number) => void): Promise<Response> {
  return new Promise((done, failed) => {
    const { signal } = request;
    if (signal?.aborted) return failed(signal.reason);
    const way = new XMLHttpRequest();
    const stop = () => way.abort();
    way.open(request.method ?? "PUT", url);
    for (const [name, value] of Object.entries((request.headers as Record<string, string>) ?? {}))
      way.setRequestHeader(name, value);
    way.responseType = "blob";
    way.upload.onprogress = ({ loaded }) => gone(loaded);
    way.onload = () => done(new Response(way.status === 204 ? null : way.response, { status: way.status }));
    way.onerror = () => failed(new TypeError("no connection"));
    way.onabort = () => failed(signal?.reason ?? new TypeError("stopped"));
    way.onloadend = () => signal?.removeEventListener("abort", stop);
    signal?.addEventListener("abort", stop);
    way.send(request.body as Blob);
  });
}
