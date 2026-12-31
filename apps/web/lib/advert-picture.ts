const LARGE = /advert-1600\.webp$/;

/** The sizes in which the server keeps an advert's picture (commerce/local-adverts.ts). One from before has only one. */
export function advertPicture(address: string) {
  if (!LARGE.test(address)) return { src: address };
  const named = (name: string) => address.replace(LARGE, `advert-${name}.webp`);
  return {
    src: address,
    srcSet: [480, 960, 1600].map((width) => `${named(String(width))} ${width}w`).join(", "),
    tall: named("tall"),
  };
}
