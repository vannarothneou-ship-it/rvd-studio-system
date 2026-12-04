import { describe, expect, it } from "vitest";
import { dataUrlToFile } from "./portfolio-local-migration";

describe("portfolio local migration data conversion", () => {
  it("reconstructs the exact bytes and MIME type from a base64 data URL", async () => {
    const file = dataUrlToFile("data:application/pdf;base64,JVBERi0xLjQ=", "sample.pdf");
    expect(file.name).toBe("sample.pdf");
    expect(file.type).toBe("application/pdf");
    expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual([
      37, 80, 68, 70, 45, 49, 46, 52,
    ]);
  });

  it("decodes percent-encoded text data URLs", async () => {
    const file = dataUrlToFile("data:text/plain,hello%20RothVan", "note.txt");
    expect(file.type).toBe("text/plain");
    expect(await file.text()).toBe("hello RothVan");
  });

  it("rejects non-data URL sources", () => {
    expect(() => dataUrlToFile("https://example.test/file.pdf", "file.pdf")).toThrow(
      "not a valid data URL",
    );
  });
});
