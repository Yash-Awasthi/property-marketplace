import { createCipheriv, createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import * as fc from "fast-check";
import { afterAll, beforeAll, expect, test } from "vitest";
import { pagePicture } from "../src/paper-pages.ts";
import { inspect, readPdf } from "../src/pdf.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "marketplace-pdf-"));
});
afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

const pdf = (objects: (string | Buffer)[], trailer = "") => {
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")];
  const offsets: number[] = [];
  let at = parts[0]!.length;
  objects.forEach((body, i) => {
    offsets.push(at);
    const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(body), Buffer.from("\nendobj\n")]);
    parts.push(part);
    at += part.length;
  });
  const rows = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const size = objects.length + 1;
  parts.push(
    Buffer.from(
      `xref\n0 ${size}\n0000000000 65535 f \n${rows}trailer\n<</Size ${size}/Root 1 0 R${trailer}>>\nstartxref\n${at}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
};
const stream = (entries: string, data: Buffer) =>
  Buffer.concat([Buffer.from(`<<${entries}/Length ${data.length}>>\nstream\n`), data, Buffer.from("\nendstream")]);
/** One object kept inside a compressed object stream. */
const packed = (body: string) =>
  stream("/Type/ObjStm/N 1/First 5/Filter/FlateDecode", deflateSync(Buffer.from(`99 0 ${body}`)));

/** Four bytes as five letters. */
const ascii85 = (data: Buffer) => {
  let text = "";
  for (let at = 0; at < data.length; at += 4) {
    const part = data.subarray(at, at + 4);
    let value = Buffer.concat([part, Buffer.alloc(4 - part.length)]).readUInt32BE();
    if (!value && part.length === 4) {
      text += "z";
      continue;
    }
    let letters = "";
    for (let i = 0; i < 5; i++) {
      letters = String.fromCharCode(33 + (value % 85)) + letters;
      value = Math.floor(value / 85);
    }
    text += letters.slice(0, part.length + 1);
  }
  return `${text}~>`;
};

const catalog = (more = "") => `<</Type/Catalog/Pages 2 0 R${more}>>`;
const rest = (content: Buffer = Buffer.from("BT /F 20 Tf 30 100 Td (Sale deed) Tj ET")) => [
  "<</Type/Pages/Kids[3 0 R]/Count 1>>",
  "<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 300]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>",
  stream("", content),
  "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
];

/** Bytes that look random and are the same in every run. */
const noise = (seed: number, length: number) =>
  createCipheriv("aes-256-ctr", createHash("sha256").update(`${seed}`).digest(), Buffer.alloc(16)).update(
    Buffer.alloc(length),
  );

test("200 good PDFs of 1 to 20 MB are not refused", { timeout: 600_000 }, () => {
  const refused: number[] = [];
  for (let i = 0; i < 200; i++) {
    const scan = stream("/Type/XObject/Subtype/Image/Filter/DCTDecode", noise(i, (1 + (i % 20)) * 2 ** 20));
    const file = pdf([catalog("/OpenAction[3 0 R/Fit]"), ...rest(), scan]);
    if (inspect(file)) refused.push(i);
  }
  expect(refused).toEqual([]);
});

test.each([
  ["a program", "<</S/JavaScript/JS(app.alert(1))>>"],
  ["a hidden name", "<</S/J#61vaScript/J#53(app.alert(1))>>"],
  ["starting another program", "<</S/Launch/F(calc.exe)>>"],
  ["a file inside", "<</Type/Filespec/F(a.exe)/EF<</F 4 0 R>>>>"],
])("%s is refused, plain and compressed", (_, action) => {
  expect(inspect(pdf([catalog(), ...rest(), action]))).toBe("active_content");
  expect(inspect(pdf([catalog(), ...rest(), packed(action)]))).toBe("active_content");
});

test("an action on opening is refused, a first page to show is not", () => {
  expect(inspect(pdf([catalog("/OpenAction[3 0 R/Fit]"), ...rest()]))).toBeNull();
  expect(inspect(pdf([catalog("/OpenAction<</S/GoTo/D[3 0 R/Fit]>>"), ...rest()]))).toBeNull();
  expect(inspect(pdf([catalog("/OpenAction 6 0 R"), ...rest(), "<</S/URI/URI(https://spy.example)>>"]))).toBe(
    "active_content",
  );
});

test("words in texts and page content are not taken for actions", () => {
  const content = Buffer.from("BT (<</S/JavaScript/JS 1>>) Tj ET");
  expect(inspect(pdf([catalog(), ...rest(content), "<</Title(/Launch /JS)>>"]))).toBeNull();
});

test("junk between objects does not hide the next one", () => {
  expect(inspect(pdf([catalog(), ...rest(), "null\nendobj\n(", "<</S/JavaScript>>"]))).toBe("active_content");
});

test("locked and cut-off files have their own reason", () => {
  const good = pdf([catalog(), ...rest()]);
  expect(inspect(good.subarray(0, good.length - 80))).toBe("damaged");
  expect(inspect(pdf([catalog(), ...rest(), packed("<<>>")], "/Encrypt 7 0 R"))).toBe("locked_file");
});

test.each([
  ["Rendition", "<</S/Rendition/R 4 0 R>>"],
  ["a form that is sent away", "<</S/SubmitForm/F(https://spy.example)>>"],
  ["data that is brought in", "<</S/ImportData/F(x.fdf)>>"],
  ["a jump into a file inside", "<</S/GoToE/T<</R/C>>>>"],
  ["a rich media part", "<</Type/Annot/Subtype/RichMedia>>"],
  ["a file inside by its type", "<</Type/EmbeddedFile>>"],
  ["one deep in lists", "[[<</A[<</S/JavaScript>>]>>]]"],
  ["one after a comment and an odd text", "% >> endobj\n<</T(\\) \\( ( ))/H<41 4>/S/Launch>>"],
])("%s is refused", (_, body) => {
  expect(inspect(pdf([catalog(), ...rest(), body]))).toBe("active_content");
});

test("a packed object is read through every packing we know, and one we do not know is not trusted", () => {
  const body = Buffer.from("99 0 <</S/JavaScript>>");
  const holds = (entries: string, data: Buffer) =>
    inspect(pdf([catalog(), ...rest(), stream(`/Type/ObjStm/N 1/First 5${entries}`, data)]));
  const hex = Buffer.from(`${body.toString("hex")}>`);
  const flat = deflateSync(body);
  expect(holds("", body)).toBe("active_content");
  expect(holds("/Filter/AHx", hex)).toBe("active_content");
  expect(holds("/Filter[/ASCIIHexDecode/FlateDecode]", Buffer.from(`${flat.toString("hex")}>`))).toBe("active_content");
  expect(holds("/Filter/ASCII85Decode", Buffer.from(ascii85(body)))).toBe("active_content");
  expect(holds("/Filter[/A85/Fl]", Buffer.from(ascii85(flat)))).toBe("active_content");

  expect(holds("/Filter/LZWDecode", body)).toBe("damaged");
  expect(holds("/Filter/FlateDecode", Buffer.from("not packed"))).toBe("damaged");
  expect(holds("/Filter/FlateDecode/DecodeParms<</Predictor 12>>", flat)).toBe("damaged");
  // A few kilobytes that would unpack to more than a computer has.
  expect(holds("/Filter/FlateDecode", deflateSync(Buffer.alloc(65 * 2 ** 20)))).toBe("damaged");
});

test("a file without its end or its beginning is damaged", () => {
  expect(inspect(pdf([`<</Type/Nothing/Pages 2 0 R>>`, ...rest()]))).toBe("damaged");
  expect(inspect(Buffer.from("%PDF-1.7\n%%EOF"))).toBe("damaged");
  expect(inspect(Buffer.alloc(0))).toBe("damaged");
});

test("no bytes of a stranger stop the look or make it endless", async () => {
  const words = fc.constantFrom(
    "<<",
    ">>",
    "[",
    "]",
    "(",
    ")",
    "/S",
    "/JS",
    "stream\n",
    "endstream",
    "1 0 obj",
    "1 0 R",
  );
  await fc.assert(
    fc.property(fc.array(fc.oneof(words, fc.string({ maxLength: 6 })), { maxLength: 60 }), (parts) => {
      const problem = inspect(pdf([catalog(), ...rest(), parts.join(" ")]));
      expect([null, "active_content", "damaged", "locked_file"]).toContain(problem);
    }),
    { numRuns: 300 },
  );
  const started = performance.now();
  for (const deep of ["[", "<<", "<</A", "("]) inspect(pdf([catalog(), ...rest(), deep.repeat(50_000)]));
  expect(performance.now() - started).toBeLessThan(10_000);
});

const read = async (data: Buffer, limit?: number) => {
  const path = join(folder, crypto.randomUUID());
  await writeFile(path, data);
  return readPdf(path, true, limit);
};

test("the text is read and the pages are drawn in a process of its own", { timeout: 60_000 }, async () => {
  const found = await read(pdf([catalog(), ...rest()]));
  expect(found).toMatchObject({ problem: null, count: 1, unread: false });
  expect(found.text).toContain("Sale deed");
  expect(found.pages).toHaveLength(1);
});

test("a page that never finishes drawing is given up, and others are drawn", { timeout: 60_000 }, async () => {
  // Nine forms, each drawing the next one ten times.
  const form = (next: number) =>
    stream(
      `/Type/XObject/Subtype/Form/BBox[0 0 600 300]${next ? `/Resources<</XObject<</N ${next} 0 R>>>>` : ""}`,
      Buffer.from(next ? "/N Do ".repeat(10) : "0 0 1 1 re f"),
    );
  const endless = pdf([
    catalog(),
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 300]/Contents 4 0 R/Resources<</XObject<</N 5 0 R>>>>>>",
    stream("", Buffer.from("/N Do")),
    ...Array.from({ length: 9 }, (_, i) => form(i < 8 ? i + 6 : 0)),
  ]);
  const good = pdf([catalog(), ...rest()]);
  const [never, drawn] = await Promise.all([pagePicture(endless, 1, 10_000), pagePicture(good, 1)]);
  expect(never).toBeNull();
  expect(drawn?.subarray(1, 4).toString()).toBe("PNG");
  expect(await pagePicture(good, 2)).toBeNull();
});

test("too many pages, and a reading that takes too long", { timeout: 60_000 }, async () => {
  const kids = Array.from({ length: 201 }, (_, i) => `${i + 3} 0 R`).join(" ");
  const many = pdf([
    catalog(),
    `<</Type/Pages/Kids[${kids}]/Count 201>>`,
    ...Array.from({ length: 201 }, () => "<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>"),
  ]);
  expect((await read(many)).problem).toBe("too_many_pages");
  expect((await read(pdf([catalog(), ...rest()]), 1)).problem).toBe("unreadable");
});
