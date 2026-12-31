import { expect, it } from "vitest";
import { advertPicture } from "./advert-picture";

it("names every size of a picture that has them", () => {
  const { src, srcSet, tall } = advertPicture("https://files.example/public/a/advert-1600.webp");
  expect(src).toBe("https://files.example/public/a/advert-1600.webp");
  expect(srcSet?.split(", ")[0]).toBe("https://files.example/public/a/advert-480.webp 480w");
  expect(srcSet).toContain("advert-1600.webp 1600w");
  expect(tall).toBe("https://files.example/public/a/advert-tall.webp");
});

it("leaves a picture from before as it is", () => {
  expect(advertPicture("/v1/files/a/advert.webp")).toEqual({ src: "/v1/files/a/advert.webp" });
});
